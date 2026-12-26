"""Personal logins, email codes, team changes that need approval, and the mail queue."""

import re
import smtplib
from datetime import timedelta
from unittest.mock import patch

from django.test import override_settings
from django.utils import timezone

from . import mailer
from .models import EntryPass, LoginCode, Member, MemberChange, OutboxEmail, PaymentSubmission, Team
from .tests import OWN_PASSWORD, PASSWORD, PAYER, SECRET, Base

NEW_PASSWORD = "brand-new-secret-9"


class AccountTests(Base):
    def code(self):
        return re.search(r"\b(\d{6})\b", self.sent()[-1].body).group(1)

    def ask(self, client, email="arun@example.com"):
        r = self.post(client, "/api/auth/code", {"email": email})
        self.assertEqual(r.status_code, 200, r.content)
        return r

    def verify(self, client, code, email="arun@example.com"):
        return self.post(client, "/api/auth/code/verify", {"email": email, "code": code})

    def login(self, password, client=None):
        return self.post(client or self.c(), "/api/auth/login", {"email": "arun@example.com", "password": password})

    def test_shared_password_only_starts_the_setup(self):
        client = self.c()
        r = self.login(PASSWORD, client)
        self.assertEqual((r.status_code, r.json()["next"]), (200, "code"))
        self.assertEqual(client.get("/api/me").status_code, 401)
        self.assertEqual(self.post(client, "/api/auth/password", {"password": NEW_PASSWORD}).status_code, 401)  # no code yet
        r = self.verify(client, self.code())
        self.assertEqual(r.json()["next"], "password")
        self.assertEqual(client.get("/api/me").status_code, 401)  # verified, but no password chosen
        self.assertEqual(self.post(client, "/api/auth/password", {"password": NEW_PASSWORD}).status_code, 200)
        self.assertTrue(client.get("/api/me").json()["me"]["account_ready"])
        self.lead.refresh_from_db()
        self.assertIsNotNone(self.lead.email_verified_at)
        self.assertNotIn(NEW_PASSWORD, self.lead.password_hash)
        self.assertEqual(self.login(PASSWORD).status_code, 400)  # the shared one stops working for them
        self.assertEqual(self.login(NEW_PASSWORD).json()["next"], "dashboard")

    def test_first_time_needs_no_shared_password(self):
        with self.settings(HS_PARTICIPANT_PASSWORD=""):
            client = self.c()
            self.ask(client)
            self.assertEqual(self.verify(client, self.code()).status_code, 200)
            self.assertEqual(self.post(client, "/api/auth/password", {"password": NEW_PASSWORD}).status_code, 200)

    def test_sessions_from_before_the_change_must_set_up_again(self):
        client = self.login_member("arun@example.com")
        Member.objects.filter(pk=self.lead.pk).update(password_hash="", email_verified_at=None)
        self.assertEqual(client.get("/api/me").status_code, 401)

    def test_forgot_password_logs_out_other_devices(self):
        old = self.login_member("arun@example.com")
        client = self.c()
        self.ask(client)
        self.verify(client, self.code())
        self.assertEqual(old.get("/api/me").status_code, 200)  # asking alone changes nothing
        self.assertEqual(self.post(client, "/api/auth/password", {"password": NEW_PASSWORD}).status_code, 200)
        self.assertEqual(old.get("/api/me").status_code, 401)
        self.assertEqual(client.get("/api/me").status_code, 200)
        self.assertIn("was changed", self.sent()[0].subject)
        self.assertEqual(self.login(OWN_PASSWORD).status_code, 400)
        # The permission to choose a password was used up.
        self.assertEqual(self.post(client, "/api/auth/password", {"password": "another-secret-3"}).status_code, 401)

    def test_unknown_waitlisted_and_registered_emails_get_the_same_answer(self):
        wait = Team.objects.create(code="HS3-T009", name="Waiters", status="waitlist")
        Member.objects.create(team=wait, name="Wait", email="wait@example.com", is_leader=True)
        known = self.ask(self.c())
        for email in ("nobody@example.com", "wait@example.com"):
            self.assertEqual(self.ask(self.c(), email).json(), known.json())
        self.assertEqual([m.to for m in self.sent()], [["arun@example.com"]])
        self.assertEqual(self.verify(self.c(), "123456", "nobody@example.com").json(), self.verify(self.c(), "000000x").json())

    def test_code_works_once_expires_and_allows_five_tries(self):
        client = self.c()
        self.ask(client)
        code = self.code()
        wrong = "111111" if code != "111111" else "222222"
        for _ in range(4):
            self.assertEqual(self.verify(client, wrong).status_code, 400)
        self.assertEqual(self.verify(client, code).status_code, 200)
        self.assertEqual(self.verify(self.c(), code).status_code, 400)  # used
        self.ask(client)
        code = self.code()
        for _ in range(5):
            self.verify(client, "x" + code[1:])
        self.assertEqual(self.verify(client, code).status_code, 400)  # too many tries
        self.ask(client)  # allowed at once, because the last code is dead
        code = self.code()
        LoginCode.objects.update(expires_at=timezone.now())
        self.assertEqual(self.verify(client, code).status_code, 400)

    def test_asking_twice_sends_one_code_and_a_later_one_replaces_it(self):
        client = self.c()
        self.ask(client)
        first = self.code()
        self.ask(client)
        self.assertEqual(self.sent(), [])
        LoginCode.objects.update(created_at=timezone.now() - timedelta(seconds=61))
        self.ask(client)
        second = self.code()
        if first != second:
            self.assertEqual(self.verify(client, first).status_code, 400)
        self.assertEqual(self.verify(client, second).status_code, 200)

    def test_codes_are_rate_limited_and_only_a_hash_is_kept(self):
        self.ask(self.c())
        code = self.code()
        self.assertNotIn(code, LoginCode.objects.get().code_hash)
        self.assertFalse(OutboxEmail.objects.exclude(body="").exists())
        for _ in range(7):
            self.ask(self.c())
        self.assertEqual(self.post(self.c(), "/api/auth/code", {"email": "arun@example.com"}).status_code, 429)

    def test_weak_passwords_refused(self):
        client = self.c()
        self.ask(client)
        self.verify(client, self.code())
        for bad in ("", "short1", "password", "1234567890", "arun@example.com", PASSWORD, "x" * 129, None):
            self.assertEqual(self.post(client, "/api/auth/password", {"password": bad}).status_code, 400, bad)
        self.assertEqual(self.post(client, "/api/auth/password", {"password": "  spaces kept  "}).status_code, 200)
        self.assertEqual(self.login("  spaces kept  ").json()["next"], "dashboard")

    def test_setup_ends_when_the_seat_changes_hands_or_time_runs_out(self):
        client = self.c()
        self.ask(client)
        self.verify(client, self.code())
        with patch("portal.accounts.time.time", return_value=timezone.now().timestamp() + 16 * 60):
            self.assertEqual(self.post(client, "/api/auth/password", {"password": NEW_PASSWORD}).status_code, 401)
        admin = self.login_staff()
        self.post(admin, f"/api/admin/members/{self.lead.id}", {"name": "New", "email": "new@example.com"}, "patch")
        self.assertEqual(self.post(client, "/api/auth/password", {"password": NEW_PASSWORD}).status_code, 401)

    def test_backup_has_no_password_hashes(self):
        self.login_member("arun@example.com")
        self.lead.refresh_from_db()
        body = self.login_staff().get("/api/admin/backup.json").content.decode()
        self.assertIn("arun@example.com", body)
        self.assertNotIn(self.lead.password_hash, body)
        self.assertNotIn("password_hash", body)


