"""Organiser dashboard endpoints. Admin = Django superuser; volunteer = staff user (gate check-in only)."""

import csv
import hashlib
from datetime import datetime

from django.conf import settings
from django.contrib.auth import authenticate, login, logout
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.db.models import Count, Max, Prefetch, Q
from django.http import HttpResponse, JsonResponse
from django.utils import timezone

from .importers import build_team_template, read_table, receipt_rows, team_rows
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError

from . import mailer
from .models import STAFF_PERMISSIONS, AuditLog, CollegeReceipt, EntryPass, Member, MemberChange, PaymentSubmission, SiteConfig, StaffProfile, Team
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
    hit_limit,
    read_json,
    require_perm,
    staff_perms,
    staff_required,
    staff_role,
)
from .services import (
    apply_member_edit,
    change_dict,
    check_admin_password,
    clean_stay,
    config_public,
    create_claim,
    iso,
    results_payload,
    receipt_match,
    reject_submission,
    reopen_submission,
    review_change,
    send_invites,
    submission_dict,
    verify_submission,
)


# ── Session ────────────────────────────────────────────────────────────
@api_view(["POST"])
def staff_login(request):
    data = read_json(request)
    username = clean_text(data.get("username"), "Username", max_len=150)
    password = data.get("password")
    if not isinstance(password, str) or not password or len(password) > 256:
        raise ApiError("Password is required.")
    ip = client_ip(request)
    user_key = hashlib.sha256(username.lower().encode()).hexdigest()[:24]
    enforce_limit(f"staff-login-ip:{ip}", 20, 900)
    # Only failures count per username, and the lock lifts after 15 minutes.
    fail_key = f"staff-fail:{user_key}"
    if (cache.get(fail_key) or 0) >= 6:
        raise ApiError("Too many failed attempts for this account. Wait 15 minutes.", 429)
    user = authenticate(request, username=username, password=password)
    if user is None or staff_role(user) is None:
        cache.set(fail_key, (cache.get(fail_key) or 0) + 1, 900)
        AuditLog.objects.create(actor="anonymous", action="staff_login_failed", target=username[:200], ip=ip[:45])
        raise ApiError("Wrong username or password.", 401)
    cache.delete(fail_key)
    if user.is_superuser:
        # Admins use the admin form: an ADMIN_LOGIN_EMAILS address plus the admin password.
        AuditLog.objects.create(actor="anonymous", action="admin_password_login_refused", target=username[:200], ip=ip[:45])
        raise ApiError("Admins log in on the admin form with their email.", 403)
    request.session.flush()
    login(request, user)
    request.session.set_expiry(settings.HS_STAFF_SESSION_SECONDS)
    audit(request, "staff_login", username)
    return JsonResponse({"ok": True, "user": _staff_user(user)})


@api_view(["POST"])
def staff_logout(request):
    logout(request)
    return JsonResponse({"ok": True})


# ── Admin login (registered admin email + shared admin password) ───────
def _is_admin_email(email: str) -> bool:
    return email in settings.HS_ADMIN_EMAILS


def _admin_user_for(email: str):
    """The superuser account behind an admin email: an existing account with that email, or a new one (no password)."""
    User = get_user_model()
    user = User.objects.filter(email__iexact=email, is_superuser=True).order_by("id").first()
    if user is None:
        user = User.objects.filter(username__iexact=email).first()
    if user is None:
        user = User(username=email, email=email)
        user.set_unusable_password()
    user.is_superuser = True
    user.is_staff = True
    user.is_active = True
    user.save()
    return user


@api_view(["POST"])
def admin_email_login(request):
    data = read_json(request)
    email = clean_email(data.get("email"))
    password = data.get("password")
    if not isinstance(password, str) or not password.strip() or len(password) > 256:
        raise ApiError("Password is required.")
    ip = client_ip(request)
    enforce_limit(f"admin-login-ip:{ip}", 20, 900)
    # Locked per email *and* network, so a stranger can't lock the admins out from elsewhere.
    fail_key = "admin-fail:" + hashlib.sha256(f"{email}|{ip}".encode()).hexdigest()[:24]
    if (cache.get(fail_key) or 0) >= 6:
        raise ApiError("Too many failed attempts. Wait 15 minutes.", 429)
    if not check_admin_password(password.strip()) or not _is_admin_email(email):
        cache.set(fail_key, (cache.get(fail_key) or 0) + 1, 900)
        AuditLog.objects.create(actor="anonymous", action="staff_login_failed", target=email[:200], ip=ip[:45])
        raise ApiError("Wrong email or password.", 400)
    cache.delete(fail_key)
    user = _admin_user_for(email)
    request.session.flush()
    login(request, user, backend="django.contrib.auth.backends.ModelBackend")
    request.session.set_expiry(settings.HS_STAFF_SESSION_SECONDS)
    audit(request, "staff_login", email, method="admin_password")
    return JsonResponse({"ok": True, "user": _staff_user(user)})


def _staff_user(user) -> dict:
    profile = StaffProfile.objects.filter(user=user).first()
    return {
        "username": user.get_username(),
        "display_name": (profile.display_name if profile else "") or user.get_username(),
        "role": staff_role(user),
        "permissions": sorted(staff_perms(user)),
    }


@api_view(["GET"])
def staff_me(request):
    if staff_role(request.user) is None:
        raise ApiError("Not logged in.", 401)
    return JsonResponse({"user": _staff_user(request.user), "config": config_public(SiteConfig.load())})


# ── Result reveal preview (works before the announcement, for testing) ─
@api_view(["GET"])
@staff_required("overview")
def results_preview(request):
    return JsonResponse(results_payload(SiteConfig.load(), preview=True))


