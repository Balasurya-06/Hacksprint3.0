"""Event features: accommodation requests, meal counter, feedback, certificates, backup and speed check."""

import os
import time
from datetime import datetime

from django.core import serializers
from django.db import IntegrityError, connection, transaction
from django.db.models import Avg, Count
from django.http import HttpResponse, JsonResponse
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from .models import (
    AuditLog,
    Certificate,
    CollegeReceipt,
    EntryPass,
    EventConfig,
    Feedback,
    FirstRoundCertificate,
    MealServed,
    Member,
    PaymentSubmission,
    SiteConfig,
    StayRequest,
    Team,
)
from .security import ApiError, api_view, audit, clean_name, clean_phone, clean_text, client_ip, enforce_limit, member_required, read_json, staff_required
from .services import STAY_AFTER, STAY_BEFORE, iso


def _int(data: dict, key: str, label: str, low: int, high: int) -> int:
    value = data.get(key)
    if isinstance(value, bool) or not str(value).strip().isdigit():
        raise ApiError(f"{label} must be a number.")
    value = int(value)
    if not low <= value <= high:
        raise ApiError(f"{label} must be between {low} and {high}.")
    return value


# ── Accommodation ──────────────────────────────────────────────────────
def _stay_dates(s: StayRequest) -> list[str]:
    """Which nights a request covers, worked out from the saved night count and arrival time."""
    if s.nights >= 2:
        return [STAY_BEFORE, STAY_AFTER]
    return [STAY_AFTER if timezone.localtime(s.arrive_at).date().isoformat() >= STAY_AFTER else STAY_BEFORE]


def _clean_stay_dates(data: dict) -> dict:
    dates = data.get("dates")
    if not isinstance(dates, list) or not dates or any(d not in (STAY_BEFORE, STAY_AFTER) for d in dates):
        raise ApiError("Choose the night of 4 February, 6 February, or both.")
    if STAY_BEFORE not in dates:  # already on campus for the event, so there's no arrival time to ask for
        return {"nights": 1, "arrive_at": timezone.make_aware(datetime(2027, 2, 6, 18, 0))}
    arrive = parse_datetime(clean_text(data.get("arrive_at"), "Arrival time", max_len=40))
    if arrive is None:
        raise ApiError("Arrival time is not valid.")
    if timezone.is_naive(arrive):
        arrive = timezone.make_aware(arrive)
    if not timezone.make_aware(datetime(2027, 2, 4)) <= arrive <= timezone.make_aware(datetime(2027, 2, 5, 9, 0)):
        raise ApiError("For the night of 4 February, arrive between 4 February and 9 AM on 5 February.")
    return {"nights": len(set(dates)), "arrive_at": arrive}


def _stay_dict(s: StayRequest | None) -> dict | None:
    if s is None:
        return None
    return {
        "id": s.id,
        "men": s.men,
        "women": s.women,
        "nights": s.nights,
        "dates": _stay_dates(s),
        "arrive_at": iso(s.arrive_at),
        "phone": s.phone,
        "note": s.note,
        "status": s.status,
        "reply": s.reply,
        "requested_by": s.requested_by.name if s.requested_by else None,
        "created_at": iso(s.created_at),
        "updated_at": iso(s.updated_at),
    }


@api_view(["GET", "POST", "DELETE"])
@member_required
def my_stay(request):
    """One request per team; any member can send, change or cancel it until the organisers have arranged it."""
    member = request.member
    if request.method == "GET":
        return JsonResponse({"stay": _stay_dict(StayRequest.objects.select_related("requested_by").filter(team=member.team_id).first())})
    enforce_limit(f"stay:{member.team_id}", 20, 3600)
    fields = {}
    if request.method == "POST":
        data = read_json(request)
        fields = {
            **_clean_stay_dates(data),
            "men": _int(data, "men", "Men", 0, 10),
            "women": _int(data, "women", "Women", 0, 10),
            "phone": clean_phone(data.get("phone"), "Phone", required=True),
            "note": clean_text(data.get("note"), "Note", max_len=300, required=False),
        }
    with transaction.atomic():
        team = Team.objects.select_for_update().get(pk=member.team_id)  # two teammates can't create two requests
        if fields and not 1 <= fields["men"] + fields["women"] <= max(team.members.count(), 1):
            raise ApiError("The number of people must be between 1 and your team size.")
        stay = StayRequest.objects.filter(team=team).first()
        if stay and stay.status in (StayRequest.Status.ARRANGED, StayRequest.Status.PAID):
            raise ApiError("Your stay is already arranged. Call an official number to change it.", 409)
        if request.method == "DELETE":
            if stay:
                stay.delete()
                stay = None
                audit(request, "stay_cancelled", team.code)
        else:
            stay = stay or StayRequest(team=team)
            for k, v in fields.items():
                setattr(stay, k, v)
            stay.requested_by, stay.status, stay.reply = member, StayRequest.Status.REQUESTED, ""
            stay.save()
            audit(request, "stay_requested", team.code, men=stay.men, women=stay.women, nights=stay.nights)
    return JsonResponse({"stay": _stay_dict(stay)})


