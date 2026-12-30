"""Participant logins: one-time email codes, personal passwords and sessions.

First time, forgot password and "log in with the old shared password" are the same three steps:
get a code by email → type it → choose a password. Typing the code proves the email is theirs.
"""

import secrets
import time
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.contrib.auth.password_validation import get_password_validators, validate_password
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac

from .mailer import queue_mail
from .models import LoginCode, Member, OutboxEmail, Team
from .security import ApiError
from .services import check_participant_password

CODE_MINUTES = 10
CODE_TRIES = 5
RESEND_SECONDS = 60
SETUP_SECONDS = 15 * 60  # time to choose a password after typing the code

_VALIDATORS = "django.contrib.auth.password_validation."
PASSWORD_RULES = get_password_validators(
    [
        {"NAME": _VALIDATORS + "MinimumLengthValidator", "OPTIONS": {"min_length": 8}},
        {"NAME": _VALIDATORS + "CommonPasswordValidator"},
        {"NAME": _VALIDATORS + "NumericPasswordValidator"},
        {"NAME": _VALIDATORS + "UserAttributeSimilarityValidator", "OPTIONS": {"user_attributes": ("name", "email", "phone")}},
    ]
)


def find_member(email: str) -> Member | None:
    """The member who may log in with this email: anyone in a shortlisted team, even before results are published."""
    return Member.objects.select_related("team").filter(email=email, team__status=Team.Status.SHORTLISTED).first()


def read_password(data: dict, key: str = "password") -> str:
    value = data.get(key)
    if not isinstance(value, str) or not value:
        raise ApiError("Password is required.")
    if len(value) > 128:
        raise ApiError("Password is too long (max 128 characters).")
    return value


def password_matches(member: Member | None, password: str) -> bool:
    if member and member.password_hash:
        return check_password(password, member.password_hash)
    make_password(password)  # same work as above, so the answer takes equally long for unknown emails
    return member is not None and check_participant_password(" ".join(password.split()))


# ── One-time codes ─────────────────────────────────────────────────────
def _code_hash(email: str, code: str) -> str:
    return salted_hmac("portal.login-code", f"{email}:{code}", algorithm="sha256").hexdigest()


def send_code(member: Member) -> None:
    now = timezone.now()
    with transaction.atomic():
        Member.objects.select_for_update().get(pk=member.pk)  # two clicks at once → one code
        codes = LoginCode.objects.filter(email=member.email, used=False)
        if codes.filter(created_at__gt=now - timedelta(seconds=RESEND_SECONDS), attempts__lt=CODE_TRIES).exists():
            return  # one is on its way; sending another would make it stop working
        codes.update(used=True)
        LoginCode.objects.filter(created_at__lt=now - timedelta(days=1)).delete()
        code = f"{secrets.randbelow(10**6):06d}"
        expires = now + timedelta(minutes=CODE_MINUTES)
        LoginCode.objects.create(email=member.email, code_hash=_code_hash(member.email, code), expires_at=expires)
        queue_mail(
            member.email,
            f"{code} is your HackSprint 3.0 code",
            f"Hi {member.name},\n\nYour code for the HackSprint 3.0 participant portal is:\n\n    {code}\n\n"
            f"Type it on the login page to confirm this email address and choose your password. It works for {CODE_MINUTES} minutes.\n\n"
            "Never share this code: the organisers will not ask for it. If you didn't request it, ignore this email and nothing changes.\n\n"
            "— Team HackSprint 3.0",
            kind=OutboxEmail.Kind.CODE,
            expires_at=expires,
        )


def use_code(email: str, code: str) -> bool:
    """True once for the right code. Returns instead of raising, so a wrong try is always counted."""
    with transaction.atomic():
        row = LoginCode.objects.select_for_update().filter(email=email, used=False, expires_at__gt=timezone.now()).order_by("-id").first()
        if row is None or row.attempts >= CODE_TRIES:
            return False
        if constant_time_compare(row.code_hash, _code_hash(email, code)):
            row.used = True
            row.save(update_fields=["used"])
            return True
        row.attempts += 1
        row.save(update_fields=["attempts"])
        return False


# ── Sessions ───────────────────────────────────────────────────────────
def allow_setup(request, member: Member) -> None:
    """The code was right: this browser may choose a password, and nothing else, for a few minutes."""
    request.session.flush()
    request.session["setup"] = {"id": member.id, "ver": member.session_version, "at": time.time()}
    request.session.set_expiry(SETUP_SECONDS)


def set_password(request, password: str) -> tuple[Member, bool]:
    """→ (member, was it a reset). Every other device is logged out."""
    grant = request.session.get("setup") or {}
    with transaction.atomic():
        member = Member.objects.select_for_update().filter(pk=grant.get("id"), session_version=grant.get("ver")).first()
        if member is None or time.time() - grant["at"] > SETUP_SECONDS or find_member(member.email) is None:
            raise ApiError("This took too long. Ask for a new code and try again.", 401)
        try:
            validate_password(password, member, PASSWORD_RULES)
        except ValidationError as e:
            raise ApiError(" ".join(e.messages))
        if check_participant_password(" ".join(password.split())):
            raise ApiError("That's the old shared password. Choose one only you know.")
        was_reset = bool(member.password_hash)
        member.password_hash = make_password(password)
        member.session_version += 1
        member.save(update_fields=["password_hash", "session_version", "updated_at"])
        if was_reset:
            queue_mail(
                member.email,
                "Your HackSprint 3.0 password was changed",
                f"Hi {member.name},\n\nYour participant portal password was just changed, and other devices were logged out.\n\n"
                f"Wasn't you? Choose a new one with \"Forgot password\" at {settings.SITE_URL}/portal and tell the organisers.\n\n— Team HackSprint 3.0",
            )
    return member, was_reset


def start_session(request, member: Member) -> None:
    # A fresh session on every login (stops session fixation); a staff login on the same browser is dropped.
    request.session.flush()
    request.session["member_id"] = member.id
    request.session["member_ver"] = member.session_version
    request.session.set_expiry(settings.HS_PARTICIPANT_SESSION_SECONDS)
    member.last_login_at = timezone.now()
    member.save(update_fields=["last_login_at"])