# ── Overview ───────────────────────────────────────────────────────────
@api_view(["GET"])
@staff_required("overview")
def stats(request):
    cfg = SiteConfig.load()
    active = Member.objects.filter(team__status=Team.Status.SHORTLISTED)
    by_status = dict(active.values_list("payment_status").annotate(n=Count("id")))
    teams = Team.objects.values("status").annotate(n=Count("id"))
    team_counts = {t["status"]: t["n"] for t in teams}
    fully_paid = (
        Team.objects.filter(status=Team.Status.SHORTLISTED)
        .annotate(total=Count("members"), paid=Count("members", filter=Q(members__payment_status=Member.PayStatus.VERIFIED)))
        .filter(total__gt=0)
    )
    fully_paid_n = sum(1 for t in fully_paid if t.total == t.paid)
    verified = by_status.get(Member.PayStatus.VERIFIED, 0)
    return JsonResponse(
        {
            "teams": {
                "shortlisted": team_counts.get(Team.Status.SHORTLISTED, 0),
                "waitlist": team_counts.get(Team.Status.WAITLIST, 0),
                "withdrawn": team_counts.get(Team.Status.WITHDRAWN, 0),
                "fully_paid": fully_paid_n,
            },
            "members": {
                "total": active.count(),
                "unpaid": by_status.get(Member.PayStatus.UNPAID, 0),
                "pending": by_status.get(Member.PayStatus.PENDING, 0),
                "verified": verified,
                "rejected": by_status.get(Member.PayStatus.REJECTED, 0),
                "invited": active.filter(invited_at__isnull=False).count(),
                "logged_in": active.filter(last_login_at__isnull=False).count(),
                "account_ready": active.filter(email_verified_at__isnull=False).exclude(password_hash="").count(),
            },
            "collected_inr": verified * cfg.fee_inr,  # entry fees only, to compare with expected_inr
            "expected_inr": active.count() * cfg.fee_inr,
            "changes_waiting": MemberChange.objects.filter(status=MemberChange.Status.PENDING).count(),
            "receipts": CollegeReceipt.objects.count(),
            "checked_in": EntryPass.objects.filter(checked_in_at__isnull=False).count(),
            "passes": EntryPass.objects.count(),
        }
    )


# ── Teams & members ────────────────────────────────────────────────────
def _team_dict(team: Team, show_medical: bool = False) -> dict:
    members = []
    for m in team.members.all():
        subs = [s for s in m.submissions.all() if s.purpose == PaymentSubmission.Purpose.ENTRY]
        latest = max(subs, key=lambda s: s.created_at) if subs else None
        pass_ = getattr(m, "entry_pass", None)  # None when no pass exists yet
        members.append(
            {
                "id": m.id,
                "name": m.name,
                "email": m.email,
                "phone": m.phone,
                "college": m.college,
                "is_leader": m.is_leader,
                "payment_status": m.payment_status,
                "submission": submission_dict(latest),
                "account_ready": m.account_ready,
                "invited_at": iso(m.invited_at),
                "last_login_at": iso(m.last_login_at),
                "pass_code": pass_.code if pass_ else None,
                "checked_in_at": iso(pass_.checked_in_at) if pass_ else None,
                **({"medical_note": m.medical_note} if show_medical else {}),
            }
        )
    return {
        "id": team.id,
        "code": team.code,
        "name": team.name,
        "college": team.college,
        "announcement_order": team.announcement_order,
        "status": team.status,
        "track": team.track,
        "notes": team.notes,
        "members": members,
        "paid": sum(1 for m in members if m["payment_status"] == Member.PayStatus.VERIFIED),
    }


def _teams_qs():
    return Team.objects.prefetch_related(
        Prefetch("members", queryset=Member.objects.select_related("entry_pass").prefetch_related("submissions"))
    )


def _team_by_id(team_id: int) -> Team:
    team = _teams_qs().filter(pk=team_id).first()
    if team is None:
        raise ApiError("Team not found.", 404)
    return team


def _member_input(data: dict) -> dict:
    return {
        "name": clean_name(data.get("name")),
        "email": clean_email(data.get("email")),
        "phone": clean_phone(data.get("phone")),
        "college": clean_text(data.get("college"), "College", max_len=120, required=False),
    }


def _team_fields(data: dict, partial=False) -> dict:
    out = {}
    if "code" in data:
        out["code"] = clean_text(str(data["code"] or "").upper(), "Team ID", max_len=16)
    if not partial or "name" in data:
        out["name"] = clean_text(data.get("name"), "Team name", max_len=80, min_len=2)
    if not partial or "status" in data:
        status = data.get("status") or Team.Status.SHORTLISTED
        if status not in Team.Status.values:
            raise ApiError("Unknown team status.")
        out["status"] = status
    if not partial or "track" in data:
        out["track"] = clean_text(data.get("track"), "Track", max_len=60, required=False)
    if not partial or "notes" in data:
        out["notes"] = clean_text(data.get("notes"), "Notes", max_len=2000, required=False)
    return out


@api_view(["GET", "POST"])
@staff_required("teams_view")
def teams(request):
    if request.method == "GET":
        show_medical = "medical" in staff_perms(request.user)
        return JsonResponse({"uses_shortlist_sheet": SiteConfig.load().uses_shortlist_sheet, "teams": [_team_dict(t, show_medical) for t in _teams_qs().order_by("code")], "fee_inr": SiteConfig.load().fee_inr})
    require_perm(request, "teams_edit")
    data = read_json(request)
    fields = _team_fields(data)
    announcement = data.get("announcement") is True
    if announcement:
        fields["code"] = clean_text(data.get("code"), "Team ID", max_len=16).upper()
        fields["college"] = clean_text(data.get("college"), "College name", max_len=120)
        fields["status"] = Team.Status.SHORTLISTED
        if data.get("members"):
            raise ApiError("Upload team members separately.")
    raw_members = data.get("members") or []
    if not isinstance(raw_members, list) or not (0 if announcement else 1) <= len(raw_members) <= settings.HS_MAX_TEAM_SIZE:
        raise ApiError(f"A team needs 1 to {settings.HS_MAX_TEAM_SIZE} members.")
    members = [_member_input(m if isinstance(m, dict) else {}) for m in raw_members]
    if len({m["email"] for m in members}) != len(members):
        raise ApiError("Two members have the same email.")
    try:
        with transaction.atomic():
            if announcement:
                SiteConfig.objects.select_for_update().get(pk=SiteConfig.load().pk)
                last = Team.objects.aggregate(last=Max("announcement_order"))["last"]
                fields["announcement_order"] = (last or 0) + 1
            team = Team.objects.create(code=fields.pop("code", None) or Team.next_code(), **fields)
            for i, m in enumerate(members):
                Member.objects.create(team=team, is_leader=(i == 0), **m)
    except IntegrityError:
        raise ApiError("A team with that ID or name, or a member with one of those emails, already exists.", 409)
    audit(request, "team_created", team.code, name=team.name)
    return JsonResponse({"team": _team_dict(_team_by_id(team.id))}, status=201)


