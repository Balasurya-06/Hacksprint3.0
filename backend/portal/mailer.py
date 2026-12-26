"""The mail queue: nothing on the site sends email directly, it calls queue_mail().

    queue_mail()  saves the email in the database, in the same transaction as the change it is about,
                  then puts its id on a Redis queue.
    run()         the worker. Takes ids off the queue and sends them for a few seconds.

Vercel has no always-on process, so the website starts the worker (lib/mailWorker.ts): right after any request that
queued an email, about once a minute while anyone uses the site, and once a day by cron.

Why no email is skipped: the database row is the truth and Redis only the order of work. An email leaves the queue
only when the mail server accepted it. If a worker dies, Redis is down or the server refuses, the row is still
"queued" and the next run picks it up. (Dying between "accepted" and "saved" sends that one email twice.)
"""

import hashlib
import logging
import re
import secrets
import smtplib
import threading
import time
from datetime import timedelta

import httpx
from django.conf import settings
from django.core.mail import EmailMessage, get_connection
from django.db import transaction
from django.db.models import F
from django.utils import timezone
from upstash_redis import Redis

from .models import OutboxEmail

log = logging.getLogger(__name__)

Kind, Status = OutboxEmail.Kind, OutboxEmail.Status

RUN_SECONDS = 8  # stays inside the shortest limit a serverless host gives a request
LEASE = timedelta(minutes=2)  # an email a worker took but never finished is free again after this
MAX_ATTEMPTS = 24  # with the waits below, about 18 hours of trying
MAX_WORKERS = 3  # mail servers refuse many logins at once
QUOTA_WAIT = timedelta(minutes=30)

queued_in_request = threading.local()  # read by the middleware, so the website knows to start the worker


# ── Queueing ───────────────────────────────────────────────────────────
def queue_mail(to: str, subject: str, body: str, *, kind: str = Kind.NOTICE, expires_at=None) -> None:
    queue_many([OutboxEmail(to=to, subject=" ".join(subject.split())[:200], body=body, kind=kind, expires_at=expires_at)])


def queue_many(emails: list[OutboxEmail]) -> None:
    if not emails:
        return
    saved = OutboxEmail.objects.bulk_create(emails)
    transaction.on_commit(lambda: _announce(saved))


def _announce(emails) -> None:
    queued_in_request.flag = True
    queue = _Queue.connect()
    if queue:
        queue.add(emails)


# ── Redis: two sorted sets of email ids, oldest first ──────────────────
_clients: dict = {}


def _client():
    url, token = settings.HS_REDIS_URL, settings.HS_REDIS_TOKEN
    if not (url and token):
        return None
    if (url, token) not in _clients:
        client = Redis(url=url, token=token, rest_retries=1, rest_retry_interval=0.2, allow_telemetry=False)
        client._http._client.timeout = httpx.Timeout(3)  # the SDK waits forever by default
        _clients[(url, token)] = client
    return _clients[(url, token)]


class _Queue:
    """Any Redis trouble turns it off for the rest of the run; the worker then reads the database instead."""

    def __init__(self, client):
        db = settings.DATABASES["default"]
        # A laptop using the same Redis with another database must not take the live site's ids.
        where = hashlib.sha256(f"{db.get('HOST')}/{db.get('NAME')}/{db.get('USER')}".encode()).hexdigest()[:8]
        self.client, self.prefix = client, f"hs3:mail:{where}"
        self.slot = self.token = None

    @classmethod
    def connect(cls):
        try:
            client = _client()
        except Exception:
            log.exception("Mail queue: bad Redis settings")
            return None
        return cls(client) if client else None

    def _do(self, call, default=None):
        if self.client is None:
            return default
        try:
            return call(self.client)
        except Exception as exc:
            log.warning("Mail queue: Redis unavailable (%s), using the database", type(exc).__name__)
            self.client = None
            return default

    def add(self, emails) -> None:
        for bulk in (False, True):
            scores = {str(e.pk): e.pk for e in emails if (e.kind == Kind.BULK) == bulk}
            if scores:  # adding an id twice changes nothing
                self._do(lambda r: r.zadd(self._key(bulk), scores, nx=True))

    def pop(self, bulk: bool) -> int | None:
        hit = self._do(lambda r: r.zpopmin(self._key(bulk)))
        return int(hit[0][0]) if hit else None

    def _key(self, bulk: bool) -> str:
        return f"{self.prefix}:{'bulk' if bulk else 'urgent'}"

    def take_slot(self) -> bool:
        """At most MAX_WORKERS at a time. True as well when Redis can't say."""
        self.token = secrets.token_hex(8)
        for i in range(MAX_WORKERS):
            key = f"{self.prefix}:worker:{i}"
            if self._do(lambda r: r.set(key, self.token, nx=True, ex=60)):
                self.slot = key
                return True
        return self.client is None

    def free_slot(self) -> None:
        if self.slot and self._do(lambda r: r.get(self.slot)) == self.token:
            self._do(lambda r: r.delete(self.slot))


