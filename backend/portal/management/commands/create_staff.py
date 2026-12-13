"""Create the admin (full access) or a coordinator with chosen permissions.

    python manage.py create_staff surya --role admin
    python manage.py create_staff gate1 --role coordinator --perms checkin
    python manage.py create_staff priya --role coordinator --perms payments,receipts

Admins can also create and edit coordinators from the organiser console → Coordinators.
"""

import getpass

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError

from portal.models import STAFF_PERMISSIONS, StaffProfile


class Command(BaseCommand):
    help = "Create or update an admin / coordinator login for the organiser console."

    def add_arguments(self, parser):
        parser.add_argument("username")
        parser.add_argument("--role", choices=["admin", "coordinator", "volunteer"], required=True)
        parser.add_argument("--perms", default="", help="Comma list for coordinators: " + ", ".join(STAFF_PERMISSIONS))
        parser.add_argument("--name", default="", help="Display name")

    def handle(self, username, role, perms, name, **opts):
        if role == "volunteer":  # older name for a check-in-only coordinator
            role, perms = "coordinator", perms or "checkin"
        perm_list = [p.strip() for p in perms.split(",") if p.strip()]
        if role == "coordinator":
            unknown = [p for p in perm_list if p not in STAFF_PERMISSIONS]
            if unknown or not perm_list:
                raise CommandError("Give --perms from: " + ", ".join(STAFF_PERMISSIONS))
        User = get_user_model()
        user, created = User.objects.get_or_create(username=username)
        password = getpass.getpass("Password (min 12 chars): ")
        if password != getpass.getpass("Repeat password: "):
            raise CommandError("Passwords don't match.")
        try:
            validate_password(password, user)
        except ValidationError as e:
            raise CommandError(" ".join(e.messages))
        user.set_password(password)
        user.is_active = True
        user.is_staff = True
        user.is_superuser = role == "admin"
        user.save()
        StaffProfile.objects.update_or_create(user=user, defaults={"display_name": name, "permissions": perm_list if role == "coordinator" else []})
        self.stdout.write(self.style.SUCCESS(f"{'Created' if created else 'Updated'} {role} '{username}'" + (f" with {', '.join(perm_list)}" if role == "coordinator" else "") + "."))