@api_view(["PATCH", "DELETE"])
@staff_required("teams_edit")
def team_detail(request, team_id: int):
    team = _team_by_id(team_id)
    if request.method == "DELETE":
        code = team.code
        paid = team.members.filter(payment_status=Member.PayStatus.VERIFIED).count()
        if paid:  # real money is recorded here: admins only, and they must type the team code
            if staff_role(request.user) != "admin":
                raise ApiError("This team has verified payments. Only an admin can delete it.", 403)
            if str(read_json(request).get("confirm", "")).strip().upper() != code.upper():
                raise ApiError(f"This team has verified payments. Type {code} to delete it.", 409)
        record = {"name": team.name, "members": [m.email for m in team.members.all()], "verified_payments": paid}
        team.delete()
        audit(request, "team_deleted", code, **record)
        return JsonResponse({"ok": True})
    fields = _team_fields(read_json(request), partial=True)
    for k, v in fields.items():
        setattr(team, k, v)
    try:
        team.save()
    except IntegrityError:
        raise ApiError("Another team already has that ID or name.", 409)
    audit(request, "team_updated", team.code, **fields)
    return JsonResponse({"team": _team_dict(_team_by_id(team.id))})


@api_view(["POST"])
@staff_required("teams_edit")
def team_add_member(request, team_id: int):
    fields = _member_input(read_json(request))
    try:
        with transaction.atomic():
            team = Team.objects.select_for_update().filter(pk=team_id).first()
            if team is None:
                raise ApiError("Team not found.", 404)
            if team.members.count() >= settings.HS_MAX_TEAM_SIZE:
                raise ApiError(f"A team can have at most {settings.HS_MAX_TEAM_SIZE} members.", 409)
            m = Member.objects.create(team=team, is_leader=not team.members.exists(), **fields)
    except IntegrityError:
        raise ApiError("That email is already registered to another participant.", 409)
    audit(request, "member_added", m.email, team=team.code)
    return JsonResponse({"team": _team_dict(_team_by_id(team_id))}, status=201)


@api_view(["PATCH", "DELETE"])
@staff_required("teams_edit")
def member_detail(request, member_id: int):
    with transaction.atomic():
        m = Member.objects.select_for_update().select_related("team").filter(pk=member_id).first()
        if m is None:
            raise ApiError("Member not found.", 404)
        team_id = m.team_id
        if request.method == "DELETE":
            if m.payment_status == Member.PayStatus.VERIFIED or m.submissions.filter(status=PaymentSubmission.Status.VERIFIED).exists():
                raise ApiError("This member has a verified payment. Undo the verification first.", 409)
            if m.is_leader and m.team.members.count() > 1:
                raise ApiError("Make someone else the team lead before removing this member.", 409)
            email = m.email
            m.changes.filter(status=MemberChange.Status.PENDING).update(
                status=MemberChange.Status.CANCELLED, reviewed_at=timezone.now(), review_note="Removed by the organisers"
            )
            m.delete()
            audit(request, "member_deleted", email)
            return JsonResponse({"team": _team_dict(_team_by_id(team_id))})
        data = read_json(request)
        fields = _member_input(data)
        before = {"name": m.name, "email": m.email, "phone": m.phone}
        if data.get("make_leader") is True and not m.is_leader:
            Member.objects.filter(team_id=team_id, is_leader=True).update(is_leader=False)
            m.is_leader = True
        apply_member_edit(m, fields)
    audit(request, "member_updated", m.email, before=before)
    return JsonResponse({"team": _team_dict(_team_by_id(team_id))})


@api_view(["POST"])
@staff_required("payments")
def member_record_payment(request, member_id: int):
    """Organiser enters a transaction ID on a member's behalf (e.g. they paid but can't log in) and verifies it."""
    data = read_json(request)
    txn = clean_txn(data.get("transaction_id"))
    note = clean_text(data.get("note"), "Note", max_len=300, required=False)
    nights, room, arrival = clean_stay(data, need_arrival=False)
    try:
        with transaction.atomic():
            m = Member.objects.select_for_update().filter(pk=member_id).first()
            if m is None:
                raise ApiError("Member not found.", 404)
            sub = create_claim(m, txn, data.get("purpose") or "entry", nights, room, stay_arrival=arrival, recorded_by_admin=True, admin_note=note)
    except IntegrityError:
        raise ApiError("That transaction ID is already claimed by another member.", 409)
    verify_submission(sub.id, request.user, note or "Recorded by organiser")
    audit(request, "payment_recorded_and_verified", m.email, transaction_id=txn)
    return JsonResponse({"team": _team_dict(_team_by_id(m.team_id))})


