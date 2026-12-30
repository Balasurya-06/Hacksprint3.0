"""Shared request helpers: JSON parsing, input cleaning, rate limits, auth guards, audit."""

import functools
import json
import re
import time
import unicodedata

from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.http import JsonResponse

from .models import AuditLog, Member


class ApiError(Exception):
    def __init__(self, message: str, status: int = 400, **extra):
        super().__init__(message)
        self.message = message
        self.status = status
        self.extra = extra


def api_view(methods):
    """Restrict methods and turn ApiError into a JSON answer."""

    allowed = {m.upper() for m in methods}

    def decorator(fn):
        @functools.wraps(fn)
        def wrapper(request, *args, **kwargs):
            if request.method not in allowed:
                return JsonResponse({"error": "Method not allowed."}, status=405)
            try:
                return fn(request, *args, **kwargs)
            except ApiError as exc:
                return JsonResponse({"error": exc.message, **exc.extra}, status=exc.status)

        return wrapper

    return decorator


def read_json(request) -> dict:
    if not request.body:
        return {}
    if "application/json" not in request.META.get("CONTENT_TYPE", ""):
        raise ApiError("Send JSON.", 415)
    try:
        data = json.loads(request.body)
    except (ValueError, UnicodeDecodeError):
        raise ApiError("Malformed JSON.")
    if not isinstance(data, dict):
        raise ApiError("Malformed JSON.")
    return data


# ── Input cleaning ─────────────────────────────────────────────────────
_CONTROL = re.compile(r"[\x00-\x1f\x7f]")


def clean_text(value, field: str, *, max_len: int, min_len: int = 0, required: bool = True) -> str:
    if value is None:
        value = ""
    if not isinstance(value, str):
        raise ApiError(f"{field} must be text.")
    value = unicodedata.normalize("NFKC", value)
    value = _CONTROL.sub(" ", value)
    value = " ".join(value.split())
    if required and not value:
        raise ApiError(f"{field} is required.")
    if value and len(value) < min_len:
        raise ApiError(f"{field} is too short.")
    if len(value) > max_len:
        raise ApiError(f"{field} is too long (max {max_len} characters).")
    return value


def clean_name(value, field="Name") -> str:
    name = clean_text(value, field, max_len=80, min_len=2)
    if any(ch in name for ch in "<>{}\\"):
        raise ApiError(f"{field} has characters that aren't allowed.")
    return name


def clean_email(value, field="Email") -> str:
    email = clean_text(value, field, max_len=254).lower()
    try:
        validate_email(email)
    except ValidationError:
        raise ApiError(f"{field} is not a valid email address.")
    return email


def clean_phone(value, field="Phone", required=False) -> str:
    raw = clean_text(value, field, max_len=20, required=required)
    if not raw:
        return ""
    digits = re.sub(r"\D", "", raw)
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if not 10 <= len(digits) <= 15:
        raise ApiError(f"{field} must be a 10-digit mobile number.")
    return digits


TXN_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_\-/.]{5,39}$")


def clean_txn(value, field="Transaction ID") -> str:
    txn = clean_text(value, field, max_len=60).replace(" ", "")
    if not TXN_RE.match(txn):
        raise ApiError(f"{field} looks wrong. Copy it exactly from your payment receipt (e.g. pay_ABC123xyz45678).")
    return txn


# ── Rate limiting (shared DB cache → works across workers) ─────────────
def hit_limit(bucket: str, limit: int, window_seconds: int) -> bool:
    """Count one hit; return True when the caller is over the limit."""
    key = f"rl:{bucket}:{int(time.time() // window_seconds)}"
    added = cache.add(key, 1, timeout=window_seconds + 5)
    if added:
        return False
    try:
        count = cache.incr(key)
    except ValueError:
        cache.set(key, 1, timeout=window_seconds + 5)
        count = 1
    return count > limit


def enforce_limit(bucket: str, limit: int, window_seconds: int, message="Too many attempts. Please wait a few minutes and try again."):
    if hit_limit(bucket, limit, window_seconds):
        raise ApiError(message, 429)


def client_ip(request) -> str:
    return getattr(request, "hs_client_ip", "") or request.META.get("REMOTE_ADDR", "")


# ── Auth guards ────────────────────────────────────────────────────────
def current_member(request) -> Member | None:
    member_id = request.session.get("member_id")
    if not member_id:
        return None
    member = Member.objects.select_related("team").filter(pk=member_id).first()
    if member is None or member.session_version != request.session.get("member_ver"):
        request.session.pop("member_id", None)
        request.session.pop("member_ver", None)
        return None
    if member.team.status != member.team.Status.SHORTLISTED or not member.account_ready:
        return None
    return member


def member_required(fn):
    @functools.wraps(fn)
    def wrapper(request, *args, **kwargs):
        member = current_member(request)
        if member is None:
            raise ApiError("Please log in again.", 401)
        request.member = member
        return fn(request, *args, **kwargs)

    return wrapper


def staff_role(user) -> str | None:
    if not (user and user.is_authenticated and user.is_active):
        return None
    if user.is_superuser:
        return "admin"
    if user.is_staff:
        return "coordinator"
    return None


def staff_perms(user) -> set[str]:
    """Everything for admins; for coordinators, what the admin ticked.
    A staff account without a profile (made with the old 'volunteer' command) can only check people in."""
    from .models import STAFF_PERMISSIONS, StaffProfile

    role = staff_role(user)
    if role is None:
        return set()
    if role == "admin":
        return set(STAFF_PERMISSIONS)
    profile = StaffProfile.objects.filter(user=user).first()
    return set(profile.clean_permissions()) if profile else {"checkin"}


def require_perm(request, perm: str | None):
    """perm=None → admins only. Raises ApiError when the logged-in staff member lacks it."""
    role = staff_role(request.user)
    if role is None:
        raise ApiError("Please log in to the organiser console.", 401)
    if role == "admin":
        return
    if perm is None or perm not in staff_perms(request.user):
        raise ApiError("Your coordinator account doesn't have permission for this. Ask the admin.", 403)


def staff_required(perm: str | None = None):
    """perm=None → admins only; otherwise admins or coordinators granted `perm`."""

    def decorator(fn):
        @functools.wraps(fn)
        def wrapper(request, *args, **kwargs):
            require_perm(request, perm)
            return fn(request, *args, **kwargs)

        return wrapper

    return decorator


# ── Audit trail ────────────────────────────────────────────────────────
def audit(request, action: str, target: str = "", **detail):
    if getattr(request, "user", None) is not None and request.user.is_authenticated:
        actor = f"staff:{request.user.get_username()}"
    elif getattr(request, "member", None) is not None:
        actor = f"member:{request.member.email}"
    else:
        actor = "anonymous"
    AuditLog.objects.create(actor=actor[:160], action=action, target=target[:200], detail=detail, ip=client_ip(request)[:45])
