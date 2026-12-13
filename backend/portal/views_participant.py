"""Participant endpoints: email-code login, dashboard, payment submission, team edits, entry pass."""

import hashlib
from datetime import date

from django.conf import settings
from django.contrib.auth import logout as auth_logout
from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.utils import timezone

from .models import EntryPass, Member, SiteConfig, Team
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
    current_member,
    enforce_limit,
    member_required,
    read_json,
)
from .services import (
    check_login_code,
    config_public,
    issue_login_code,
    latest_submission,
    member_public,
    payment_url_for,
    submission_dict,
    submit_payment,
)

GENERIC_SENT = "If this email belongs to a shortlisted participant, a 6-digit code is on its way. Check your inbox and spam folder."


def _may_log_in(member: Member | None) -> bool:
    """Only members of shortlisted teams, and only after results are published."""
    return bool(member and member.team.status == Team.Status.SHORTLISTED and SiteConfig.load().results_live())


def _key(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()[:24]


@api_view(["POST"])
def request_code(request):
    data = read_json(request)
    email = clean_email(data.get("email"))
    ip = client_ip(request)
    enforce_limit(f"otp-ip:{ip}", 20, 3600)
    enforce_limit(f"otp-email:{_key(email)}", 3, 600, "A code was sent recently. Wait 10 minutes before asking again, and check your spam folder.")
    member = Member.objects.select_related("team").filter(email=email).first()
    if _may_log_in(member):
        issue_login_code(member)
        audit(request, "login_code_sent", member.email)
    return JsonResponse({"ok": True, "message": GENERIC_SENT})


@api_view(["POST"])
def verify_code(request):
    data = read_json(request)
    email = clean_email(data.get("email"))
    code = clean_text(data.get("code"), "Code", max_len=6, min_len=6)
    if not code.isdigit():
        raise ApiError("The code is 6 digits.")
    enforce_limit(f"otp-verify-ip:{client_ip(request)}", 30, 3600)
    enforce_limit(f"otp-verify-email:{_key(email)}", 10, 3600)
    if not check_login_code(email, code):
        raise ApiError("That code is wrong or has expired. Ask for a new one.", 400)
    member = Member.objects.select_related("team").filter(email=email).first()
    if not _may_log_in(member):
        raise ApiError("Login opens for shortlisted teams once the results are announced.", 403)
    # Fresh session id on every login (stops session fixation); staff login on the same browser is dropped.
    if request.user.is_authenticated:
        auth_logout(request)
    request.session.cycle_key()
    request.session["member_id"] = member.id
    request.session["member_ver"] = member.session_version
    request.session.set_expiry(settings.HS_PARTICIPANT_SESSION_SECONDS)
    member.last_login_at = timezone.now()
    member.save(update_fields=["last_login_at"])
    request.member = member
    audit(request, "member_login", member.email)
    return JsonResponse({"ok": True})


@api_view(["POST"])
def logout(request):
    request.session.flush()
    return JsonResponse({"ok": True})


def _dashboard(member: Member) -> dict:
    cfg = SiteConfig.load()
    team = member.team
    teammates = list(team.members.all())
    sub = latest_submission(member)
    pass_ready = member.payment_status == Member.PayStatus.VERIFIED and EntryPass.objects.filter(member=member).exists()
    return {
        "me": {
            **member_public(member),
            "submission": submission_dict(sub),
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
        },
        "config": config_public(cfg),
        "payment_url": payment_url_for(member, cfg) if team.status == Team.Status.SHORTLISTED else None,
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
    paid_on = None
    if data.get("paid_on"):
        try:
            paid_on = date.fromisoformat(str(data["paid_on"]))
        except ValueError:
            raise ApiError("Payment date is not valid.")
        if paid_on > timezone.localdate() or paid_on.year < 2026:
            raise ApiError("Payment date is not valid.")
    note = clean_text(data.get("note"), "Note", max_len=300, required=False)
    sub = submit_payment(member, txn, paid_on, note)
    audit(request, "payment_submitted", member.email, transaction_id=txn, submission=sub.id)
    member.refresh_from_db()
    return JsonResponse(_dashboard(member))


# ── Team lead: manage members ──────────────────────────────────────────
def _lead_guard(request) -> Member:
    member = request.member
    if not member.is_leader:
        raise ApiError("Only the team lead can change team members.", 403)
    cfg = SiteConfig.load()
    if not cfg.team_edits_open or cfg.deadline_passed():
        raise ApiError("Team changes are closed. Contact the organisers.", 403)
    if member.team.status == Team.Status.WITHDRAWN:
        raise ApiError("This team is withdrawn.", 403)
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
    except IntegrityError:
        raise ApiError("That email is already registered to another participant.", 409)
    audit(request, "lead_added_member", new.email, team=lead.team.code)
    return JsonResponse(_dashboard(lead))


@api_view(["PATCH", "DELETE"])
@member_required
def change_member(request, member_id: int):
    lead = _lead_guard(request)
    with transaction.atomic():
        target = Member.objects.select_for_update().filter(pk=member_id, team_id=lead.team_id).first()
        if target is None:
            raise ApiError("Member not found in your team.", 404)
        if not target.can_be_changed:
            raise ApiError("This member has already submitted a payment, so their details are locked. Contact the organisers.", 409)
        if request.method == "DELETE":
            if target.is_leader:
                raise ApiError("The team lead can't be removed.", 409)
            if target.team.members.count() <= 1:
                raise ApiError("A team needs at least one member.", 409)
            email = target.email
            target.delete()
            audit(request, "lead_removed_member", email, team=lead.team.code)
            lead.refresh_from_db()
            return JsonResponse(_dashboard(lead))
        fields = _member_fields(read_json(request))
        if target.is_leader and fields["email"] != target.email:
            raise ApiError("The team lead's email can only be changed by the organisers.", 409)
        before = {"name": target.name, "email": target.email, "phone": target.phone}
        if fields["email"] != target.email:
            target.session_version += 1  # a new person takes this seat → old logins end
            target.invited_at = None
        for k, v in fields.items():
            setattr(target, k, v)
        try:
            with transaction.atomic():
                target.save()
        except IntegrityError:
            raise ApiError("That email is already registered to another participant.", 409)
    audit(request, "lead_changed_member", target.email, team=lead.team.code, before=before)
    lead.refresh_from_db()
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


__all__ = ["request_code", "verify_code", "logout", "me", "submit_txn", "add_member", "change_member", "update_medical", "my_pass", "current_member"]