@api_view(["POST"])
@staff_required("teams_edit")
def add_team_names(request):
    """Paste just the team names, so results can be published. Members can be imported later."""
    raw = read_json(request).get("names")
    if not isinstance(raw, str):
        raise ApiError("Paste the team names, one per line.")
    lines = [line for line in raw.splitlines() if line.strip()]
    if not lines:
        raise ApiError("Paste the team names, one per line.")
    if len(lines) > 500:
        raise ApiError("Too many names at once (max 500).")
    names: dict[str, str] = {}
    for line in lines:
        try:
            name = clean_text(line, "Team name", max_len=80, min_len=2)
        except ApiError as e:
            raise ApiError(f"'{line.strip()[:40]}': {e.message} Nothing was added.")
        names.setdefault(name.lower(), name)
    existing = set(Team.objects.filter(name_key__in=names).values_list("name_key", flat=True))
    new = [name for key, name in names.items() if key not in existing]
    with transaction.atomic():
        for name in new:
            Team.objects.create(code=Team.next_code(), name=name)
    audit(request, "team_names_added", f"{len(new)} teams", already_there=len(lines) - len(new))
    return JsonResponse({"added": len(new), "already_there": len(lines) - len(new)})


@transaction.atomic
def _import_shortlist(request, rows, dry_run):
    if not rows or set(rows[0]) != {"teamid", "teamname", "collegename"}:
        raise ApiError("Upload only Team ID, Team Name and College Name. Use Teams & members for member details.")
    cfg = SiteConfig.objects.select_for_update().get(pk=SiteConfig.load().pk)
    teams = list(Team.objects.select_for_update())
    by_code = {t.code: t for t in teams}
    by_name = {t.name_key: t for t in teams}
    codes, names = set(), set()
    errors, plan = [], []
    for number, row in enumerate(rows, 2):
        try:
            code = clean_text(row.get("teamid", "").upper(), "Team ID", max_len=16)
            name = clean_text(row.get("teamname"), "Team name", min_len=2, max_len=80)
            college = clean_text(row.get("collegename"), "College name", max_len=120)
            key = " ".join(name.lower().split())
            if code in codes or key in names:
                raise ApiError("Duplicate team ID or team name.")
            if (code in by_code and by_code[code].name_key != key) or (key in by_name and by_name[key].code != code):
                raise ApiError("The team ID and name conflict with an existing team.")
            codes.add(code)
            names.add(key)
            plan.append({"code": code, "name": name, "college": college})
        except ApiError as exc:
            errors.append(f"Row {number}: {exc.message}")
    if not dry_run and not errors:
        Team.objects.filter(announcement_order__isnull=False).update(announcement_order=None)
        for position, item in enumerate(plan, 1):
            team = by_code.get(item["code"]) or Team(code=item["code"])
            team.name = item["name"]
            team.college = item["college"]
            team.status = Team.Status.SHORTLISTED
            team.announcement_order = position
            team.save()
        cfg.uses_shortlist_sheet = True
        cfg.save(update_fields=["uses_shortlist_sheet"])
        audit(request, "shortlist_imported", f"{len(plan)} teams")
    return JsonResponse({
        "dry_run": dry_run, "committed": not dry_run and not errors,
        "teams": len(plan), "members": 0, "preview": plan, "errors": errors[:200],
    }, status=422 if errors else 200)


@api_view(["POST"])
@staff_required("teams_edit")
def import_teams(request):
    dry_run = request.POST.get("dry_run") == "1"
    rows = read_table(request.FILES.get("file"))
    if request.POST.get("results") == "1":
        return _import_shortlist(request, rows, dry_run)
    members_only = SiteConfig.load().uses_shortlist_sheet
    if members_only and (not rows or not {"teamid", "teamname"} <= rows[0].keys()):
        raise ApiError("Use the member template with the shortlisted Team ID and Team Name.")
    require_id = any("teamid" in row for row in rows)
    groups = team_rows(rows)
    errors, plan = [], []
    seen_emails: set[str] = set()
    existing_emails = set(Member.objects.values_list("email", flat=True))
    existing_names = set(Team.objects.values_list("name_key", flat=True))
    # Teams added by name only: the file fills in their members instead of clashing.
    name_only = {t.name_key: t for t in Team.objects.filter(members__isnull=True)}
    existing_codes = set(Team.objects.values_list("code", flat=True))
    pending_by_code = {t.code: t for t in name_only.values() if t.announcement_order is not None and t.status == Team.Status.SHORTLISTED}
    for g in groups:
        label = f"Team '{g['team_name'] or '?'}' (row {g['row']})"
        try:
            name = clean_text(g["team_name"], "Team name", max_len=80, min_len=2)
        except ApiError as e:
            errors.append(f"{label}: {e.message}")
            continue
        name_key = " ".join(name.lower().split())
        code = g["team_code"].strip().upper()
        if members_only:
            fill = pending_by_code.pop(code, None)
            if not fill or fill.name_key != name_key or not g["members"]:
                errors.append(f"{label}: use a matching shortlisted ID and name, with member details. Each team can be filled once.")
                continue
            g["status"] = ""
        else:
            fill = name_only.pop(name_key, None)
            if fill and fill.announcement_order is not None and code != fill.code:
                errors.append(f"{label}: use the original shortlisted Team ID.")
                continue
        if fill is None and name_key in existing_names:
            errors.append(f"{label}: a team with this name already exists.")
            continue
        status = g["status"] if g["status"] in Team.Status.values else Team.Status.SHORTLISTED
        if (require_id and not code) or len(code) > 16:
            errors.append(f"{label}: enter a Team ID of 1 to 16 characters.")
            continue
        if (not code and not g["members"]) or len(g["members"]) > settings.HS_MAX_TEAM_SIZE:
            errors.append(f"{label}: has {len(g['members'])} members (must be 1–{settings.HS_MAX_TEAM_SIZE}).")
            continue
        members, bad = [], False
        for raw in g["members"]:
            try:
                if members_only and not raw.get("college"):
                    raw["college"] = fill.college
                m = _member_input(raw)
            except ApiError as e:
                errors.append(f"Row {raw['row']}: {e.message}")
                bad = True
                continue
            if m["email"] in seen_emails or m["email"] in existing_emails:
                errors.append(f"Row {raw['row']}: email {m['email']} is used more than once / already registered.")
                bad = True
                continue
            seen_emails.add(m["email"])
            members.append({**m, "is_leader": raw["is_leader"]})
        if bad:
            continue
        leaders = [m for m in members if m["is_leader"]]
        if len(leaders) != 1:
            for i, m in enumerate(members):
                m["is_leader"] = i == 0
        if code and code in existing_codes and not (fill and fill.code == code):
            errors.append(f"{label}: team code {code} already exists.")
            continue
        plan.append({"name": name, "status": status, "track": g["track"][:60], "code": code, "members": members, "fill": fill, "status_given": bool(g["status"])})
        existing_names.add(name_key)
        if code:
            existing_codes.add(code)
    summary = {
        "teams": len(plan),
        "members": sum(len(p["members"]) for p in plan),
        "errors": errors[:200],
        "preview": [{"code": p["code"], "name": p["name"], "status": p["status"], "members": [m["name"] for m in p["members"]]} for p in plan[:200]],
    }
    if dry_run or errors:
        return JsonResponse({"dry_run": True, "committed": False, **summary}, status=200 if not errors else 422)
    with transaction.atomic():
        for p in plan:
            team = p["fill"]
            if team:
                team.code = p["code"] or team.code
                team.track = p["track"] or team.track
                if p["status_given"]:
                    team.status = p["status"]
                team.save()
            else:
                team = Team.objects.create(code=p["code"] or Team.next_code(), name=p["name"], status=p["status"], track=p["track"])
            for m in p["members"]:
                Member.objects.create(team=team, **m)
    audit(request, "teams_imported", f"{len(plan)} teams", members=summary["members"])
    return JsonResponse({"dry_run": False, "committed": True, **summary})


