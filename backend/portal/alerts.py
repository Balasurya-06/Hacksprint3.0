"""Emails the organisers when a request crashes, so they hear about it before a participant does."""

import hashlib
import logging

from django.conf import settings
from django.core.cache import cache
from django.core.mail import EmailMessage

QUIET_SECONDS = 15 * 60


class AlertEmailHandler(logging.Handler):
    """Sends where it broke and the error, never form data, cookies or passwords."""

    def emit(self, record):
        try:
            recipients = settings.HS_ALERT_EMAILS
            if not recipients or getattr(record, "status_code", 500) < 500:
                return
            request = getattr(record, "request", None)
            where = f"{request.method} {request.path}" if request is not None else record.name
            kind = record.exc_info[0].__name__ if record.exc_info and record.exc_info[0] else "Error"
            key = "alert:" + hashlib.sha256(f"{where}|{kind}".encode()).hexdigest()[:32]
            if not cache.add(key, 1, timeout=QUIET_SECONDS):
                return  # already told them about this one
            tb = record.exc_info[2] if record.exc_info else None
            line = ""
            while tb:
                line, tb = f"{tb.tb_frame.f_code.co_filename}:{tb.tb_lineno} in {tb.tb_frame.f_code.co_name}", tb.tb_next
            EmailMessage(
                f"[HackSprint site] {kind} at {where}"[:200],
                f"Something on the site just failed.\n\nPage: {where}\nError: {kind}\nCode: {line or 'unknown'}\n\n"
                f"The full details are in the backend's logs. You won't get another email about this same problem for "
                f"{QUIET_SECONDS // 60} minutes.",
                settings.DEFAULT_FROM_EMAIL,
                recipients,
            ).send(fail_silently=True)
        except Exception:  # an alert must never make things worse
            pass
