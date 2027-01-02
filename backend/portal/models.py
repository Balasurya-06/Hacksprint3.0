import secrets

from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

PASS_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # no 0/O, 1/I/L


def new_pass_code() -> str:
    return "HS3-" + "".join(secrets.choice(PASS_ALPHABET) for _ in range(12))


class SiteConfig(models.Model):
    """Single row of switches the organisers control from the dashboard."""

    uses_shortlist_sheet = models.BooleanField(default=False)
    results_published = models.BooleanField(default=False)
    # When every team's result goes public at once. Empty = HS_RESULTS_REVEAL_AT.
    results_at = models.DateTimeField(null=True, blank=True)
    payments_open = models.BooleanField(default=False)
    # Team leads can add members, and ask to edit or remove them (an admin approves each of those requests).
    team_edits_open = models.BooleanField(default=True)
    checkin_open = models.BooleanField(default=False)
    fee_inr = models.PositiveIntegerField(default=500)
    payment_link = models.URLField(max_length=500, default="https://pages.razorpay.com/pl_U96w5dVK3ka0dF/view")
    # No longer used (participants fill in the college page themselves); kept so no data is dropped.
    prefill_name_param = models.CharField(max_length=40, blank=True, default="name")
    prefill_email_param = models.CharField(max_length=40, blank=True, default="email")
    prefill_phone_param = models.CharField(max_length=40, blank=True, default="phone")
    prefill_team_param = models.CharField(max_length=40, blank=True, default="")
    payment_deadline = models.DateTimeField(null=True, blank=True)
    announcement = models.TextField(blank=True, default="", max_length=2000)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "site configuration"

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)

    @classmethod
    def load(cls) -> "SiteConfig":
        obj, _ = cls.objects.get_or_create(pk=1, defaults={"fee_inr": settings.HS_DEFAULT_FEE_INR})
        return obj

    def reveal_at(self):
        return self.results_at or settings.HS_RESULTS_REVEAL_AT

    def results_live(self) -> bool:
        """Published by the admin AND the announcement time has come."""
        return self.results_published and timezone.now() >= self.reveal_at()

    def deadline_passed(self) -> bool:
        return bool(self.payment_deadline and timezone.now() > self.payment_deadline)


class Team(models.Model):
    class Status(models.TextChoices):
        SHORTLISTED = "shortlisted", "Shortlisted"
        WAITLIST = "waitlist", "Waitlist"
        WITHDRAWN = "withdrawn", "Withdrawn"

    code = models.CharField(max_length=16, unique=True)
    name = models.CharField(max_length=80)
    college = models.CharField(max_length=120, blank=True, default="")
    announcement_order = models.PositiveIntegerField(null=True, blank=True)
    name_key = models.CharField(max_length=80, unique=True, editable=False)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.SHORTLISTED, db_index=True)
    track = models.CharField(max_length=60, blank=True, default="")
    notes = models.TextField(blank=True, default="", max_length=2000)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["code"]

    def save(self, *args, **kwargs):
        self.name_key = " ".join(self.name.lower().split())
        super().save(*args, **kwargs)

    @staticmethod
    def next_code() -> str:
        last = 0
        for code in Team.objects.filter(code__startswith="HS3-T").values_list("code", flat=True):
            tail = code[5:]
            if tail.isdigit():
                last = max(last, int(tail))
        return f"HS3-T{last + 1:03d}"

    def __str__(self):
        return f"{self.code} {self.name}"