@api_view(["POST"])
@staff_required("emails")
def send_invite_emails(request):
    data = read_json(request)
    scope = data.get("scope", "uninvited")
    try:
        team_id = int(data.get("team_id") or 0)
        member_id = int(data.get("member_id") or 0)
    except (TypeError, ValueError):
        raise ApiError("Bad id.")
    qs = Member.objects.select_related("team").filter(team__status=Team.Status.SHORTLISTED)
    if scope == "uninvited":
        qs = qs.filter(invited_at__isnull=True)
    elif scope == "team":
        qs = qs.filter(team_id=team_id)
    elif scope == "member":
        qs = qs.filter(pk=member_id)
    else:
        raise ApiError("Unknown scope.")
    queued = send_invites(list(qs.order_by("team__code", "id")))  # only saved here; the mail worker sends them
    audit(request, "invites_queued", scope, queued=queued)
    return JsonResponse({"queued": queued})


@api_view(["GET", "POST"])
@staff_required("emails")
def mail_status(request):
    """What the mail queue is doing. POST: try the failed emails again."""
    if request.method == "POST":
        audit(request, "failed_emails_retried", "", emails=mailer.retry_failed())
    return JsonResponse(mailer.summary())


# ── Member changes asked for by team leads (admins only) ───────────────
@api_view(["GET"])
@staff_required(None)
def member_changes(request):
    rows = MemberChange.objects.select_related("team", "member", "requested_by", "reviewed_by")
    waiting = list(rows.filter(status=MemberChange.Status.PENDING).order_by("created_at"))
    decided = list(rows.exclude(status=MemberChange.Status.PENDING).order_by("-reviewed_at")[:100])
    return JsonResponse(
        {
            "changes": [
                {
                    **change_dict(c),
                    "team": {"id": c.team.id, "code": c.team.code, "name": c.team.name},
                    "payment_status": c.member.payment_status if c.member else None,
                    "requested_by": c.requested_by.name if c.requested_by else None,
                    "reviewed_by": c.reviewed_by.get_username() if c.reviewed_by else None,
                }
                for c in waiting + decided
            ]
        }
    )


@api_view(["POST"])
@staff_required(None)
def member_change_action(request, change_id: int, action: str):
    if action not in ("approve", "reject"):
        raise ApiError("Unknown action.", 404)
    approve = action == "approve"
    note = clean_text(read_json(request).get("note"), "Reason", max_len=300, min_len=0 if approve else 3, required=not approve)
    c = review_change(change_id, approve, request.user, note)
    audit(request, f"member_change_{c.status}", c.before.get("email", ""), team=c.team.code, kind=c.kind, before=c.before, after=c.after, note=note)
    return JsonResponse({"ok": True, "status": c.status})


# ── Payments queue ─────────────────────────────────────────────────────
@api_view(["GET"])
@staff_required("payments")
def payments(request):
    fee = SiteConfig.load().fee_inr
    subs = list(PaymentSubmission.objects.select_related("member", "member__team", "reviewed_by").order_by("-created_at"))
    receipts = {r.payment_id: r for r in CollegeReceipt.objects.filter(payment_id__in={s.transaction_id for s in subs})}
    lower_receipts = {}
    if len(receipts) < len({s.transaction_id for s in subs}):
        for r in CollegeReceipt.objects.all().only("id", "payment_id"):
            lower_receipts[r.payment_id.lower()] = r.payment_id
    out = []
    for s in subs:
        r = receipts.get(s.transaction_id)
        case_hint = None
        if r is None and s.transaction_id.lower() in lower_receipts:
            case_hint = lower_receipts[s.transaction_id.lower()]
        out.append(
            {
                **submission_dict(s),
                "member": {"id": s.member.id, "name": s.member.name, "email": s.member.email, "phone": s.member.phone, "is_leader": s.member.is_leader},
                "team": {"id": s.member.team.id, "code": s.member.team.code, "name": s.member.team.name},
                "payer_note": s.payer_note,
                "admin_note": s.admin_note,
                "recorded_by_admin": s.recorded_by_admin,
                "reviewed_by": s.reviewed_by.get_username() if s.reviewed_by else None,
                "match": receipt_match(s, r),
                "case_mismatch_with": case_hint,
            }
        )
    return JsonResponse({"payments": out, "fee_inr": fee})


