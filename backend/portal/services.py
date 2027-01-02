"""Business rules in one place, so participant and organiser views can't drift apart."""

import hmac
import re

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone

from .mailer import queue_mail, queue_many
from .models import CollegeReceipt, EntryPass, Member, MemberChange, OutboxEmail, PaymentSubmission, SiteConfig, Team, new_pass_code
from .security import ApiError

# ── Serialisers ────────────────────────────────────────────────────────
def iso(dt):
    return dt.isoformat() if dt else None


def member_public(m: Member, *, include_contact=True) -> dict:
    data = {
        "id": m.id,
        "name": m.name,
        "is_leader": m.is_leader,
        "payment_status": m.payment_status,
        "can_be_changed": m.can_be_changed,
        "account_ready": m.account_ready,
    }
    if include_contact:
        data.update({"email": m.email, "phone": m.phone, "college": m.college})
    return data


# ── Accommodation: nights and price ────────────────────────────────────
# The only nights with accommodation: before the event, and after it ends (leave on the morning of 7 Feb).
# On the night of 5 Feb everyone is in the event hall. Keep in step with lib/stay.ts.
STAY_BEFORE, STAY_AFTER = "2027-02-04", "2027-02-06"
STAY_NIGHT_INR = 350  # per person per night, as on the college's Razorpay page
STAY_LABELS = {STAY_BEFORE: "4 February", STAY_AFTER: "6 February"}


def nights_text(nights) -> str:
    return " and ".join(STAY_LABELS.get(n, n) for n in nights)


def clean_stay(data: dict, *, need_arrival: bool = True) -> tuple[list[str], str, str]:
    """The nights, room (men's / women's) and arrival time on 4 February. No nights = no accommodation."""
    nights = data.get("stay_dates") or []
    if not isinstance(nights, list) or any(n not in (STAY_BEFORE, STAY_AFTER) for n in nights):
        raise ApiError("Accommodation is available only on the nights of 4 and 6 February.")
    if not nights:
        return [], "", ""
    room = data.get("stay_room")
    if room not in ("men", "women"):
        raise ApiError("Choose men's or women's accommodation.")
    arrival = str(data.get("stay_arrival") or "") if STAY_BEFORE in nights else ""
    if (arrival or (need_arrival and STAY_BEFORE in nights)) and not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", arrival):
        raise ApiError("Enter the time you will reach the college on 4 February.")
    return sorted(set(nights)), room, arrival


def submission_dict(s: PaymentSubmission | None) -> dict | None:
    if s is None:
        return None
    return {
        "id": s.id,
        "transaction_id": s.transaction_id,
        "amount_inr": s.amount_inr,
        "purpose": s.purpose,
        "stay_dates": s.nights,
        "stay_room": s.stay_room,
        "stay_arrival": s.stay_arrival,
        "payer": s.payer_details or {},
        "paid_on": s.paid_on.isoformat() if s.paid_on else None,
        "status": s.status,
        "reject_reason": s.reject_reason,
        "created_at": iso(s.created_at),
        "reviewed_at": iso(s.reviewed_at),
    }


def config_public(cfg: SiteConfig) -> dict:
    return {
        "results_published": cfg.results_live(),
        "results_reveal_at": iso(cfg.reveal_at()),
        "payments_open": cfg.payments_open and not cfg.deadline_passed(),
        "team_edits_open": cfg.team_edits_open and not cfg.deadline_passed(),
        "fee_inr": cfg.fee_inr,
        "payment_deadline": iso(cfg.payment_deadline),
        "deadline_passed": cfg.deadline_passed(),
        "announcement": cfg.announcement,
    }


def latest_submission(member: Member) -> PaymentSubmission | None:
    """The member's latest entry-fee claim (accommodation-only payments are listed separately)."""
    return member.submissions.filter(purpose=PaymentSubmission.Purpose.ENTRY).order_by("-created_at").first()