class Member(models.Model):
    class PayStatus(models.TextChoices):
        UNPAID = "unpaid", "Not paid"
        PENDING = "pending", "Waiting for verification"
        VERIFIED = "verified", "Verified"
        REJECTED = "rejected", "Rejected"

    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name="members")
    name = models.CharField(max_length=80)
    email = models.EmailField(max_length=254, unique=True)
    phone = models.CharField(max_length=15, blank=True, default="")
    college = models.CharField(max_length=120, blank=True, default="")
    is_leader = models.BooleanField(default=False)
    payment_status = models.CharField(max_length=10, choices=PayStatus.choices, default=PayStatus.UNPAID, db_index=True)
    # Bumped whenever the person behind this seat changes, logging out old sessions.
    session_version = models.PositiveIntegerField(default=1)
    # Health / special needs the participant wants organisers to know (staff with the "medical" permission only).
    medical_note = models.TextField(blank=True, default="", max_length=600)
    medical_updated_at = models.DateTimeField(null=True, blank=True)
    # Each person's own login. Both stay empty until they prove the email is theirs with a code and choose a password.
    password_hash = models.CharField(max_length=128, blank=True, default="", db_default="")
    email_verified_at = models.DateTimeField(null=True, blank=True)
    invited_at = models.DateTimeField(null=True, blank=True)
    last_login_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["team__code", "-is_leader", "id"]
        constraints = [
            models.UniqueConstraint(fields=["team"], condition=Q(is_leader=True), name="one_leader_per_team"),
        ]

    @property
    def can_be_changed(self) -> bool:
        return self.payment_status in (self.PayStatus.UNPAID, self.PayStatus.REJECTED)

    @property
    def account_ready(self) -> bool:
        """Verified their email and chose their own password. Nobody gets into the portal before that."""
        return bool(self.password_hash and self.email_verified_at)

    def __str__(self):
        return f"{self.name} <{self.email}>"


class PaymentSubmission(models.Model):
    """A transaction ID a participant says they paid with. Only an organiser can verify it."""

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        VERIFIED = "verified", "Verified"
        REJECTED = "rejected", "Rejected"

    class Purpose(models.TextChoices):
        ENTRY = "entry", "Entry fee"  # with or without accommodation in the same payment
        STAY = "stay", "Accommodation only"  # added later, after the entry fee

    member = models.ForeignKey(Member, on_delete=models.CASCADE, related_name="submissions")
    purpose = models.CharField(max_length=10, choices=Purpose.choices, default=Purpose.ENTRY, db_default=Purpose.ENTRY.value)
    # Nights this payment covers, comma-separated ("2027-02-04,2027-02-06"). Empty = no accommodation.
    stay_dates = models.CharField(max_length=40, blank=True, default="", db_default="")
    stay_room = models.CharField(max_length=10, blank=True, default="", db_default="", choices=[("men", "Men's"), ("women", "Women's")])
    transaction_id = models.CharField(max_length=40, db_index=True)
    amount_inr = models.PositiveIntegerField()
    # When they reach the college on 4 February ("18:30"). Asked only for that night.
    stay_arrival = models.CharField(max_length=5, blank=True, default="", db_default="")
    # The same details they typed on the college's payment page, so the two lists can be compared.
    payer_details = models.JSONField(null=True, blank=True)
    paid_on = models.DateField(null=True, blank=True)
    payer_note = models.CharField(max_length=300, blank=True, default="")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING, db_index=True)
    reject_reason = models.CharField(max_length=300, blank=True, default="")
    admin_note = models.CharField(max_length=300, blank=True, default="")
    recorded_by_admin = models.BooleanField(default=False)
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    reviewed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            # A transaction ID can back only one live (pending/verified) claim.
            models.UniqueConstraint(
                fields=["transaction_id"],
                condition=~Q(status="rejected"),
                name="txn_used_once",
            ),
            # A member has at most one live entry-fee claim. Accommodation can be a second payment;
            # services.create_claim makes sure no night is paid for twice.
            models.UniqueConstraint(
                fields=["member"],
                condition=~Q(status="rejected") & Q(purpose="entry"),
                name="one_live_entry_claim_per_member",
            ),
        ]

    @property
    def nights(self) -> list[str]:
        return [d for d in self.stay_dates.split(",") if d]


class CollegeReceipt(models.Model):
    """A row from the payment list the college accounts office shares."""

    payment_id = models.CharField(max_length=40, unique=True)
    amount_inr = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    status = models.CharField(max_length=30, blank=True, default="")
    payer_name = models.CharField(max_length=120, blank=True, default="")
    email = models.CharField(max_length=254, blank=True, default="")
    phone = models.CharField(max_length=20, blank=True, default="")
    paid_at = models.CharField(max_length=40, blank=True, default="")
    extra = models.JSONField(default=dict, blank=True)
    source = models.CharField(max_length=120, blank=True, default="")
    imported_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    imported_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-imported_at", "payment_id"]

    SUCCESS_WORDS = {"", "captured", "success", "successful", "paid", "completed", "settled", "authorized"}

    @property
    def is_success(self) -> bool:
        return self.status.strip().lower() in self.SUCCESS_WORDS