@override_settings(HS_ADMIN_EMAILS=["boss@example.com"])
class TeamChangeTests(Base):
    NEW = {"name": "Charan", "email": "charan@example.com", "phone": "9000000000", "reason": "Bala is ill"}

    def setUp(self):
        super().setUp()
        self.arun = self.login_member("arun@example.com")
        self.url = f"/api/me/team/members/{self.m2.id}"

    def decide(self, action="approve", note="", client=None):
        change = MemberChange.objects.first()
        return self.post(client or self.login_staff(), f"/api/admin/changes/{change.id}/{action}", {"note": note})

    def test_added_member_gets_their_own_login(self):
        r = self.post(self.arun, "/api/me/team/members", {"name": "Charu", "email": "charu@example.com", "phone": "9000000000"})
        self.assertEqual(r.status_code, 200, r.content)
        self.assertFalse(next(m for m in r.json()["team"]["members"] if m["name"] == "Charu")["account_ready"])
        welcome = self.sent()[0]
        self.assertEqual(welcome.to, ["charu@example.com"])
        self.assertNotIn(PASSWORD, welcome.body)
        client = self.c()
        self.post(client, "/api/auth/code", {"email": "charu@example.com"})
        code = re.search(r"\b\d{6}\b", self.sent()[0].body).group()
        self.post(client, "/api/auth/code/verify", {"email": "charu@example.com", "code": code})
        self.post(client, "/api/auth/password", {"password": NEW_PASSWORD})
        self.assertEqual(client.get("/api/me").json()["me"]["name"], "Charu")
        # Their pass depends on their own payment, not on anyone else's.
        self.assertEqual(client.get("/api/me/pass").status_code, 403)
        self.post(client, "/api/me/payment", {**PAYER, "transaction_id": "pay_CHARU1234567"})
        sub = PaymentSubmission.objects.get()
        self.post(self.login_staff(), f"/api/admin/payments/{sub.id}/verify")
        self.assertEqual(client.get("/api/me/pass").status_code, 200)
        self.assertEqual(self.arun.get("/api/me/pass").status_code, 403)

    def test_edit_waits_for_admin_then_hands_over_the_seat(self):
        bala = self.login_member("bala@example.com")
        Member.objects.filter(pk=self.m2.pk).update(medical_note="Asthma", payment_status="verified")
        old_code = EntryPass.objects.create(member=self.m2).code
        r = self.post(self.arun, self.url, self.NEW, "patch")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()["team"]["changes"][0]["status"], "pending")
        self.assertEqual(self.sent()[0].to, ["boss@example.com"])
        self.assertEqual(bala.get("/api/me").json()["me"]["name"], "Bala")  # nothing changed yet
        self.assertEqual(self.post(self.arun, self.url, self.NEW, "patch").status_code, 409)  # one at a time
        self.assertEqual(self.decide().status_code, 200)
        self.assertEqual(bala.get("/api/me").status_code, 401)
        self.m2.refresh_from_db()
        self.assertEqual((self.m2.email, self.m2.medical_note, self.m2.account_ready), ("charan@example.com", "", False))
        self.assertNotEqual(EntryPass.objects.get().code, old_code)  # Bala's printed pass is dead
        self.assertEqual({m.to[0] for m in self.sent()}, {"charan@example.com", "arun@example.com"})
        self.assertEqual(self.decide().status_code, 409)  # already decided

    def test_fixing_a_typo_keeps_the_login(self):
        bala = self.login_member("bala@example.com")
        self.post(self.arun, self.url, {"name": "Bala S", "email": "bala@example.com", "phone": "9876500000", "reason": "Typo"}, "patch")
        self.assertEqual(MemberChange.objects.get().after, {"name": "Bala S"})
        Member.objects.filter(pk=self.m2.pk).update(phone="9111111111")  # changed meanwhile: must survive
        self.decide()
        self.assertEqual(bala.get("/api/me").json()["me"]["name"], "Bala S")
        self.assertEqual(Member.objects.get(pk=self.m2.pk).phone, "9111111111")

    def test_reject_needs_a_reason_and_changes_nothing(self):
        self.post(self.arun, self.url, self.NEW, "patch")
        self.assertEqual(self.decide("reject").status_code, 400)
        self.assertEqual(self.decide("explode").status_code, 404)
        self.assertEqual(self.decide("reject", "Not allowed now").status_code, 200)
        self.assertEqual(Member.objects.get(pk=self.m2.pk).name, "Bala")
        self.assertIn("Not allowed now", self.sent()[-1].body)
        self.assertEqual(self.arun.get("/api/me").json()["team"]["changes"][0]["review_note"], "Not allowed now")

    def test_remove_waits_for_admin_and_history_survives(self):
        self.assertEqual(self.post(self.arun, self.url, {}, "delete").status_code, 400)  # needs a reason
        self.assertEqual(self.post(self.arun, self.url, {"reason": "Dropped out"}, "delete").status_code, 200)
        self.assertTrue(Member.objects.filter(pk=self.m2.pk).exists())
        self.assertEqual(self.decide().status_code, 200)
        self.assertFalse(Member.objects.filter(pk=self.m2.pk).exists())
        change = MemberChange.objects.get()
        self.assertEqual((change.status, change.member, change.before["name"]), ("approved", None, "Bala"))
        self.assertEqual({m.to[0] for m in self.sent()}, {"boss@example.com", "bala@example.com", "arun@example.com"})

    def test_paying_before_the_review_blocks_removal(self):
        self.post(self.arun, self.url, {"reason": "Dropped out"}, "delete")
        self.post(self.login_member("bala@example.com"), "/api/me/payment", {**PAYER, "transaction_id": "pay_BALA12345678"})
        self.assertEqual(self.decide().status_code, 409)
        self.assertEqual(MemberChange.objects.get().status, "pending")
        self.assertEqual(self.decide("reject", "Already paid").status_code, 200)

    def test_email_taken_before_the_review(self):
        self.post(self.arun, self.url, self.NEW, "patch")
        Member.objects.create(team=self.team, name="Other", email="charan@example.com")
        self.assertEqual(self.decide().status_code, 409)
        self.assertEqual(Member.objects.get(pk=self.m2.pk).name, "Bala")

    def test_only_admins_review_and_only_leads_ask(self):
        self.post(self.arun, self.url, self.NEW, "patch")
        gate = self.login_staff("gate1", "another-long-password-123")
        self.assertEqual(self.decide(client=gate).status_code, 403)
        self.assertEqual(self.decide(client=self.arun).status_code, 401)
        self.assertEqual(gate.get("/api/admin/changes").status_code, 403)
        self.assertEqual(self.login_staff().get("/api/admin/changes").json()["changes"][0]["team"]["code"], "HS3-T001")
        bala = self.login_member("bala@example.com")
        self.assertEqual(self.post(bala, self.url, self.NEW, "patch").status_code, 403)
        self.assertEqual(bala.get("/api/me").json()["team"]["changes"], [])
        change = MemberChange.objects.get()
        self.assertEqual(self.post(bala, f"/api/me/team/changes/{change.id}", {}, "delete").status_code, 403)
        self.assertEqual(self.post(self.arun, f"/api/me/team/changes/{change.id}", {}, "delete").status_code, 200)
        self.assertEqual(self.decide().status_code, 409)

    def test_impossible_requests(self):
        me = f"/api/me/team/members/{self.lead.id}"
        same = {"name": "Bala", "email": "bala@example.com", "phone": "9876500000", "reason": "Nothing"}
        self.assertEqual(self.post(self.arun, self.url, same, "patch").status_code, 400)
        self.assertEqual(self.post(self.arun, self.url, {**same, "email": "arun@example.com"}, "patch").status_code, 409)
        self.assertEqual(self.post(self.arun, me, self.NEW, "patch").status_code, 409)  # lead's own email
        self.assertEqual(self.post(self.arun, me, {"reason": "Leaving"}, "delete").status_code, 409)
        self.assertEqual(MemberChange.objects.count(), 0)

    def test_admin_removing_the_member_closes_the_request(self):
        self.post(self.arun, self.url, self.NEW, "patch")
        self.assertEqual(self.login_staff().delete(f"/api/admin/members/{self.m2.id}").status_code, 200)
        self.assertEqual(MemberChange.objects.get().status, "cancelled")

    def test_checked_in_member_cannot_be_swapped(self):
        EntryPass.objects.create(member=self.m2, checked_in_at=timezone.now())
        self.post(self.arun, self.url, self.NEW, "patch")
        self.assertEqual(self.decide().status_code, 409)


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

    def test_limit_messages_of_different_mail_services(self):
        for text in ("550 5.4.5 Daily user sending limit exceeded", "You have reached your daily email limit", "Sending quota exceeded", "Not enough credits"):
            self.assertTrue(mailer._is_quota(text), text)
        for text in ("452 4.2.2 The recipient's mailbox is over quota", "552 Message size limit exceeded", "550 5.1.1 No such user"):
            self.assertFalse(mailer._is_quota(text), text)

    def test_replies_go_to_a_real_mailbox(self):
        self.queue()
        self.assertEqual(self.sent()[0].reply_to, ["hacksprint.official@gmail.com"])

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

    def test_worker_url_and_queued_header(self):
        self.assertEqual(self.post(self.c(), "/api/internal/mail").status_code, 404)
        with self.captureOnCommitCallbacks(execute=True):
            r = self.post(self.c(), "/api/auth/code", {"email": "arun@example.com"})
        # captureOnCommitCallbacks runs them after the response, so only the queue is checked here.
        self.assertEqual(OutboxEmail.objects.count(), 1)
        self.assertNotIn("X-HS-Mail-Queued", self.c().get("/api/session"))
        r = self.c(csrf=True).post("/api/internal/mail", HTTP_X_HS_WORKER=SECRET)
        self.assertEqual(r.json(), {"sent": 1, "remaining": 0})

    def test_invitations_are_queued_for_everyone_once(self):
        admin = self.login_staff()
        self.assertEqual(self.post(admin, "/api/admin/invites", {"scope": "uninvited"}).json(), {"queued": 2})
        self.assertEqual(self.post(admin, "/api/admin/invites", {"scope": "uninvited"}).json(), {"queued": 0})
        sent = self.sent()
        self.assertEqual(len(sent), 2)
        self.assertNotIn(PASSWORD, sent[0].body)
