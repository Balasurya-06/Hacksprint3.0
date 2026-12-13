"""Business rules in one place, so participant and organiser views can't drift apart."""

import hashlib
import hmac
import logging
import secrets
from datetime import timedelta
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from django.conf import settings
from django.core.mail import EmailMessage, get_connection
from django.db import IntegrityError, transaction
from django.utils import timezone

from .models import CollegeReceipt, EntryPass, LoginCode, Member, PaymentSubmission, SiteConfig, Team
from .security import ApiError

log = logging.getLogger(__name__)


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
    }
    if include_contact:
        data.update({"email": m.email, "phone": m.phone, "college": m.college})
    return data


def submission_dict(s: PaymentSubmission | None) -> dict | None:
    if s is None:
        return None
    return {
        "id": s.id,
        "transaction_id": s.transaction_id,
        "amount_inr": s.amount_inr,
        "paid_on": s.paid_on.isoformat() if s.paid_on else None,
        "status": s.status,
        "reject_reason": s.reject_reason,
        "created_at": iso(s.created_at),
        "reviewed_at": iso(s.reviewed_at),
    }


def config_public(cfg: SiteConfig) -> dict:
    return {
        "results_published": cfg.results_live(),
        "results_reveal_at": iso(settings.HS_RESULTS_REVEAL_AT),
        "payments_open": cfg.payments_open and not cfg.deadline_passed(),
        "team_edits_open": cfg.team_edits_open and not cfg.deadline_passed(),
        "fee_inr": cfg.fee_inr,
        "payment_deadline": iso(cfg.payment_deadline),
        "deadline_passed": cfg.deadline_passed(),
        "announcement": cfg.announcement,
    }


def latest_submission(member: Member) -> PaymentSubmission | None:
    return member.submissions.order_by("-created_at").first()


def payment_url_for(member: Member, cfg: SiteConfig) -> str:
    """The college payment link, with this member's details prefilled where supported."""
    parts = urlsplit(cfg.payment_link)
    query = dict(parse_qsl(parts.query, keep_blank_values=True))
    for param, value in (
        (cfg.prefill_name_param, member.name),
        (cfg.prefill_email_param, member.email),
        (cfg.prefill_phone_param, member.phone),
        (cfg.prefill_team_param, f"{member.team.code} {member.team.name}"),
    ):
        if param and value:
            query[param] = value
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(query), ""))


# ── Result lookup (home-page reveal and the admin preview) ─────────────
def team_verdict(query: str) -> dict:
    key = " ".join(query.lower().split())
    team = Team.objects.filter(name_key=key).first() or Team.objects.filter(code__iexact=query.replace(" ", "")).first()
    if team is None or team.status == Team.Status.WITHDRAWN:
        return {"status": "not_found"}
    return {"status": team.status, "team": {"code": team.code, "name": team.name, "track": team.track, "members": team.members.count()}}


# ── Login codes ────────────────────────────────────────────────────────
def _hash_code(email: str, code: str) -> str:
    return hmac.new(settings.SECRET_KEY.encode(), f"{email}:{code}".encode(), hashlib.sha256).hexdigest()


def issue_login_code(member: Member) -> None:
    code = f"{secrets.randbelow(1_000_000):06d}"
    with transaction.atomic():
        LoginCode.objects.filter(email=member.email, used=False).update(used=True)
        LoginCode.objects.create(
            email=member.email,
            code_hash=_hash_code(member.email, code),
            expires_at=timezone.now() + timedelta(seconds=settings.HS_OTP_TTL_SECONDS),
        )
    minutes = settings.HS_OTP_TTL_SECONDS // 60
    send_mail_safe(
        member.email,
        f"{code} is your HackSprint 3.0 login code",
        f"Hi {member.name},\n\n"
        f"Your HackSprint 3.0 login code is: {code}\n\n"
        f"It works once and expires in {minutes} minutes. Never share it with anyone, "
        f"organisers will never ask for it.\n\n"
        f"If you didn't try to log in, you can ignore this email.\n\n— Team HackSprint 3.0",
        raise_on_error=True,
    )