class EntryPass(models.Model):
    member = models.OneToOneField(Member, on_delete=models.CASCADE, related_name="entry_pass")
    code = models.CharField(max_length=20, unique=True, default=new_pass_code)
    issued_at = models.DateTimeField(auto_now_add=True)
    checked_in_at = models.DateTimeField(null=True, blank=True)
    checked_in_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")


# ── Event features. Kept in their own tables (not new columns on the ones above), so
#    login, payments and check-in keep working even while a migration is still pending.
def default_meals() -> list[str]:
    return ["Day 1 Lunch", "Day 1 Snacks", "Day 1 Dinner", "Day 2 Breakfast", "Day 2 Lunch", "Day 2 Snacks"]


class EventConfig(models.Model):
    """Single row of event-day settings."""

    meals = models.JSONField(default=default_meals, blank=True)
    certificates_open = models.BooleanField(default=False)
    # Round 1 certificates at /certificate. db_default: the old version keeps working while a deploy is under way.
    first_round_open = models.BooleanField(default=False, db_default=False)

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)

    @classmethod
    def load(cls) -> "EventConfig":
        return cls.objects.get_or_create(pk=1)[0]


class StayRequest(models.Model):
    """The old one-per-team accommodation request. No longer used: nights are chosen with the payment
    (PaymentSubmission.stay_dates). Kept so no data is dropped; earlier requests stay readable."""

    class Status(models.TextChoices):
        REQUESTED = "requested", "Requested"
        ARRANGED = "arranged", "Arranged, payment due"
        PAID = "paid", "Paid"
        DECLINED = "declined", "Not possible"

    team = models.OneToOneField(Team, on_delete=models.CASCADE, related_name="stay_request")
    requested_by = models.ForeignKey(Member, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    men = models.PositiveSmallIntegerField(default=0)
    women = models.PositiveSmallIntegerField(default=0)
    nights = models.PositiveSmallIntegerField(default=1)
    arrive_at = models.DateTimeField()
    phone = models.CharField(max_length=15)
    note = models.CharField(max_length=300, blank=True, default="")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.REQUESTED, db_index=True)
    reply = models.CharField(max_length=300, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at"]


class MealServed(models.Model):
    entry_pass = models.ForeignKey(EntryPass, on_delete=models.CASCADE, related_name="meals")
    meal = models.CharField(max_length=60)
    served_at = models.DateTimeField(auto_now_add=True)
    served_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["entry_pass", "meal"], name="one_serving_per_meal")]


class Feedback(models.Model):
    member = models.OneToOneField(Member, on_delete=models.CASCADE, related_name="feedback")
    rating = models.PositiveSmallIntegerField()
    liked = models.CharField(max_length=600, blank=True, default="")
    improve = models.CharField(max_length=600, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


def new_certificate_code() -> str:
    return "HS3C-" + "".join(secrets.choice(PASS_ALPHABET) for _ in range(10))


class Certificate(models.Model):
    """Its code is public (printed as a QR), so it is never the entry-pass code."""

    member = models.OneToOneField(Member, on_delete=models.CASCADE, related_name="certificate")
    code = models.CharField(max_length=20, unique=True, default=new_certificate_code)
    issued_at = models.DateTimeField(auto_now_add=True)


def new_first_round_code() -> str:
    return "HS3R-" + "".join(secrets.choice(PASS_ALPHABET) for _ in range(10))


class FirstRoundCertificate(models.Model):
    """A round 1 certificate. Open to anyone: the name and team are what the person typed, not checked by us."""

    name = models.CharField(max_length=80)
    team_name = models.CharField(max_length=80)
    person_key = models.CharField(max_length=170, unique=True)  # same name + team → same certificate, counted once
    code = models.CharField(max_length=20, unique=True, default=new_first_round_code)
    # Feedback sent with the form. Empty for certificates made before it was asked for.
    rating = models.PositiveSmallIntegerField(null=True, blank=True)
    liked = models.TextField(max_length=600, blank=True, default="", db_default="")
    improve = models.TextField(max_length=600, blank=True, default="", db_default="")
    downloaded_at = models.DateTimeField(null=True, blank=True)  # first download
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class LoginCode(models.Model):
    """A one-time code emailed to a participant, to verify their email or reset their password. Only a hash is kept."""

    email = models.EmailField(max_length=254, db_index=True)
    code_hash = models.CharField(max_length=64)
    expires_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)
    used = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)