def _stay_admin(s: StayRequest) -> dict:
    return {**_stay_dict(s), "team_code": s.team.code, "team_name": s.team.name, "team_status": s.team.status}


@api_view(["GET"])
@staff_required("stay")
def stay_list(request):
    rows = StayRequest.objects.select_related("team", "requested_by").order_by("team__code")
    # Who has actually paid (or says so), night by night: the list the accommodation desk works from.
    claims = (
        PaymentSubmission.objects.select_related("member", "member__team")
        .exclude(stay_dates="")
        .exclude(status=PaymentSubmission.Status.REJECTED)
        .order_by("member__team__code", "member__name", "id")
    )
    people = [
        {
            "id": c.id,
            "name": c.member.name,
            "phone": c.member.phone,
            "team_code": c.member.team.code,
            "team_name": c.member.team.name,
            "dates": c.nights,
            "room": c.stay_room,
            "status": c.status,
        }
        for c in claims
    ]
    return JsonResponse({"requests": [_stay_admin(s) for s in rows], "people": people})


@api_view(["PATCH"])
@staff_required("stay")
def stay_detail(request, stay_id: int):
    data = read_json(request)
    with transaction.atomic():
        stay = StayRequest.objects.select_for_update(of=("self",)).select_related("team", "requested_by").filter(pk=stay_id).first()
        if stay is None:
            raise ApiError("Request not found. The team may have cancelled it.", 404)
        if "status" in data:
            if data["status"] not in StayRequest.Status.values:
                raise ApiError("Unknown status.")
            stay.status = data["status"]
        if "reply" in data:
            stay.reply = clean_text(data.get("reply"), "Message", max_len=300, required=False)
        stay.save()
        audit(request, "stay_updated", stay.team.code, status=stay.status)
    return JsonResponse({"request": _stay_admin(stay)})


# Anyone checked in can have these any number of times, so scans are only checked, never counted.
UNLIMITED = "Tea & coffee"


# ── Meals ──────────────────────────────────────────────────────────────
def _meal_counts(cfg: EventConfig) -> dict:
    served = dict(MealServed.objects.values_list("meal").annotate(n=Count("id")))
    return {
        "meals": [{"name": m, "served": served.get(m, 0), "unlimited": False} for m in cfg.meals]
        + [{"name": UNLIMITED, "served": None, "unlimited": True}],
        "checked_in": EntryPass.objects.filter(checked_in_at__isnull=False).count(),
    }


@api_view(["GET"])
@staff_required("meals")
def meals(request):
    return JsonResponse(_meal_counts(EventConfig.load()))


@api_view(["POST"])
@staff_required("meals")
def meal_scan(request):
    """One scan = one plate. Recorded at once, because the food queue has no time for a second tap."""
    data = read_json(request)
    enforce_limit(f"meal:{request.user.pk}", 1500, 3600, "Too many scans. Slow down.")
    meal = clean_text(data.get("meal"), "Meal", max_len=60)
    if meal != UNLIMITED and meal not in EventConfig.load().meals:
        raise ApiError("This meal isn't on the list any more. Reload the page.", 409)
    code = clean_text(data.get("code"), "Pass code", max_len=200).upper().rsplit("/", 1)[-1].rsplit("=", 1)[-1].strip()
    p = EntryPass.objects.select_related("member", "member__team").filter(code=code).first()
    if p is None:
        return JsonResponse({"result": "invalid", "message": "No pass with this code. Send to the help desk."})
    info = {"code": p.code, "name": p.member.name, "team_code": p.member.team.code, "team_name": p.member.team.name}
    if p.checked_in_at is None:
        return JsonResponse({"result": "blocked", "message": "Not checked in at the gate yet. Send to the gate first.", **info})
    if meal == UNLIMITED:
        return JsonResponse({"result": "served", "message": "Tea & coffee: unlimited during the event.", **info})
    served, created = MealServed.objects.get_or_create(entry_pass=p, meal=meal, defaults={"served_by": request.user})
    if not created:
        at = timezone.localtime(served.served_at).strftime("%I:%M %p")
        return JsonResponse({"result": "already", "message": f"Already took {meal} at {at}.", **info})
    count = MealServed.objects.filter(meal=meal).count()
    return JsonResponse({"result": "served", "message": f"{meal}: plate number {count}.", "served": count, **info})