@api_view(["POST"])
@staff_required("payments")
def payment_action(request, sub_id: int, action: str):
    data = read_json(request)
    if action == "verify":
        note = clean_text(data.get("note"), "Note", max_len=300, required=False)
        only = data.get("only_nights")
        if only is not None and (not isinstance(only, list) or any(not isinstance(n, str) for n in only)):
            raise ApiError("Choose which nights to approve.")
        sub = verify_submission(sub_id, request.user, note, only)
    elif action == "reject":
        reason = clean_text(data.get("reason"), "Reason", max_len=300, min_len=3)
        sub = reject_submission(sub_id, request.user, reason)
    elif action == "reopen":
        require_perm(request, None)  # only admins can reverse a decision
        sub = reopen_submission(sub_id)
    else:
        raise ApiError("Unknown action.", 404)
    audit(request, f"payment_{action}", sub.member.email, transaction_id=sub.transaction_id, amount=sub.amount_inr, nights=sub.stay_dates)
    return JsonResponse({"ok": True, "status": sub.status})


@api_view(["POST"])
@staff_required("payments")
def verify_exact_matches(request):
    """Verify every pending claim whose ID is on the college list with the right amount, a success status and the member's own email."""
    if read_json(request).get("confirm") is not True:
        raise ApiError("Confirmation missing.")
    pending = list(PaymentSubmission.objects.select_related("member").filter(status=PaymentSubmission.Status.PENDING))
    receipts = {r.payment_id: r for r in CollegeReceipt.objects.filter(payment_id__in=[s.transaction_id for s in pending])}
    matches = [s for s in pending if receipt_match(s, receipts.get(s.transaction_id)).get("exact")]
    done, skipped = 0, 0
    # In batches of 20 so one request never runs into the hosting timeout; the dashboard repeats until done.
    for s in matches[:20]:
        try:
            verify_submission(s.id, request.user, "Bulk: exact match with college list")
            done += 1
        except ApiError:
            skipped += 1
    audit(request, "payments_bulk_verified", f"{done} payments", skipped=skipped)
    return JsonResponse({"verified": done, "skipped": skipped, "remaining": max(0, len(matches) - 20)})


# ── College receipts ───────────────────────────────────────────────────
@api_view(["GET", "POST"])
@staff_required("receipts")
def receipts(request):
    if request.method == "POST":
        data = read_json(request)
        from .importers import parse_amount

        pid = clean_txn(data.get("payment_id"), "Payment ID")
        try:
            r = CollegeReceipt.objects.create(
                payment_id=pid,
                amount_inr=parse_amount(str(data.get("amount") or "")),
                status=clean_text(data.get("status"), "Status", max_len=30, required=False),
                payer_name=clean_text(data.get("payer_name"), "Name", max_len=120, required=False),
                email=clean_text(data.get("email"), "Email", max_len=254, required=False).lower(),
                phone=clean_text(data.get("phone"), "Phone", max_len=20, required=False),
                paid_at=clean_text(data.get("paid_at"), "Date", max_len=40, required=False),
                source="manual",
                imported_by=request.user,
            )
        except IntegrityError:
            raise ApiError("That payment ID is already on the list.", 409)
        audit(request, "receipt_added", pid)
        return JsonResponse({"ok": True, "id": r.id}, status=201)
    claims = {
        s.transaction_id: s
        for s in PaymentSubmission.objects.select_related("member", "member__team").exclude(status=PaymentSubmission.Status.REJECTED)
    }
    out = []
    for r in CollegeReceipt.objects.all().order_by("-imported_at", "payment_id"):
        c = claims.get(r.payment_id)
        out.append(
            {
                "id": r.id,
                "payment_id": r.payment_id,
                "amount": str(r.amount_inr) if r.amount_inr is not None else None,
                "status": r.status,
                "status_ok": r.is_success,
                "payer_name": r.payer_name,
                "email": r.email,
                "phone": r.phone,
                "paid_at": r.paid_at,
                "source": r.source,
                "imported_at": iso(r.imported_at),
                "claimed_by": (
                    {"member": c.member.name, "email": c.member.email, "team": c.member.team.code, "status": c.status} if c else None
                ),
            }
        )
    return JsonResponse({"receipts": out})


@api_view(["DELETE"])
@staff_required("receipts")
def receipt_detail(request, receipt_id: int):
    r = CollegeReceipt.objects.filter(pk=receipt_id).first()
    if r is None:
        raise ApiError("Not found.", 404)
    pid = r.payment_id
    r.delete()
    audit(request, "receipt_deleted", pid)
    return JsonResponse({"ok": True})


@api_view(["POST"])
@staff_required("receipts")
def import_receipts(request):
    upload = request.FILES.get("file")
    rows, errors = receipt_rows(read_table(upload))
    created = updated = 0
    with transaction.atomic():
        for row in rows:
            _, was_created = CollegeReceipt.objects.update_or_create(
                payment_id=row["payment_id"],
                defaults={**row, "source": (upload.name or "")[:120], "imported_by": request.user},
            )
            created += was_created
            updated += not was_created
    audit(request, "receipts_imported", upload.name[:200] if upload else "", created=created, updated=updated, skipped=len(errors))
    return JsonResponse({"created": created, "updated": updated, "errors": errors[:200]})


# ── Gate check-in (volunteers too) ─────────────────────────────────────
def _lock_pass(code: str) -> EntryPass | None:
    # Lock only the pass row. checked_in_by can be empty, and PostgreSQL refuses to lock
    # the empty side of that join (SQLite doesn't care, so tests alone won't catch it).
    return EntryPass.objects.select_for_update(of=("self",)).select_related("member", "member__team", "checked_in_by").filter(code=code).first()