class MemberChange(models.Model):
    """A team lead's request to edit or remove a member. Nothing changes until an admin approves it."""

    class Kind(models.TextChoices):
        EDIT = "edit", "Edit"
        REMOVE = "remove", "Remove"

    class Status(models.TextChoices):
        PENDING = "pending", "Waiting for review"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        CANCELLED = "cancelled", "Cancelled"

    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name="member_changes")
    # Empty once the member is gone; `before` still says who it was.
    member = models.ForeignKey(Member, null=True, blank=True, on_delete=models.SET_NULL, related_name="changes")
    kind = models.CharField(max_length=10, choices=Kind.choices)
    before = models.JSONField(default=dict)  # name, email, phone, college when the lead asked
    after = models.JSONField(default=dict, blank=True)  # only the fields that should change
    reason = models.CharField(max_length=300, blank=True, default="")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING, db_index=True)
    requested_by = models.ForeignKey(Member, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    review_note = models.CharField(max_length=300, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["member"], condition=Q(status="pending"), name="one_pending_change_per_member"),
        ]


class OutboxEmail(models.Model):
    """Every email the site sends. The row is saved together with the change it is about, so an email can't be
    lost: Redis says what to send next (portal/mailer.py), and anything Redis forgets is put back from here."""

    class Kind(models.TextChoices):
        CODE = "code", "Login code"
        NOTICE = "notice", "Notice"
        BULK = "bulk", "Invitation"

    class Status(models.TextChoices):
        QUEUED = "queued", "Queued"
        SENT = "sent", "Sent"
        FAILED = "failed", "Failed"
        EXPIRED = "expired", "Expired"  # a login code that could not be delivered while it was still valid

    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.NOTICE)
    to = models.EmailField(max_length=254)
    subject = models.CharField(max_length=200)
    body = models.TextField(blank=True)  # emptied once sent: it can hold a login code
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.QUEUED)
    attempts = models.PositiveSmallIntegerField(default=0)
    next_try_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField(null=True, blank=True)
    last_error = models.CharField(max_length=300, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    sent_at = models.DateTimeField(null=True, blank=True, db_index=True)

    class Meta:
        ordering = ["id"]
        indexes = [models.Index(fields=["status", "next_try_at"], name="outbox_due")]


class AuditLog(models.Model):
    actor = models.CharField(max_length=160)
    action = models.CharField(max_length=60, db_index=True)
    target = models.CharField(max_length=200, blank=True, default="")
    detail = models.JSONField(default=dict, blank=True)
    ip = models.CharField(max_length=45, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]


# What a coordinator can be allowed to do. Admins (superusers) can do everything,
# plus things no coordinator can: settings, managing staff, undoing payment decisions.
STAFF_PERMISSIONS = {
    "overview": "See the dashboard numbers",
    "payments": "Verify / reject payments",
    "receipts": "Upload & view the college payment list",
    "teams_view": "View teams & participant contacts",
    "teams_edit": "Add / edit / import teams & members",
    "emails": "Send emails to participants",
    "checkin": "Gate check-in (scan passes)",
    "medical": "See medical / special-needs notes",
    "stay": "See who has paid for accommodation",
    "meals": "Scan passes at the food counter",
    "feedback": "See participant feedback",
    "export": "Download the participant CSV",
    "audit": "See the activity log",
}


class StaffProfile(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="hs_profile")
    display_name = models.CharField(max_length=80, blank=True, default="")
    permissions = models.JSONField(default=list, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    def clean_permissions(self) -> list[str]:
        return [p for p in self.permissions if p in STAFF_PERMISSIONS]