# ── Results: every team at once ────────────────────────────────────────
def results_payload(cfg: SiteConfig, *, preview: bool = False) -> dict:
    """The full list once results are live (or for the admin preview). Before that: only the time, never a name."""
    live = preview or cfg.results_live()
    teams = []
    if live:
        if cfg.uses_shortlist_sheet:
            teams = list(Team.objects.filter(status=Team.Status.SHORTLISTED, announcement_order__isnull=False).order_by("announcement_order"))
        else:
            teams = list(Team.objects.exclude(status=Team.Status.WITHDRAWN).order_by("pk"))

    def rows(status):
        return [{"code": t.code, "name": t.name, "college": t.college} for t in teams if t.status == status]

    return {
        "published": live,
        "shortlisted": rows(Team.Status.SHORTLISTED),
        "waitlist": rows(Team.Status.WAITLIST),
        "config": config_public(cfg),
        # Countdowns run on this clock, so a phone with the wrong time still opens at the right moment.
        "server_time": iso(timezone.now()),
    }


# ── Shared passwords (set in the environment) ──────────────────────────
def _same_password(given: str, expected: str) -> bool:
    return bool(expected) and hmac.compare_digest(given.encode(), expected.encode())


def check_participant_password(password: str) -> bool:
    return _same_password(password, settings.HS_PARTICIPANT_PASSWORD)


def check_admin_password(password: str) -> bool:
    return _same_password(password, settings.HS_ADMIN_PASSWORD)


# ── Payments ───────────────────────────────────────────────────────────
def _check_nights_free(member: Member, nights: list[str], exclude_pk: int | None = None) -> None:
    """Call with the member row locked."""
    live = member.submissions.exclude(status=PaymentSubmission.Status.REJECTED).exclude(pk=exclude_pk)
    taken = sorted({n for s in live for n in s.nights} & set(nights))
    if taken:
        raise ApiError(f"There is already a payment for the night of {nights_text(taken)}.", 409)


def create_claim(member: Member, txn: str, purpose: str, nights: list[str], room: str, **extra) -> PaymentSubmission:
    """Save a pending claim with the exact amount it should be for. Call inside a transaction, with the member row locked."""
    Purpose = PaymentSubmission.Purpose
    if purpose not in Purpose.values:
        raise ApiError("Unknown payment type.")
    paid_or_pending = member.payment_status in (Member.PayStatus.PENDING, Member.PayStatus.VERIFIED)
    if purpose == Purpose.ENTRY and paid_or_pending:
        raise ApiError("An entry-fee payment has already been submitted.", 409)
    if purpose == Purpose.STAY and not paid_or_pending:
        raise ApiError("Pay the entry fee first. You can add accommodation in the same payment.", 409)
    if purpose == Purpose.STAY and not nights:
        raise ApiError("Choose the night of 4 February, 6 February, or both.")
    _check_nights_free(member, nights)
    fee = SiteConfig.load().fee_inr if purpose == Purpose.ENTRY else 0
    sub = PaymentSubmission.objects.create(
        member=member,
        transaction_id=txn,
        purpose=purpose,
        stay_dates=",".join(nights),
        stay_room=room,
        amount_inr=fee + STAY_NIGHT_INR * len(nights),
        **extra,
    )
    if purpose == Purpose.ENTRY:
        member.payment_status = Member.PayStatus.PENDING
        member.save(update_fields=["payment_status", "updated_at"])
    return sub


def submit_payment(member: Member, txn: str, paid_on, payer: dict, purpose: str = "entry", nights=(), room: str = "", arrival: str = "") -> PaymentSubmission:
    cfg = SiteConfig.load()
    if member.team.status != Team.Status.SHORTLISTED:
        raise ApiError("Payments are open only for shortlisted teams.", 403)
    if not (cfg.payments_open and not cfg.deadline_passed()):
        raise ApiError("Payment submissions are closed.", 403)
    try:
        with transaction.atomic():
            locked = Member.objects.select_for_update().get(pk=member.pk)
            sub = create_claim(locked, txn, purpose, list(nights), room, stay_arrival=arrival, paid_on=paid_on, payer_details=payer)
    except IntegrityError:
        raise ApiError("This transaction ID has already been submitted. Each member must pay separately with their own transaction.", 409)
    return sub