def staff_code_key(email: str) -> str:
    """Admin codes live in the same table under a prefixed key, so a participant code can never open the console."""
    return f"staff:{email}"


def issue_staff_login_code(email: str) -> None:
    key = staff_code_key(email)
    code = f"{secrets.randbelow(1_000_000):06d}"
    with transaction.atomic():
        LoginCode.objects.filter(email=key, used=False).update(used=True)
        LoginCode.objects.create(
            email=key,
            code_hash=_hash_code(key, code),
            expires_at=timezone.now() + timedelta(seconds=settings.HS_OTP_TTL_SECONDS),
        )
    minutes = settings.HS_OTP_TTL_SECONDS // 60
    send_mail_safe(
        email,
        f"{code} is your HackSprint 3.0 admin console code",
        f"Your HackSprint 3.0 organiser console login code is: {code}\n\n"
        f"It works once and expires in {minutes} minutes. Never share it with anyone.\n\n"
        f"If you didn't try to log in, someone may be trying your account. Tell the other admin.\n\n— HackSprint 3.0",
        raise_on_error=True,
    )


def check_login_code(email: str, code: str) -> bool:
    now = timezone.now()
    with transaction.atomic():
        row = (
            LoginCode.objects.select_for_update()
            .filter(email=email, used=False, expires_at__gt=now)
            .order_by("-created_at")
            .first()
        )
        if row is None:
            return False
        row.attempts += 1
        ok = hmac.compare_digest(row.code_hash, _hash_code(email, code))
        if ok or row.attempts >= settings.HS_OTP_MAX_ATTEMPTS:
            row.used = True
        row.save(update_fields=["attempts", "used"])
        return ok


# ── Payments ───────────────────────────────────────────────────────────
def submit_payment(member: Member, txn: str, paid_on, note: str) -> PaymentSubmission:
    cfg = SiteConfig.load()
    if member.team.status != Team.Status.SHORTLISTED:
        raise ApiError("Payments are open only for shortlisted teams.", 403)
    if not (cfg.payments_open and not cfg.deadline_passed()):
        raise ApiError("Payment submissions are closed.", 403)
    try:
        with transaction.atomic():
            locked = Member.objects.select_for_update().get(pk=member.pk)
            if locked.payment_status in (Member.PayStatus.PENDING, Member.PayStatus.VERIFIED):
                raise ApiError("You have already submitted a payment.", 409)
            sub = PaymentSubmission.objects.create(
                member=locked, transaction_id=txn, amount_inr=cfg.fee_inr, paid_on=paid_on, payer_note=note
            )
            locked.payment_status = Member.PayStatus.PENDING
            locked.save(update_fields=["payment_status", "updated_at"])
    except IntegrityError:
        raise ApiError("This transaction ID has already been submitted. Each member must pay separately with their own transaction.", 409)
    return sub