# ── The worker ─────────────────────────────────────────────────────────
def _due():
    return OutboxEmail.objects.filter(status=Status.QUEUED, next_try_at__lte=timezone.now())


def _bulk_allowed() -> bool:
    limit = settings.HS_MAIL_BULK_STOP_AT
    return not limit or OutboxEmail.objects.filter(sent_at__gt=timezone.now() - timedelta(days=1)).count() < limit


def _next_id(queue: _Queue | None, bulk_ok: bool) -> int | None:
    if queue and queue.client:
        for bulk in (False, True) if bulk_ok else (False,):
            found = queue.pop(bulk)
            if found:
                return found
        if queue.client:
            return None
    due = _due().order_by("id").values_list("id", flat=True)
    return due.exclude(kind=Kind.BULK).first() or (due.filter(kind=Kind.BULK).first() if bulk_ok else None)


def _lease(email_id: int) -> OutboxEmail | None:
    """Take one email. The row only changes for one worker, so two can never send the same one."""
    email = _due().filter(pk=email_id).first()
    if email is None:
        return None
    taken = OutboxEmail.objects.filter(pk=email.pk, status=Status.QUEUED, next_try_at=email.next_try_at).update(
        next_try_at=timezone.now() + LEASE, attempts=F("attempts") + 1
    )
    if not taken:
        return None
    email.attempts += 1
    return email


# "Daily user sending limit exceeded", "sending quota reached", "not enough credits"… Mail services word it differently.
# It must not match a limit of the recipient's own mailbox ("over quota") or of one message ("size limit").
_QUOTA = re.compile(
    r"\b5\.4\.5\b|\b(daily|hourly|monthly|sending)\b.{0,30}\b(limit|quota)|\b(not enough|insufficient|no more|out of)\b.{0,20}\bcredits?\b",
    re.IGNORECASE | re.DOTALL,
)


def _is_quota(text: str) -> bool:
    return bool(_QUOTA.search(text))


def _smtp_problem(exc: Exception) -> tuple[int, str]:
    """(SMTP code or 0, readable text)"""
    code, text = getattr(exc, "smtp_code", 0), getattr(exc, "smtp_error", "") or str(exc)
    if isinstance(exc, smtplib.SMTPRecipientsRefused) and exc.recipients:
        code, text = next(iter(exc.recipients.values()))
    if isinstance(text, bytes):
        text = text.decode("utf-8", "replace")
    return code, f"{type(exc).__name__}: {code or ''} {text}"[:300]