@transaction.atomic  # the email is saved with the decision, or neither is
def verify_submission(sub_id: int, staff_user, note: str = "", only_nights: list[str] | None = None) -> PaymentSubmission:
    """`only_nights`: approve just these of the chosen nights, when someone paid for fewer than they chose."""
    dropped = []
    with transaction.atomic():
        sub = PaymentSubmission.objects.select_for_update().select_related("member", "member__team").filter(pk=sub_id).first()
        if sub is None:
            raise ApiError("Payment not found.", 404)
        if sub.status != PaymentSubmission.Status.PENDING:
            raise ApiError(f"This payment is already {sub.status}.", 409)
        if only_nights is not None:
            if not set(only_nights) < set(sub.nights):
                raise ApiError("Approve only some of the nights this person chose.")
            if not only_nights and sub.purpose == PaymentSubmission.Purpose.STAY:
                raise ApiError("Nothing left to approve. Reject this payment instead.")
            dropped = [n for n in sub.nights if n not in only_nights]
            sub.amount_inr -= STAY_NIGHT_INR * len(dropped)
            sub.stay_dates = ",".join(n for n in sub.nights if n in only_nights)
            if not only_nights:
                sub.stay_room = ""
            if STAY_BEFORE not in only_nights:
                sub.stay_arrival = ""
            note = note or f"Not paid, so not approved: night of {nights_text(dropped)}"
        sub.status = PaymentSubmission.Status.VERIFIED
        sub.reviewed_by = staff_user
        sub.reviewed_at = timezone.now()
        sub.admin_note = note
        sub.save()
        member = Member.objects.select_for_update().get(pk=sub.member_id)
        if sub.purpose == PaymentSubmission.Purpose.ENTRY:
            member.payment_status = Member.PayStatus.VERIFIED
            member.save(update_fields=["payment_status", "updated_at"])
            EntryPass.objects.get_or_create(member=member)
    stay = (
        f"Accommodation paid: night of {nights_text(sub.nights)}, {sub.get_stay_room_display()} accommodation.\n"
        "During the event (8 AM on 5 February to 8 PM on 6 February) everyone stays in the event hall. "
        "After the night of 6 February, please leave on the morning of 7 February.\n\n"
        if sub.nights
        else ""
    )
    if dropped:
        stay += (
            f"Your payment of Rs. {sub.amount_inr} doesn't cover every night you chose, so the night of {nights_text(dropped)} is "
            "NOT approved. If you still need it, pay for it and submit that payment ID under Accommodation in the portal.\n\n"
        )
    if sub.purpose == PaymentSubmission.Purpose.STAY:
        queue_mail(
            member.email,
            "Accommodation payment verified: HackSprint 3.0",
            f"Hi {member.name},\n\nYour accommodation payment (transaction {sub.transaction_id}) has been verified.\n\n"
            f"{stay}— Team HackSprint 3.0",
        )
        return sub
    queue_mail(
        member.email,
        "Payment verified: your HackSprint 3.0 entry pass is ready",
        f"Hi {member.name},\n\nYour payment (transaction {sub.transaction_id}) for team "
        f"{member.team.name} ({member.team.code}) has been verified.\n\n"
        f"{stay}"
        f"Your personal entry pass is ready. Log in and download it:\n{settings.SITE_URL}/portal\n\n"
        f"Bring it on your phone or printed, with your college ID card, to the final round.\n\n— Team HackSprint 3.0",
    )
    return sub


@transaction.atomic
def reject_submission(sub_id: int, staff_user, reason: str) -> PaymentSubmission:
    with transaction.atomic():
        sub = PaymentSubmission.objects.select_for_update().select_related("member", "member__team").filter(pk=sub_id).first()
        if sub is None:
            raise ApiError("Payment not found.", 404)
        if sub.status != PaymentSubmission.Status.PENDING:
            raise ApiError(f"This payment is already {sub.status}. Undo it first.", 409)
        sub.status = PaymentSubmission.Status.REJECTED
        sub.reject_reason = reason
        sub.reviewed_by = staff_user
        sub.reviewed_at = timezone.now()
        sub.save()
        member = Member.objects.select_for_update().get(pk=sub.member_id)
        if sub.purpose == PaymentSubmission.Purpose.ENTRY:
            member.payment_status = Member.PayStatus.REJECTED
            member.save(update_fields=["payment_status", "updated_at"])
    queue_mail(
        member.email,
        "HackSprint 3.0: we couldn't verify your payment",
        f"Hi {member.name},\n\nWe couldn't verify the transaction ID {sub.transaction_id} you submitted.\n"
        f"Reason: {reason}\n\nPlease log in, check the ID on your payment receipt and submit it again:\n"
        f"{settings.SITE_URL}/portal\n\nIf you think this is a mistake, reply with a screenshot of your receipt.\n\n— Team HackSprint 3.0",
    )
    return sub