@api_view(["POST"])
@staff_required("checkin")
def checkin(request):
    data = read_json(request)
    if staff_role(request.user) != "admin" and not SiteConfig.load().checkin_open:  # coordinators wait for the switch
        raise ApiError("Check-in hasn't been opened by the organisers yet.", 403)
    if hit_limit(f"checkin:{request.user.pk}", 600, 3600):
        raise ApiError("Too many scans. Slow down.", 429)
    code = clean_text(data.get("code"), "Pass code", max_len=200).upper()
    # Accept the raw code or a URL/QR payload that ends with it.
    code = code.rsplit("/", 1)[-1].rsplit("=", 1)[-1].strip()
    commit = data.get("commit") is True
    with transaction.atomic():
        p = _lock_pass(code)
        if p is None:
            return JsonResponse({"result": "invalid", "message": "No pass with this code. Do not allow entry; send to help desk."})
        m = p.member
        info = {
            "code": p.code,
            "name": m.name,
            "college": m.college,
            "email": m.email,
            "team_code": m.team.code,
            "team_name": m.team.name,
            "team_status": m.team.status,
            "payment_status": m.payment_status,
        }
        if m.payment_status != Member.PayStatus.VERIFIED or m.team.status == Team.Status.WITHDRAWN:
            return JsonResponse({"result": "blocked", "message": "Payment not verified or team withdrawn. Send to help desk.", **info})
        if p.checked_in_at:
            return JsonResponse(
                {
                    "result": "already",
                    "message": f"Already checked in at {timezone.localtime(p.checked_in_at).strftime('%d %b %I:%M %p')} by {p.checked_in_by.get_username() if p.checked_in_by else 'someone'}.",
                    **info,
                }
            )
        if commit:
            p.checked_in_at = timezone.now()
            p.checked_in_by = request.user
            p.save(update_fields=["checked_in_at", "checked_in_by"])
            audit(request, "checked_in", m.email, code=p.code)
            return JsonResponse({"result": "checked_in", "message": "Checked in. Welcome!", **info})
        return JsonResponse({"result": "valid", "message": "Valid pass. Check the college ID, then confirm.", **info})


# ── Settings ───────────────────────────────────────────────────────────
def _config_admin(cfg: SiteConfig) -> dict:
    return {
        **config_public(cfg),
        # The admin sees the real switch; the public only sees results once the reveal time has also passed.
        "results_published": cfg.results_published,
        "results_live": cfg.results_live(),
        "payments_open_switch": cfg.payments_open,
        "team_edits_open_switch": cfg.team_edits_open,
        "checkin_open": cfg.checkin_open,
        "payment_link": cfg.payment_link,
        "updated_at": iso(cfg.updated_at),
    }


def _parse_when(raw, label: str):
    if not raw:
        return None
    try:
        dt = datetime.fromisoformat(str(raw))
    except ValueError:
        raise ApiError(f"{label} is not a valid date/time.")
    return timezone.make_aware(dt) if timezone.is_naive(dt) else dt


@api_view(["GET", "PATCH"])
@staff_required(None)
def config(request):
    cfg = SiteConfig.load()
    if request.method == "PATCH":
        data = read_json(request)
        for flag in ("results_published", "checkin_open"):
            if flag in data:
                setattr(cfg, flag, data[flag] is True)
        if "payments_open" in data:
            cfg.payments_open = data["payments_open"] is True
        if "team_edits_open" in data:
            cfg.team_edits_open = data["team_edits_open"] is True
        if "fee_inr" in data:
            try:
                fee = int(data["fee_inr"])
            except (TypeError, ValueError):
                raise ApiError("Fee must be a number.")
            if not 1 <= fee <= 10000:
                raise ApiError("Fee looks wrong.")
            if fee != cfg.fee_inr and PaymentSubmission.objects.exists():
                raise ApiError("Payments have already been submitted; the fee can't change now.", 409)
            cfg.fee_inr = fee
        if "payment_link" in data:
            link = clean_text(data.get("payment_link"), "Payment link", max_len=500)
            if not link.startswith("https://"):
                raise ApiError("The payment link must start with https://")
            cfg.payment_link = link
        if "payment_deadline" in data:
            cfg.payment_deadline = _parse_when(data["payment_deadline"], "Deadline")
        if "results_at" in data:  # "now" uses the server's clock, not the admin's phone
            cfg.results_at = timezone.now() if data["results_at"] == "now" else _parse_when(data["results_at"], "Results time")
        if "announcement" in data:
            cfg.announcement = clean_text(data.get("announcement"), "Announcement", max_len=2000, required=False)
        cfg.save()
        audit(request, "config_updated", "", **{k: (v if not isinstance(v, str) else v[:120]) for k, v in data.items()})
    return JsonResponse({"config": _config_admin(cfg)})


# ── Export & audit ─────────────────────────────────────────────────────
def _csv_safe(value) -> str:
    text = "" if value is None else str(value)
    return "'" + text if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


@api_view(["GET"])
@staff_required("export")
def export_members(request):
    response = HttpResponse(content_type="text/csv; charset=utf-8")
    response["Content-Disposition"] = f'attachment; filename="hacksprint-final-round-{timezone.localdate().isoformat()}.csv"'
    response.write("﻿")
    w = csv.writer(response)
    w.writerow(["Team code", "Team name", "Team status", "Member", "Role", "Email", "Phone", "College", "Payment status", "Transaction ID", "Submitted at", "Reviewed at", "Checked in at", "Entry pass"])
    for team in _teams_qs().order_by("code"):
        for m in _team_dict(team)["members"]:
            s = m["submission"] or {}
            w.writerow([_csv_safe(v) for v in [
                team.code, team.name, team.status, m["name"], "Lead" if m["is_leader"] else "Member", m["email"], m["phone"], m["college"],
                m["payment_status"], s.get("transaction_id", ""), s.get("created_at", ""), s.get("reviewed_at", ""), m["checked_in_at"] or "", m["pass_code"] or "",
            ]])
    audit(request, "members_exported", "")
    return response


@api_view(["GET"])
@staff_required("audit")
def audit_log(request):
    q = (request.GET.get("q") or "").strip()[:100]
    qs = AuditLog.objects.all()
    if q:
        qs = qs.filter(Q(actor__icontains=q) | Q(action__icontains=q) | Q(target__icontains=q))
    rows = [
        {"id": a.id, "at": iso(a.created_at), "actor": a.actor, "action": a.action, "target": a.target, "detail": a.detail, "ip": a.ip}
        for a in qs[:400]
    ]
    return JsonResponse({"entries": rows})


