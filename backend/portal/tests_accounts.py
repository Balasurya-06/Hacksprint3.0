"""The mail queue."""

import smtplib
from datetime import timedelta
from unittest.mock import patch

from django.utils import timezone

from . import mailer
from .models import OutboxEmail
from .tests import Base


class FakeRedis:
    """Just the commands the queue uses."""

    def __init__(self):
        self.sets, self.keys, self.down = {}, {}, False

    def _up(self):
        if self.down:
            raise ConnectionError("down")

    def zadd(self, key, scores, nx=False):
        self._up()
        for member, score in scores.items():
            self.sets.setdefault(key, {}).setdefault(member, score)

    def zpopmin(self, key):
        self._up()
        items = self.sets.get(key)
        if not items:
            return []
        member = min(items, key=items.get)
        return [(member, items.pop(member))]

    def set(self, key, value, nx=False, ex=None):
        self._up()
        if nx and key in self.keys:
            return None
        self.keys[key] = value
        return True

    def get(self, key):
        self._up()
        return self.keys.get(key)

    def delete(self, key):
        self._up()
        self.keys.pop(key, None)


class MailQueueTests(Base):
    def setUp(self):
        super().setUp()
        self.redis = FakeRedis()
        patcher = patch("portal.mailer._client", lambda: self.redis)
        patcher.start()
        self.addCleanup(patcher.stop)

    def queue(self, to="a@example.com", **kw):
        with self.captureOnCommitCallbacks(execute=True):
            mailer.queue_mail(to, "Hello", "Body", **kw)
        return OutboxEmail.objects.latest("id")

    def due_again(self):
        OutboxEmail.objects.update(next_try_at=timezone.now())

    def test_goes_through_redis_oldest_first_and_login_codes_before_invitations(self):
        self.queue("bulk@example.com", kind="bulk")
        self.queue("one@example.com")
        self.queue("code@example.com", kind="code")
        self.assertEqual(sum(len(v) for v in self.redis.sets.values()), 3)
        self.assertEqual([m.to[0] for m in self.sent()], ["one@example.com", "code@example.com", "bulk@example.com"])
        self.assertEqual(self.sent(), [])  # never twice
        self.assertFalse(OutboxEmail.objects.exclude(body="").exists())
        self.assertEqual(self.redis.keys, {})  # worker slot given back

    def test_nothing_lost_when_redis_is_down_or_forgets(self):
        self.redis.down = True
        self.queue()
        self.assertEqual(len(self.sent()), 1)
        self.redis.down = False
        self.queue()
        self.redis.sets.clear()  # Redis was emptied
        self.assertEqual(len(self.sent()), 1)

    def test_crashed_worker_mail_is_sent_later_and_only_once_meanwhile(self):
        e = self.queue()
        self.assertIsNotNone(mailer._lease(e.pk))
        self.assertIsNone(mailer._lease(e.pk))
        self.assertEqual(self.sent(), [])
        self.due_again()  # the lease ran out
        self.assertEqual(len(self.sent()), 1)

    def test_rolled_back_change_sends_nothing(self):
        from django.db import transaction

        try:
            with transaction.atomic():
                mailer.queue_mail("a@example.com", "Hi", "Body")
                raise RuntimeError
        except RuntimeError:
            pass
        self.assertEqual(self.sent(), [])

    def test_server_trouble_is_retried_bad_address_is_not(self):
        e = self.queue()
        with patch("portal.mailer.EmailMessage.send", side_effect=smtplib.SMTPServerDisconnected("gone")):
            self.assertEqual(self.sent(), [])
        e.refresh_from_db()
        self.assertEqual((e.status, e.attempts), ("queued", 1))
        self.assertGreater(e.next_try_at, timezone.now())
        self.due_again()
        self.assertEqual(len(self.sent()), 1)
        e = self.queue("nobody@example.com")
        with patch("portal.mailer.EmailMessage.send", side_effect=smtplib.SMTPRecipientsRefused({"nobody@example.com": (550, b"5.1.1 No such user")})):
            self.sent()
        admin = self.login_staff()
        failed = admin.get("/api/admin/mail").json()["failed"]
        self.assertEqual([f["to"] for f in failed], ["nobody@example.com"])
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.post(admin, "/api/admin/mail").json()["waiting"], 1)
        self.assertEqual(len(self.sent()), 1)

    def test_daily_limit_makes_everything_wait_without_losing_tries(self):
        first, _ = self.queue(), self.queue("b@example.com")
        with patch("portal.mailer.EmailMessage.send", side_effect=smtplib.SMTPDataError(550, b"5.4.5 Daily user sending limit exceeded")) as send:
            self.sent()
        self.assertEqual(send.call_count, 1)
        first.refresh_from_db()
        self.assertEqual((first.status, first.attempts), ("queued", 0))
        self.due_again()
        self.assertEqual(len(self.sent()), 2)

    def test_invitations_leave_room_for_login_codes(self):
        with self.settings(HS_MAIL_BULK_STOP_AT=1):
            self.queue()
            self.queue("bulk@example.com", kind="bulk")
            self.assertEqual(len(self.sent()), 1)
            self.queue("code@example.com", kind="code")
            self.assertEqual([m.to[0] for m in self.sent()], ["code@example.com"])
            self.assertTrue(mailer.summary()["bulk_paused"])
            OutboxEmail.objects.update(created_at=timezone.now() - timedelta(days=2))
            OutboxEmail.objects.exclude(sent_at=None).update(sent_at=timezone.now() - timedelta(days=2))
            self.assertEqual([m.to[0] for m in self.sent()], ["bulk@example.com"])

    def test_expired_code_is_not_sent(self):
        self.queue(kind="code", expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.sent(), [])
        self.assertEqual(OutboxEmail.objects.get().status, "expired")

    def test_worker_limit(self):
        self.queue()
        slots = [mailer._Queue.connect() for _ in range(mailer.MAX_WORKERS)]
        self.assertTrue(all(q.take_slot() for q in slots))
        self.assertEqual((mailer.run()["sent"], mailer.run()["remaining"]), (0, 1))
        slots[0].free_slot()
        self.assertEqual(mailer.run()["sent"], 1)