def reopen_submission(sub_id: int) -> PaymentSubmission:
    """Undo a verify/reject decision → back to pending. Refused once the pass was used at the gate."""
    with transaction.atomic():
        sub = PaymentSubmission.objects.select_for_update().filter(pk=sub_id).first()
        if sub is None:
            raise ApiError("Payment not found.", 404)
        if sub.status == PaymentSubmission.Status.PENDING:
            raise ApiError("This payment is already pending.", 409)
        member = Member.objects.select_for_update().get(pk=sub.member_id)
        entry = sub.purpose == PaymentSubmission.Purpose.ENTRY
        _check_nights_free(member, sub.nights, exclude_pk=sub.pk)
        latest = latest_submission(member) if entry else sub
        if latest.pk != sub.pk:
            raise ApiError("The member has submitted a newer transaction ID; review that one instead.", 409)
        pass_ = EntryPass.objects.filter(member=member).first() if entry else None
        if pass_ and pass_.checked_in_at:
            raise ApiError("This member has already checked in with their pass; can't undo.", 409)
        if pass_:
            pass_.delete()
        sub.status = PaymentSubmission.Status.PENDING
        sub.reject_reason = ""
        sub.reviewed_by = None
        sub.reviewed_at = None
        try:
            sub.save()
        except IntegrityError:
            raise ApiError("That transaction ID is now used by another claim.", 409)
        if entry:
            member.payment_status = Member.PayStatus.PENDING
            member.save(update_fields=["payment_status", "updated_at"])
    return sub