# ── Excel template & participant needs ─────────────────────────────────
@api_view(["GET"])
@staff_required("teams_edit")
def team_template(request):
    results = request.GET.get("results") == "1"
    pending = None
    if not results:
        candidates = Team.objects.filter(announcement_order__isnull=False, status=Team.Status.SHORTLISTED, members__isnull=True).order_by("announcement_order")
        if SiteConfig.load().uses_shortlist_sheet or candidates.exists():
            pending = candidates
    response = HttpResponse(build_team_template(results=results, pending=pending), content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    filename = "shortlist" if results else "members"
    response["Content-Disposition"] = f'attachment; filename="hacksprint-{filename}.xlsx"'
    return response


@api_view(["GET"])
@staff_required("medical")
def medical_notes(request):
    rows = (
        Member.objects.select_related("team")
        .exclude(medical_note="")
        .filter(team__status=Team.Status.SHORTLISTED)
        .order_by("team__code", "name")
    )
    return JsonResponse(
        {
            "notes": [
                {
                    "member_id": m.id,
                    "name": m.name,
                    "phone": m.phone,
                    "email": m.email,
                    "team_code": m.team.code,
                    "team_name": m.team.name,
                    "note": m.medical_note,
                    "updated_at": iso(m.medical_updated_at),
                }
                for m in rows
            ]
        }
    )


# ── Coordinators (admins only) ─────────────────────────────────────────
User = get_user_model()


def _staff_row(u) -> dict:
    profile = getattr(u, "hs_profile", None)
    return {
        "id": u.id,
        "username": u.get_username(),
        "display_name": (profile.display_name if profile else "") or "",
        "role": "admin" if u.is_superuser else "coordinator",
        "permissions": sorted(STAFF_PERMISSIONS) if u.is_superuser else sorted(staff_perms(u)),
        "active": u.is_active,
        "last_login": iso(u.last_login),
        "created_by": profile.created_by.get_username() if profile and profile.created_by else None,
    }


def _clean_perms(raw) -> list[str]:
    if not isinstance(raw, list) or not raw:
        raise ApiError("Give the coordinator at least one permission.")
    bad = [p for p in raw if p not in STAFF_PERMISSIONS]
    if bad:
        raise ApiError("Unknown permission: " + ", ".join(map(str, bad))[:100])
    return sorted(set(raw))


def _check_password(password, user=None) -> str:
    if not isinstance(password, str) or len(password) > 128:
        raise ApiError("Password is required.")
    try:
        validate_password(password, user)
    except ValidationError as e:
        raise ApiError(" ".join(e.messages))
    return password


@api_view(["GET", "POST"])
@staff_required(None)
def staff(request):
    if request.method == "GET":
        users = User.objects.filter(is_staff=True).select_related("hs_profile", "hs_profile__created_by").order_by("-is_superuser", "username")
        return JsonResponse({"staff": [_staff_row(u) for u in users], "permissions": STAFF_PERMISSIONS})
    data = read_json(request)
    username = clean_text(data.get("username"), "Username", max_len=40, min_len=3).lower()
    if not all(ch.isalnum() or ch in "._-" for ch in username):
        raise ApiError("Username may contain only letters, numbers, dot, dash and underscore.")
    display = clean_text(data.get("display_name"), "Name", max_len=80, required=False)
    perms = _clean_perms(data.get("permissions"))
    if User.objects.filter(username__iexact=username).exists():
        raise ApiError("That username is taken.", 409)
    temp = User(username=username)
    password = _check_password(data.get("password"), temp)
    with transaction.atomic():
        u = User.objects.create_user(username=username, password=password, is_staff=True, is_superuser=False)
        StaffProfile.objects.create(user=u, display_name=display, permissions=perms, created_by=request.user)
    audit(request, "coordinator_created", username, permissions=perms)
    return JsonResponse({"staff": _staff_row(User.objects.select_related("hs_profile").get(pk=u.pk))}, status=201)


@api_view(["PATCH", "DELETE"])
@staff_required(None)
def staff_detail(request, user_id: int):
    u = User.objects.filter(pk=user_id, is_staff=True).select_related("hs_profile").first()
    if u is None:
        raise ApiError("Account not found.", 404)
    if u.is_superuser:
        raise ApiError("Admin accounts are managed on the server (python manage.py create_staff).", 403)
    if request.method == "DELETE":
        name = u.get_username()
        u.delete()
        audit(request, "coordinator_deleted", name)
        return JsonResponse({"ok": True})
    data = read_json(request)
    profile, _ = StaffProfile.objects.get_or_create(user=u, defaults={"created_by": request.user})
    changes = {}
    if "permissions" in data:
        profile.permissions = _clean_perms(data["permissions"])
        changes["permissions"] = profile.permissions
    if "display_name" in data:
        profile.display_name = clean_text(data.get("display_name"), "Name", max_len=80, required=False)
    if "active" in data:
        u.is_active = data["active"] is True
        changes["active"] = u.is_active
    if data.get("password"):
        u.set_password(_check_password(data["password"], u))
        changes["password"] = "reset"
    with transaction.atomic():
        profile.save()
        u.save()
        if "active" in changes and not u.is_active or "password" in changes or "permissions" in changes:
            _end_sessions(u)
    audit(request, "coordinator_updated", u.get_username(), **changes)
    return JsonResponse({"staff": _staff_row(User.objects.select_related("hs_profile").get(pk=u.pk))})


def _end_sessions(user):
    """Log a coordinator out everywhere after their access changes."""
    from django.contrib.sessions.models import Session

    for session in Session.objects.filter(expire_date__gt=timezone.now()).iterator():
        if session.get_decoded().get("_auth_user_id") == str(user.pk):
            session.delete()
