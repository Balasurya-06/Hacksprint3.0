"""Start fresh: remove every team, participant, payment, pass and check-in.

Keeps admin and coordinator logins, settings and the activity log.

    python manage.py clear_participants          # only shows what would be deleted
    python manage.py clear_participants --yes    # saves a backup, then deletes
"""

from django.conf import settings
from django.core import serializers
from django.core.management.base import BaseCommand
from django.db import connection, transaction
from django.utils import timezone

from portal.models import (
    AuditLog,
    Certificate,
    CollegeReceipt,
    EntryPass,
    Feedback,
    FirstRoundCertificate,
    LoginCode,
    MealServed,
    Member,
    MemberChange,
    OutboxEmail,
    PaymentSubmission,
    StayRequest,
    Team,
)

# Parents first, so the backup can be restored with `manage.py loaddata <file>`.
MODELS = [Team, Member, PaymentSubmission, CollegeReceipt, EntryPass, StayRequest, MealServed, Feedback, Certificate, FirstRoundCertificate, LoginCode, MemberChange, OutboxEmail]


class Command(BaseCommand):
    help = "Delete all teams, participants, payments, passes and check-ins (keeps staff logins and settings)."

    def add_arguments(self, parser):
        parser.add_argument("--yes", action="store_true", help="Really delete. Without it, nothing changes.")

    def handle(self, **opts):
        db = connection.settings_dict
        self.stdout.write(f"Database: {db.get('HOST') or 'this computer'} / {db['NAME']}")
        for model in MODELS:
            self.stdout.write(f"  {model._meta.verbose_name_plural}: {model.objects.count()}")
        if not opts["yes"]:
            self.stdout.write("Nothing was deleted. Add --yes to delete these.")
            return

        with transaction.atomic():
            rows = [obj for model in MODELS for obj in model.objects.order_by("pk")]
            folder = settings.BASE_DIR / "backups"
            folder.mkdir(exist_ok=True)
            path = folder / f"before-clear-{timezone.localtime():%Y-%m-%d-%H%M%S}.json"
            path.write_text(serializers.serialize("json", rows), encoding="utf-8")
            for model in reversed(MODELS):
                model.objects.all().delete()
            AuditLog.objects.create(actor="command line", action="participants_cleared", detail={"rows": len(rows)})
        self.stdout.write(self.style.SUCCESS(f"Deleted {len(rows)} rows. Backup: {path}"))