def receipt_match(sub: PaymentSubmission, receipt: CollegeReceipt | None) -> dict:
    """How well a submitted transaction ID lines up with the college's list."""
    if receipt is None:
        return {"found": False}
    amount_ok = receipt.amount_inr is not None and receipt.amount_inr == sub.amount_inr
    # Knowing a transaction ID doesn't prove you paid it: it's on every screenshot of the receipt. Only the registered
    # email counts as proof, because its owner confirmed it with a code. The phone (a team lead can type any number for a
    # member they add) and the details typed with the claim are only hints for the organiser who checks it by hand.
    payer = sub.payer_details or {}
    email, phone = receipt.email.strip().lower(), re.sub(r"\D", "", receipt.phone)[-10:]
    email_ok = bool(email) and email == sub.member.email
    phone_ok = len(phone) == 10 and phone == sub.member.phone[-10:]
    typed_ok = (bool(email) and email == payer.get("email")) or (
        len(phone) == 10 and phone in {(payer.get(k) or "")[-10:] for k in ("phone", "phone2")}
    )
    # Paid for fewer nights than chosen? Then this is how many nights the money covers.
    nights_paid = None
    if receipt.amount_inr is not None and not amount_ok and receipt.is_success:
        extra = receipt.amount_inr - (sub.amount_inr - STAY_NIGHT_INR * len(sub.nights))
        least = 0 if sub.purpose == PaymentSubmission.Purpose.ENTRY else STAY_NIGHT_INR
        if extra >= least and extra % STAY_NIGHT_INR == 0 and extra // STAY_NIGHT_INR < len(sub.nights):
            nights_paid = int(extra // STAY_NIGHT_INR)
    return {
        "found": True,
        "receipt_id": receipt.id,
        "amount": str(receipt.amount_inr) if receipt.amount_inr is not None else None,
        "amount_ok": amount_ok,
        "nights_paid": nights_paid,
        "status": receipt.status,
        "status_ok": receipt.is_success,
        "payer_name": receipt.payer_name,
        "email": receipt.email,
        "phone": receipt.phone,
        "paid_at": receipt.paid_at,
        "email_match": email_ok,
        "phone_match": phone_ok,
        "typed_match": typed_ok,
        "exact": amount_ok and receipt.is_success and email_ok,
    }


# ── Invitations ────────────────────────────────────────────────────────
def _login_steps(m: Member) -> str:
    return (
        f"1. Go to {settings.SITE_URL}/portal and choose \"First time here?\"\n"
        f"2. Enter this email address ({m.email}). We email you a 6-digit code: type it in and choose your own password.\n"
        "   Next time, log in with this email and that password. Every member has their own login: don't share it.\n"
    )


def send_invites(members) -> int:
    """Queue the shortlist email for these members. → how many"""
    cfg = SiteConfig.load()
    deadline = timezone.localtime(cfg.payment_deadline).strftime("%d %b %Y, %I:%M %p") if cfg.payment_deadline else "the deadline announced"
    emails = []
    for m in members:
        body = (
            f"Hi {m.name},\n\nCongratulations! Your team {m.team.name} ({m.team.code}) has been shortlisted "
            f"for the HackSprint 3.0 final round.\n\n"
            f"Every team member pays the entry fee of Rs. {cfg.fee_inr} individually and gets a personal entry pass. "
            f"The fee includes food 6 times and refreshments (tea and coffee) for the whole 36 hours.\n\n"
            f"Accommodation is optional: Rs. {STAY_NIGHT_INR} per person per night, only on the nights of 4 and 6 February. "
            f"If you don't need it, pay only the entry fee.\n\n"
            f"The event runs from 8 AM on 5 February to 8 PM on 6 February. You must stay in the event hall for the whole "
            f"event: you can't go to the accommodation or leave the college during it.\n\n"
            f"{_login_steps(m)}"
            f"3. Open the college's official Razorpay link from the payment page there, fill in your details and pay.\n"
            f"4. Come back and fill in the same details there with your payment ID, and choose your accommodation nights if you paid for any.\n"
            f"5. After we verify it with the college's payment records, your entry pass unlocks.\n\n"
            f"Pay only through the link inside the portal. We are not responsible for payments made through a link "
            f"or number shared anywhere else.\n\n"
            f"Please complete it before {deadline}.\n\n— Team HackSprint 3.0"
        )
        emails.append(OutboxEmail(to=m.email, subject=f"Shortlisted! Pay your HackSprint 3.0 final-round fee ({m.team.code})", body=body, kind=OutboxEmail.Kind.BULK))
    with transaction.atomic():
        Member.objects.filter(id__in=[m.id for m in members]).update(invited_at=timezone.now())
        queue_many(emails)
    return len(emails)


def welcome_member(m: Member, added_by: str) -> None:
    """For someone the team lead added, or who took over a seat: how to log in and pay."""
    queue_mail(
        m.email,
        f"You're in team {m.team.name} for HackSprint 3.0: set up your login",
        f"Hi {m.name},\n\n{added_by} added you to team {m.team.name} ({m.team.code}) for the HackSprint 3.0 final round.\n\n"
        f"{_login_steps(m)}"
        "3. Pay your own entry fee from the payment page there and submit your payment ID. Your entry pass unlocks after we verify it.\n\n"
        "Don't know this team? Ignore this email, or reply to tell us.\n\n— Team HackSprint 3.0",
    )
    Member.objects.filter(pk=m.pk).update(invited_at=timezone.now())


# ── Member changes (a lead asks, an admin decides) ─────────────────────
MEMBER_FIELDS = ("name", "email", "phone", "college")


def apply_member_edit(m: Member, fields: dict) -> bool:
    """Change a member's details. Call with the row locked. → True when the email changed.
    A new email means a new person may have this seat: they verify it and choose a password themselves, and nothing
    private or printed by the previous person keeps working."""
    new_email = "email" in fields and fields["email"] != m.email
    if new_email:
        pass_ = EntryPass.objects.filter(member=m).first()
        if pass_ and pass_.checked_in_at:
            raise ApiError("This member has already checked in at the venue, so their email can't change.", 409)
        if pass_:
            pass_.code = new_pass_code()
            pass_.save(update_fields=["code"])
        m.session_version += 1
        m.password_hash = ""
        m.email_verified_at = m.invited_at = m.last_login_at = None
        m.medical_note, m.medical_updated_at = "", None
    for k, v in fields.items():
        setattr(m, k, v)
    try:
        with transaction.atomic():
            m.save()
    except IntegrityError:
        raise ApiError("That email is already registered to another participant.", 409)
    return new_email


def check_removable(m: Member) -> None:
    if m.is_leader:
        raise ApiError("The team lead can't be removed. The organisers must choose another lead first.", 409)
    if m.submissions.exclude(status=PaymentSubmission.Status.REJECTED).exists():
        raise ApiError(f"{m.name} has already submitted a payment, so they can't be removed. Contact the organisers.", 409)


def change_dict(c: MemberChange) -> dict:
    return {
        "id": c.id,
        "member_id": c.member_id,
        "kind": c.kind,
        "before": c.before,
        "after": c.after,
        "reason": c.reason,
        "status": c.status,
        "review_note": c.review_note,
        "created_at": iso(c.created_at),
        "reviewed_at": iso(c.reviewed_at),
    }


def request_change(lead: Member, member_id: int, kind: str, fields: dict, reason: str) -> MemberChange:
    with transaction.atomic():
        m = Member.objects.select_for_update().filter(pk=member_id, team_id=lead.team_id).first()
        if m is None:
            raise ApiError("Member not found in your team.", 404)
        after = {}
        if kind == MemberChange.Kind.REMOVE:
            check_removable(m)
        else:
            after = {k: fields[k] for k in MEMBER_FIELDS if fields[k] != getattr(m, k)}
            if not after:
                raise ApiError("Nothing was changed.")
            if "email" in after:
                if m.is_leader:
                    raise ApiError("The team lead's email can only be changed by the organisers.", 409)
                if Member.objects.filter(email=after["email"]).exists():
                    raise ApiError("That email is already registered to another participant.", 409)
        before = {k: getattr(m, k) for k in MEMBER_FIELDS}
        try:
            with transaction.atomic():
                change = MemberChange.objects.create(team_id=lead.team_id, member=m, kind=kind, before=before, after=after, reason=reason, requested_by=lead)
        except IntegrityError:
            raise ApiError(f"A change for {m.name} is already waiting for review. Cancel it first to ask for something else.", 409)
        what = "remove" if kind == MemberChange.Kind.REMOVE else "edit"
        for admin in settings.HS_ADMIN_EMAILS:
            queue_mail(
                admin,
                f"Review needed: {lead.team.code} wants to {what} a member",
                f"{lead.name}, lead of {lead.team.name} ({lead.team.code}), asked to {what} {m.name} ({m.email}).\n"
                + "".join(f"  {k}: {before[k] or '-'} -> {v or '-'}\n" for k, v in after.items())
                + f"Reason: {reason}\n\nNothing changes until you decide: {settings.SITE_URL}/admin → Member changes",
            )
    return change


def review_change(change_id: int, approve: bool, staff_user, note: str) -> MemberChange:
    with transaction.atomic():
        c = MemberChange.objects.select_for_update().filter(pk=change_id).first()
        if c is None:
            raise ApiError("Request not found.", 404)
        if c.status != MemberChange.Status.PENDING:
            raise ApiError(f"This request is already {c.status}.", 409)
        team, name = c.team, c.before.get("name", "the member")
        removing = c.kind == MemberChange.Kind.REMOVE
        if approve:
            m = Member.objects.select_for_update().filter(pk=c.member_id, team_id=c.team_id).first()
            if m is None:
                raise ApiError("This member is no longer in the team. Reject the request to close it.", 409)
            if removing:
                check_removable(m)  # they may have paid, or become the lead, since the request
                m.delete()
                c.member = None
                queue_mail(
                    m.email,
                    f"You were removed from team {team.name} (HackSprint 3.0)",
                    f"Hi {m.name},\n\nYour team lead asked us to remove you from {team.name} ({team.code}), and the organisers approved it. "
                    "Your portal login no longer works.\n\nThink this is a mistake? Reply to this email.\n\n— Team HackSprint 3.0",
                )
            else:
                if m.is_leader and "email" in c.after:
                    raise ApiError("This member is the team lead now. Change the lead's email under Teams & members.", 409)
                if apply_member_edit(m, c.after):
                    welcome_member(m, "Your team lead")
        c.status = MemberChange.Status.APPROVED if approve else MemberChange.Status.REJECTED
        c.reviewed_by, c.reviewed_at, c.review_note = staff_user, timezone.now(), note
        c.save()
        lead = team.members.filter(is_leader=True).first()
        if lead:
            what = f"remove {name}" if removing else f"edit {name}'s details"
            queue_mail(
                lead.email,
                f"Your request to {what} was {c.status}",
                f"Hi {lead.name},\n\nThe organisers {c.status} your request to {what} in {team.name} ({team.code}).\n"
                + (f"Note: {note}\n" if note else "")
                + f"\nSee your team: {settings.SITE_URL}/portal\n\n— Team HackSprint 3.0",
            )
    return c
