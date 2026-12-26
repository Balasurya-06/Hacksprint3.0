"""Participant endpoints: login (email + own password), email codes, dashboard, payment submission, team changes, entry pass."""

import hashlib
from datetime import date

from django.conf import settings
from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.utils import timezone

from .accounts import allow_setup, find_member, password_matches, read_password, send_code, set_password, start_session, use_code
from .models import EntryPass, Member, MemberChange, SiteConfig, Team
from .security import (
    ApiError,
    api_view,
    audit,
    clean_email,
    clean_name,
    clean_phone,
    clean_text,
    clean_txn,
    client_ip,
    enforce_limit,
    member_required,
    read_json,
)
from .services import (
    change_dict,
    clean_stay,
    config_public,
    latest_submission,
    member_public,
    request_change,
    submission_dict,
    submit_payment,
    welcome_member,
)

# Nobody could pay on the college's page before this day. Keep in step with PAYMENTS_FROM in lib/fee.ts.
PAYMENTS_FROM = date(2026, 12, 26)

# One answer for every failure, so the forms don't reveal who is registered or shortlisted.
LOGIN_FAILED = (
    "Wrong email or password. First time here, or forgot it? Use the link below to get a code by email. "
    "Only members of shortlisted teams can log in."
)
CODE_FAILED = "That code is wrong or has expired. Check the latest email, or ask for a new code."