def _failed(email: OutboxEmail, exc: Exception) -> bool:
    """Decide what happens to an email that didn't go out. True = the mail account hit its daily limit."""
    code, text = _smtp_problem(exc)
    row = OutboxEmail.objects.filter(pk=email.pk)
    if _is_quota(text):
        row.update(attempts=email.attempts - 1, last_error=text)  # not this email's fault
        OutboxEmail.objects.filter(status=Status.QUEUED).update(next_try_at=timezone.now() + QUOTA_WAIT)
        log.error("Mail queue: the mail account reached its daily limit. Emails wait and are retried every 30 minutes.")
        return True
    # An address that doesn't exist, or a message that can't be built, will never work.
    # (OSError covers network and TLS trouble, some of which is a ValueError too.)
    hopeless = (isinstance(exc, smtplib.SMTPRecipientsRefused) and code >= 500) or (isinstance(exc, ValueError) and not isinstance(exc, OSError))
    if hopeless or email.attempts >= MAX_ATTEMPTS:
        row.update(status=Status.FAILED, last_error=text)
        log.warning("Mail queue: gave up on email %s after %s attempts (%s)", email.pk, email.attempts, type(exc).__name__)
    else:
        wait = min(30 * 2 ** (email.attempts - 1), 3600)
        row.update(next_try_at=timezone.now() + timedelta(seconds=wait), last_error=text)
    return False


def run(seconds: float = RUN_SECONDS) -> dict:
    started, sent = time.monotonic(), 0
    queue = _Queue.connect()
    if queue and not queue.take_slot():
        return {"sent": 0, "remaining": _remaining()}  # enough workers are already busy
    connection = None
    try:
        # Whatever is due but missing from Redis (a retry, a crashed worker, a Redis outage) goes back on it.
        if queue:
            queue.add(list(_due().only("id", "kind").order_by("id")[:500]))
        while time.monotonic() - started < seconds:
            email_id = _next_id(queue, _bulk_allowed())
            if email_id is None:
                break
            email = _lease(email_id)
            if email is None:
                continue
            if email.expires_at and email.expires_at <= timezone.now():
                OutboxEmail.objects.filter(pk=email.pk).update(status=Status.EXPIRED, body="")
                continue
            try:
                if connection is None:
                    connection = get_connection()
                    connection.open()  # one login for the whole run
                EmailMessage(
                    email.subject, email.body, settings.DEFAULT_FROM_EMAIL, [email.to], reply_to=[settings.HS_REPLY_TO], connection=connection
                ).send()
            except Exception as exc:
                _close(connection)
                connection = None
                if _failed(email, exc):
                    break
            else:
                OutboxEmail.objects.filter(pk=email.pk).update(status=Status.SENT, sent_at=timezone.now(), body="", last_error="")
                sent += 1
    finally:
        _close(connection)
        if queue:
            queue.free_slot()
    return {"sent": sent, "remaining": _remaining()}


def _close(connection) -> None:
    try:
        if connection:
            connection.close()
    except Exception:  # already gone
        pass


def _remaining() -> int:
    """How many could be sent right now."""
    due = _due()
    return (due if _bulk_allowed() else due.exclude(kind=Kind.BULK)).count()


# ── For the organiser console ──────────────────────────────────────────
def summary() -> dict:
    day = timezone.now() - timedelta(days=1)
    waiting = OutboxEmail.objects.filter(status=Status.QUEUED)
    return {
        "waiting": waiting.count(),
        "retrying": waiting.filter(attempts__gt=0).exclude(last_error="").count(),
        "sent_24h": OutboxEmail.objects.filter(sent_at__gt=day).count(),
        "bulk_paused": waiting.filter(kind=Kind.BULK).exists() and not _bulk_allowed(),
        "failed": [
            {"id": e.id, "to": e.to, "subject": e.subject, "error": e.last_error, "created_at": e.created_at.isoformat()}
            for e in OutboxEmail.objects.filter(status=Status.FAILED).order_by("-id")[:100]
        ],
    }


def retry_failed() -> int:
    """Put failed emails back on the queue (login codes are useless by now, so those are dropped)."""
    failed = OutboxEmail.objects.filter(status=Status.FAILED)
    failed.filter(kind=Kind.CODE).update(status=Status.EXPIRED, body="")
    emails = list(failed.exclude(kind=Kind.CODE))
    OutboxEmail.objects.filter(pk__in=[e.pk for e in emails]).update(status=Status.QUEUED, attempts=0, next_try_at=timezone.now(), last_error="")
    transaction.on_commit(lambda: _announce(emails))
    return len(emails)
