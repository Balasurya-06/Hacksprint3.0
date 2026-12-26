"""Local testing only: a few demo teams, an organiser and a volunteer. Refuses to run when DEBUG is off."""

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError

from portal.models import Member, SiteConfig, Team


class Command(BaseCommand):
    help = "Create demo data for local testing (DEBUG only)."

    def handle(self, **opts):
        if not settings.DEBUG:
            raise CommandError("seed_demo only runs with DJANGO_DEBUG=true.")
        User = get_user_model()
        if not User.objects.filter(username="admin").exists():
            User.objects.create_superuser("admin", "admin@example.com", "local-admin-pass-123")
        if not User.objects.filter(username="gate").exists():
            User.objects.create_user("gate", "gate@example.com", "local-gate-pass-123", is_staff=True)
        cfg = SiteConfig.load()
        cfg.results_published = cfg.payments_open = True
        cfg.save()
        demo = [
            ("Viagra Coders", "shortlisted", [("Arun Kumar", "arun@example.com", "9876543210"), ("Bala", "bala@example.com", "9876500001"), ("Charu", "charu@example.com", "9876500002")]),
            ("Byte Busters", "shortlisted", [("Divya", "divya@example.com", "9876500003")]),
            ("Null Pointers", "waitlist", [("Ezhil", "ezhil@example.com", "9876500004"), ("Farhan", "farhan@example.com", "9876500005")]),
        ]
        for name, status, members in demo:
            if Team.objects.filter(name=name).exists():
                continue
            team = Team.objects.create(code=Team.next_code(), name=name, status=status, track="Open Innovation")
            for i, (n, e, p) in enumerate(members):
                Member.objects.create(team=team, name=n, email=e, phone=p, college="KAHE", is_leader=i == 0)
        self.stdout.write("Participants: open /portal → First time here? The 6-digit code is printed by the backend (no email is sent locally).")
        self.stdout.write(self.style.SUCCESS("Demo data ready. Organiser: admin / local-admin-pass-123 · Volunteer: gate / local-gate-pass-123"))