def _key(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()[:24]


def _limit_codes(request, email: str) -> None:
    # A whole college can share one IP address, so that limit is loose; the one per email is tight.
    enforce_limit(f"code-ip:{client_ip(request)}", 200, 3600)
    enforce_limit(f"code-email:{_key(email)}", 8, 3600, "Too many codes requested for this email. Please try again in an hour.")


@api_view(["POST"])
def login(request):
    data = read_json(request)
    email = clean_email(data.get("email"))
    password = read_password(data)
    enforce_limit(f"member-login-ip:{client_ip(request)}", 200, 3600)
    enforce_limit(f"member-login-email:{_key(email)}", 10, 3600)
    member = find_member(email)
    if not password_matches(member, password):
        raise ApiError(LOGIN_FAILED, 400)
    if not member.account_ready:  # the old shared password only starts the one-time setup
        _limit_codes(request, email)
        send_code(member)
        return JsonResponse({"ok": True, "next": "code"})
    start_session(request, member)
    request.member = member
    audit(request, "member_login", member.email)
    return JsonResponse({"ok": True, "next": "dashboard"})


@api_view(["POST"])
def request_code(request):
    """First time or forgot password: email a code. The answer is the same whether or not the email is registered."""
    email = clean_email(read_json(request).get("email"))
    _limit_codes(request, email)
    member = find_member(email)
    if member:
        send_code(member)
    return JsonResponse({"ok": True, "next": "code"})


@api_view(["POST"])
def verify_code(request):
    data = read_json(request)
    email = clean_email(data.get("email"))
    code = clean_text(data.get("code"), "Code", max_len=12).replace(" ", "")
    enforce_limit(f"code-try-ip:{client_ip(request)}", 400, 3600)
    enforce_limit(f"code-try-email:{_key(email)}", 30, 3600)
    member = find_member(email)
    if member is None or not use_code(email, code):
        raise ApiError(CODE_FAILED, 400)
    if member.email_verified_at is None:
        member.email_verified_at = timezone.now()
        member.save(update_fields=["email_verified_at"])
    allow_setup(request, member)
    request.member = member
    audit(request, "member_email_verified", member.email)
    return JsonResponse({"ok": True, "next": "password", "name": member.name})


@api_view(["POST"])
def choose_password(request):
    member, was_reset = set_password(request, read_password(read_json(request)))
    start_session(request, member)
    request.member = member
    audit(request, "member_password_reset" if was_reset else "member_password_set", member.email)
    return JsonResponse({"ok": True, "next": "dashboard"})


@api_view(["POST"])
def logout(request):
    request.session.flush()
    return JsonResponse({"ok": True})


def _dashboard(member: Member) -> dict:
    cfg = SiteConfig.load()
    team = member.team
    teammates = list(team.members.all())
    sub = latest_submission(member)
    changes = list(team.member_changes.all()[:20]) if member.is_leader else []
    # Only someone verified can have a pass, so everyone else skips that query.
    pass_ready = member.payment_status == Member.PayStatus.VERIFIED and EntryPass.objects.filter(member=member).exists()
    return {
        "me": {
            **member_public(member),
            "submission": submission_dict(sub),
            "stay_payments": [submission_dict(s) for s in member.submissions.filter(purpose="stay").order_by("created_at")],
            "pass_ready": pass_ready,
            "medical_note": member.medical_note,
            "medical_updated_at": member.medical_updated_at.isoformat() if member.medical_updated_at else None,
        },
        "team": {
            "code": team.code,
            "name": team.name,
            "status": team.status,
            "track": team.track,
            "size": len(teammates),
            "max_size": settings.HS_MAX_TEAM_SIZE,
            "paid": sum(1 for m in teammates if m.payment_status == Member.PayStatus.VERIFIED),
            # Teammates' contact details are shown only to the team lead.
            "members": [member_public(m, include_contact=member.is_leader or m.id == member.id) for m in teammates],
            # What the lead asked for and what the organisers decided, newest first.
            "changes": [change_dict(c) for c in changes],
        },
        "config": config_public(cfg),
        "payment_url": cfg.payment_link if team.status == Team.Status.SHORTLISTED else None,
    }


@api_view(["GET"])
@member_required
def me(request):
    return JsonResponse(_dashboard(request.member))


@api_view(["POST"])
@member_required
def submit_txn(request):
    member = request.member
    enforce_limit(f"txn:{member.id}", 10, 3600)
    data = read_json(request)
    txn = clean_txn(data.get("transaction_id"))
    try:
        paid_on = date.fromisoformat(str(data.get("paid_on") or ""))
    except ValueError:
        raise ApiError("Choose the date you paid.")
    if not PAYMENTS_FROM <= paid_on <= timezone.localdate():
        raise ApiError(f"The payment date must be between {PAYMENTS_FROM:%d %b %Y} and today.")
    # The same fields as the college page, so the organisers can find the payment in the college's list.
    payer = {
        "payer_name": clean_text(data.get("payer_name"), "Payer name", max_len=80, min_len=2),
        "college": clean_text(data.get("college"), "College name", max_len=120, min_len=2),
        "department": clean_text(data.get("department"), "Department", max_len=80, min_len=2),
        "team_name": clean_text(data.get("team_name"), "Team name", max_len=80, min_len=2),
        "email": clean_email(data.get("email")),
        "phone": clean_phone(data.get("phone"), "Mobile phone", required=True),
        "phone2": clean_phone(data.get("phone2"), "Mobile number 2"),
    }
    nights, room, arrival = clean_stay(data)
    sub = submit_payment(member, txn, paid_on, payer, data.get("purpose") or "entry", nights, room, arrival)
    audit(request, "payment_submitted", member.email, transaction_id=txn, submission=sub.id)
    member.refresh_from_db()
    return JsonResponse(_dashboard(member))


# ── Team lead: add members, ask to edit or remove them ─────────────────
def _lead_guard(request) -> Member:
    member = request.member
    if not member.is_leader:
        raise ApiError("Only the team lead can change team members.", 403)
    cfg = SiteConfig.load()
    if not cfg.team_edits_open or cfg.deadline_passed():
        raise ApiError("Team changes are closed. Contact the organisers.", 403)
    enforce_limit(f"lead-edit:{member.team_id}", 40, 3600)
    return member


def _member_fields(data: dict) -> dict:
    return {
        "name": clean_name(data.get("name")),
        "email": clean_email(data.get("email")),
        "phone": clean_phone(data.get("phone"), required=True),
        "college": clean_text(data.get("college"), "College", max_len=120, required=False),
    }


@api_view(["POST"])
@member_required
def add_member(request):
    lead = _lead_guard(request)
    fields = _member_fields(read_json(request))
    try:
        with transaction.atomic():
            team = Team.objects.select_for_update().get(pk=lead.team_id)
            if team.members.count() >= settings.HS_MAX_TEAM_SIZE:
                raise ApiError(f"A team can have at most {settings.HS_MAX_TEAM_SIZE} members.", 409)
            new = Member.objects.create(team=team, **fields)
            welcome_member(new, lead.name)
    except IntegrityError:
        raise ApiError("That email is already registered to another participant.", 409)
    audit(request, "lead_added_member", new.email, team=lead.team.code)
    return JsonResponse(_dashboard(lead))


@api_view(["PATCH", "DELETE"])
@member_required
def change_member(request, member_id: int):
    """Edit or remove a member. This only files a request: an admin has to approve it (services.review_change)."""
    lead = _lead_guard(request)
    data = read_json(request)
    kind = MemberChange.Kind.REMOVE if request.method == "DELETE" else MemberChange.Kind.EDIT
    reason = clean_text(data.get("reason"), "Reason", max_len=300, min_len=3)
    fields = _member_fields(data) if kind == MemberChange.Kind.EDIT else {}
    change = request_change(lead, member_id, kind, fields, reason)
    audit(request, f"lead_asked_to_{kind}_member", change.before["email"], team=lead.team.code, after=change.after, reason=reason)
    return JsonResponse(_dashboard(lead))


@api_view(["DELETE"])
@member_required
def cancel_change(request, change_id: int):
    lead = request.member
    if not lead.is_leader:
        raise ApiError("Only the team lead can do this.", 403)
    pending = MemberChange.objects.filter(pk=change_id, team_id=lead.team_id, status=MemberChange.Status.PENDING)
    if not pending.update(status=MemberChange.Status.CANCELLED, reviewed_at=timezone.now()):
        raise ApiError("This request was already decided. Refresh the page.", 409)
    audit(request, "lead_cancelled_change", str(change_id), team=lead.team.code)
    return JsonResponse(_dashboard(lead))


@api_view(["POST"])
@member_required
def update_medical(request):
    """A participant tells the organisers about medical conditions or special needs (optional, private)."""
    member = request.member
    enforce_limit(f"medical:{member.id}", 20, 3600)
    note = clean_text(read_json(request).get("note"), "Note", max_len=600, required=False)
    Member.objects.filter(pk=member.pk).update(medical_note=note, medical_updated_at=timezone.now() if note else None)
    audit(request, "medical_note_updated", member.email, cleared=not note)
    member.refresh_from_db()
    return JsonResponse(_dashboard(member))


@api_view(["GET"])
@member_required
def my_pass(request):
    member = request.member
    pass_ = EntryPass.objects.filter(member=member).first()
    if member.payment_status != Member.PayStatus.VERIFIED or pass_ is None:
        raise ApiError("Your pass unlocks after your payment is verified.", 403)
    return JsonResponse(
        {
            "code": pass_.code,
            "name": member.name,
            "email": member.email,
            "college": member.college,
            "is_leader": member.is_leader,
            "team_code": member.team.code,
            "team_name": member.team.name,
            "issued_at": pass_.issued_at.isoformat(),
        }
    )