# ── Feedback & certificates ────────────────────────────────────────────
def _checked_in(member: Member) -> bool:
    return EntryPass.objects.filter(member=member, checked_in_at__isnull=False).exists()


def _after(member: Member) -> dict:
    fb = Feedback.objects.filter(member=member).first()
    return {
        "open": EventConfig.load().certificates_open,
        "checked_in": _checked_in(member),
        "feedback": {"rating": fb.rating, "liked": fb.liked, "improve": fb.improve} if fb else None,
    }


@api_view(["GET"])
@member_required
def my_after(request):
    return JsonResponse(_after(request.member))


def _require_certificate_open(member: Member):
    if not EventConfig.load().certificates_open:
        raise ApiError("Certificates open after the event.", 403)
    if not _checked_in(member):
        raise ApiError("Certificates are only for participants who checked in at the venue.", 403)


@api_view(["POST"])
@member_required
def send_feedback(request):
    member = request.member
    enforce_limit(f"feedback:{member.id}", 20, 3600)
    _require_certificate_open(member)
    data = read_json(request)
    fields = {
        "rating": _int(data, "rating", "Rating", 1, 5),
        "liked": clean_text(data.get("liked"), "Answer", max_len=600, required=False),
        "improve": clean_text(data.get("improve"), "Answer", max_len=600, required=False),
    }
    Feedback.objects.update_or_create(member=member, defaults=fields)
    return JsonResponse(_after(member))


def _certificate_dict(cert: Certificate) -> dict:
    m = cert.member
    return {"code": cert.code, "name": m.name, "college": m.college, "team_name": m.team.name, "issued_at": iso(cert.issued_at), "round": "final"}


@api_view(["GET"])
@member_required
def my_certificate(request):
    member = request.member
    _require_certificate_open(member)
    if not Feedback.objects.filter(member=member).exists():
        raise ApiError("Please send your feedback first.", 403)
    try:
        cert, _ = Certificate.objects.get_or_create(member=member)
    except IntegrityError:
        cert = Certificate.objects.get(member=member)
    return JsonResponse(_certificate_dict(cert))


@api_view(["GET"])
def verify_certificate(request, code: str):
    """Public: anyone holding a certificate can check it's genuine. Shows only what is printed on it."""
    enforce_limit(f"cert:{client_ip(request)}", 60, 3600)
    cert = Certificate.objects.select_related("member", "member__team").filter(code=code.strip().upper()[:20]).first()
    if cert:
        return JsonResponse(_certificate_dict(cert))
    first = FirstRoundCertificate.objects.filter(code=code.strip().upper()[:20]).first()
    if first is None:
        raise ApiError("No certificate has this code.", 404)
    return JsonResponse(_first_round_dict(first))


# ── Round 1 certificates: open to anyone, with the name and team they type ──
def _first_round_dict(c: FirstRoundCertificate) -> dict:
    return {"code": c.code, "name": c.name, "college": "", "team_name": c.team_name, "issued_at": iso(c.created_at), "round": "first"}


@api_view(["POST"])
def first_round_certificate(request):
    """Public: name, team name and feedback → a round 1 certificate, while an admin has downloads open."""
    # A whole college can share one IP address, so this limit is loose.
    enforce_limit(f"round1-ip:{client_ip(request)}", 300, 3600)
    data = read_json(request)
    name = clean_name(data.get("name"), "Your name")
    team_name = clean_text(data.get("team_name"), "Team name", min_len=2, max_len=80)
    feedback = {
        "rating": _int(data, "rating", "Rating", 1, 5),
        "liked": clean_text(data.get("liked"), "Answer", max_len=600, required=False),
        "improve": clean_text(data.get("improve"), "Answer", max_len=600, required=False),
    }
    if not EventConfig.load().first_round_open:
        raise ApiError("Certificate downloads aren't open yet. Please check back soon.", 403)
    cert, _ = FirstRoundCertificate.objects.update_or_create(
        person_key=f"{name.casefold()}|{team_name.casefold()}"[:170],
        defaults=feedback,
        create_defaults={"name": name, "team_name": team_name, **feedback},
    )
    return JsonResponse(_first_round_dict(cert))


@api_view(["POST"])
def first_round_downloaded(request, code: str):
    """The download button was pressed. Only the first time counts, so the total is people, not clicks."""
    enforce_limit(f"round1-dl:{client_ip(request)}", 600, 3600)
    FirstRoundCertificate.objects.filter(code=code[:20], downloaded_at__isnull=True).update(downloaded_at=timezone.now())
    return JsonResponse({"ok": True})