def verify_submission(sub_id: int, staff_user, note: str = "") -> PaymentSubmission:
    with transaction.atomic():
        sub = PaymentSubmission.objects.select_for_update().select_related("member", "member__team").filter(pk=sub_id).first()
        if sub is None:
            raise ApiError("Payment not found.", 404)
        if sub.status != PaymentSubmission.Status.PENDING:
            raise ApiError(f"This payment is already {sub.status}.", 409)
        sub.status = PaymentSubmission.Status.VERIFIED
        sub.reviewed_by = staff_user
        sub.reviewed_at = timezone.now()
        sub.admin_note = note
        sub.save()
        member = Member.objects.select_for_update().get(pk=sub.member_id)
        member.payment_status = Member.PayStatus.VERIFIED
        member.save(update_fields=["payment_status", "updated_at"])
        EntryPass.objects.get_or_create(member=member)
    send_mail_safe(
        member.email,
        "Payment verified: your HackSprint 3.0 entry pass is ready",
        f"Hi {member.name},\n\nYour payment (transaction {sub.transaction_id}) for team "
        f"{member.team.name} ({member.team.code}) has been verified.\n\n"
        f"Your personal entry pass is ready. Log in and download it:\n{settings.SITE_URL}/portal\n\n"
        f"Bring it on your phone or printed, with your college ID card, to the final round.\n\n— Team HackSprint 3.0",
    )
    return sub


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
        member.payment_status = Member.PayStatus.REJECTED
        member.save(update_fields=["payment_status", "updated_at"])
    send_mail_safe(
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
        latest = member.submissions.order_by("-created_at").first()
        if latest.pk != sub.pk:
            raise ApiError("The member has submitted a newer transaction ID; review that one instead.", 409)
        pass_ = EntryPass.objects.filter(member=member).first()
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
        member.payment_status = Member.PayStatus.PENDING
        member.save(update_fields=["payment_status", "updated_at"])
    return sub


def receipt_match(sub: PaymentSubmission, receipt: CollegeReceipt | None, fee: int) -> dict:
    """How well a submitted transaction ID lines up with the college's list."""
    if receipt is None:
        return {"found": False}
    amount_ok = receipt.amount_inr is None or int(receipt.amount_inr) == fee
    email_ok = bool(receipt.email) and receipt.email.strip().lower() == sub.member.email
    phone_ok = bool(receipt.phone) and receipt.phone[-10:] == sub.member.phone[-10:] if sub.member.phone else False
    return {
        "found": True,
        "receipt_id": receipt.id,
        "amount": str(receipt.amount_inr) if receipt.amount_inr is not None else None,
        "amount_ok": amount_ok,
        "status": receipt.status,
        "status_ok": receipt.is_success,
        "payer_name": receipt.payer_name,
        "email": receipt.email,
        "phone": receipt.phone,
        "paid_at": receipt.paid_at,
        "email_match": email_ok,
        "phone_match": phone_ok,
        "exact": amount_ok and receipt.is_success,
    }


# ── Email ──────────────────────────────────────────────────────────────
def send_mail_safe(to: str, subject: str, body: str, *, raise_on_error=False) -> bool:
    try:
        EmailMessage(subject, body, settings.DEFAULT_FROM_EMAIL, [to]).send(fail_silently=False)
        return True
    except Exception:  # SMTP down, bad address, etc.
        log.exception("Email to %s failed", to)
        if raise_on_error:
            raise ApiError("We couldn't send the email right now. Please try again in a minute.", 503)
        return False


def send_invites(members) -> tuple[int, int]:
    cfg = SiteConfig.load()
    deadline = timezone.localtime(cfg.payment_deadline).strftime("%d %b %Y, %I:%M %p") if cfg.payment_deadline else "the deadline announced"
    messages, sent_ids = [], []
    for m in members:
        body = (
            f"Hi {m.name},\n\nCongratulations! Your team {m.team.name} ({m.team.code}) has been shortlisted "
            f"for the HackSprint 3.0 final round.\n\n"
            f"Every team member pays the entry fee of Rs. {cfg.fee_inr} individually and gets a personal entry pass.\n\n"
            f"1. Go to {settings.SITE_URL}/portal\n"
            f"2. Log in with this email address ({m.email}). We'll email you a one-time code.\n"
            f"3. Click 'Pay Rs. {cfg.fee_inr}', complete the payment, then paste your transaction ID back in the portal.\n"
            f"4. After we verify it with the college's payment records, your entry pass unlocks.\n\n"
            f"Please complete it before {deadline}.\n\n— Team HackSprint 3.0"
        )
        messages.append(EmailMessage(f"Shortlisted! Pay your HackSprint 3.0 final-round fee ({m.team.code})", body, settings.DEFAULT_FROM_EMAIL, [m.email]))
        sent_ids.append(m.id)
    if not messages:
        return 0, 0
    try:
        with get_connection() as conn:
            sent = conn.send_messages(messages) or 0
    except Exception:
        log.exception("Bulk invite send failed")
        raise ApiError("The mail server refused the batch. Check the email settings and try again.", 503)
    Member.objects.filter(id__in=sent_ids[:sent]).update(invited_at=timezone.now())
    return sent, len(messages) - sent