@api_view(["GET"])
@staff_required("feedback")
def first_round_list(request):
    everyone = FirstRoundCertificate.objects.order_by("-created_at")
    done = everyone.filter(downloaded_at__isnull=False)
    return JsonResponse(
        {
            "open": EventConfig.load().first_round_open,
            "downloaded": done.count(),
            "teams": len({t.casefold() for t in done.values_list("team_name", flat=True)}),
            "total": everyone.count(),
            "responses": everyone.filter(rating__isnull=False).count(),
            "average": everyone.aggregate(a=Avg("rating"))["a"],
            "latest": [
                {"id": c.id, "name": c.name, "team_name": c.team_name, "code": c.code, "downloaded_at": iso(c.downloaded_at), "rating": c.rating, "liked": c.liked, "improve": c.improve}
                for c in everyone[:500]
            ],
        }
    )


@api_view(["DELETE"])
@staff_required(None)
def first_round_detail(request, cert_id: int):
    """Cancel a fake or rude one: its QR code stops working."""
    cert = FirstRoundCertificate.objects.filter(pk=cert_id).first()
    if cert is None:
        raise ApiError("Not found.", 404)
    audit(request, "first_round_certificate_removed", f"{cert.name} / {cert.team_name}", code=cert.code)
    cert.delete()
    return JsonResponse({"ok": True})


@api_view(["GET"])
@staff_required("feedback")
def feedback_list(request):
    rows = Feedback.objects.select_related("member", "member__team")
    return JsonResponse(
        {
            "average": rows.aggregate(a=Avg("rating"))["a"],
            "certificates": Certificate.objects.count(),
            "open": EventConfig.load().certificates_open,
            "feedback": [
                {"id": f.id, "name": f.member.name, "team_code": f.member.team.code, "rating": f.rating, "liked": f.liked, "improve": f.improve, "created_at": iso(f.created_at)}
                for f in rows
            ],
        }
    )


# ── Admin only: event settings, backup, speed ──────────────────────────
@api_view(["GET", "PATCH"])
@staff_required(None)
def event_config(request):
    cfg = EventConfig.load()
    if request.method == "PATCH":
        data = read_json(request)
        if "certificates_open" in data:
            cfg.certificates_open = data["certificates_open"] is True
        if "first_round_open" in data:
            cfg.first_round_open = data["first_round_open"] is True
        if "meals" in data:
            if not isinstance(data["meals"], list) or len(data["meals"]) > 20:
                raise ApiError("List up to 20 meals, one per line.")
            names = [clean_text(m, "Meal name", max_len=60) for m in data["meals"] if str(m).strip()]
            if UNLIMITED.lower() in (n.lower() for n in names):
                raise ApiError(f"{UNLIMITED} is already on the counter as unlimited. Remove it from this list.")
            if len(set(names)) != len(names):
                raise ApiError("Two meals have the same name.")
            gone = set(MealServed.objects.values_list("meal", flat=True).distinct()) - set(names)
            if gone:
                raise ApiError(f"Already served, so it can't be renamed or removed: {', '.join(sorted(gone))[:150]}", 409)
            cfg.meals = names
        cfg.save()
        audit(request, "event_settings_updated", "", certificates_open=cfg.certificates_open, first_round_open=cfg.first_round_open, meals=len(cfg.meals))
    return JsonResponse({"meals": cfg.meals, "certificates_open": cfg.certificates_open, "first_round_open": cfg.first_round_open})


@api_view(["GET"])
@staff_required(None)
def backup(request):
    """Everything the organisers entered, in Django's own format. `manage.py loaddata` restores it into a
    database that still has the same staff accounts. Contains no passwords, but does contain private notes."""
    models = [SiteConfig, EventConfig, Team, Member, PaymentSubmission, CollegeReceipt, EntryPass, StayRequest, MealServed, Feedback, Certificate, FirstRoundCertificate, AuditLog]
    tables = connection.introspection.table_names()  # a backup must still work while a migration is pending
    models = [m for m in models if m._meta.db_table in tables]
    audit(request, "backup_downloaded", "")
    rows = [obj for model in models for obj in model.objects.order_by("pk").iterator()]
    response = HttpResponse(serializers.serialize("json", rows), content_type="application/json")
    stamp = timezone.localtime().strftime("%Y-%m-%d-%H%M")
    response["Content-Disposition"] = f'attachment; filename="hacksprint-backup-{stamp}.json"'
    return response


@api_view(["GET"])
@staff_required(None)
def speed(request):
    """How long one round trip to the database takes from where this code runs."""
    times = []
    with connection.cursor() as cur:
        for _ in range(3):
            t = time.perf_counter()
            cur.execute("SELECT 1")
            cur.fetchone()
            times.append((time.perf_counter() - t) * 1000)
    return JsonResponse({"database_ms": round(min(times), 1), "region": os.environ.get("VERCEL_REGION", "")})


