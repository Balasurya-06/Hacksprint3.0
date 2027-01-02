import json
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from datetime import datetime, timedelta, timezone as dt_timezone
import re
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import make_password
from django.core import mail
from django.core.cache import cache
from django.core.management import call_command
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from . import mailer
from .models import CollegeReceipt, EntryPass, EventConfig, FirstRoundCertificate, Member, PaymentSubmission, SiteConfig, StaffProfile, StayRequest, Team

PASSWORD = "common-test-pass"  # the old one shared by everybody
OWN_PASSWORD = "my-own-secret-7"
ADMIN_PASSWORD = "Adm#in!te$t@4X"
PAYER = {
    "payer_name": "Arun K",
    "college": "KAHE",
    "department": "CSE",
    "team_name": "Viagra Coders",
    "email": "payer@example.com",
    "phone": "9000012345",
    "phone2": "",
    "paid_on": "2026-12-26",
}
SECRET = "test-proxy-secret-0123456789-abcdefghijklmnop"
H = {"HTTP_X_HS_PROXY_SECRET": SECRET}


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"], HS_REDIS_URL=None, PROXY_SHARED_SECRET=SECRET, HS_PARTICIPANT_PASSWORD=PASSWORD, HS_ADMIN_PASSWORD=ADMIN_PASSWORD, HS_RESULTS_REVEAL_AT=datetime(2026, 1, 1, tzinfo=dt_timezone.utc))
class Base(TestCase):
    def setUp(self):
        cache.clear()
        cfg = SiteConfig.load()
        cfg.payments_open = True
        cfg.results_published = True
        cfg.save()
        self.team = Team.objects.create(code="HS3-T001", name="Viagra Coders")
        self.lead = Member.objects.create(team=self.team, name="Arun Kumar", email="arun@example.com", phone="9876543210", is_leader=True)
        self.m2 = Member.objects.create(team=self.team, name="Bala", email="bala@example.com", phone="9876500000")
        self.admin = get_user_model().objects.create_superuser("organiser", "o@example.com", "a-very-long-password-123")
        self.vol = get_user_model().objects.create_user("gate1", "g@example.com", "another-long-password-123", is_staff=True)

    # helpers
    def c(self, csrf=False):
        return Client(enforce_csrf_checks=csrf, **H)

    def post(self, client, url, data=None, method="post"):
        return getattr(client, method)(url, data=json.dumps(data or {}), content_type="application/json")

    def login_member(self, email):
        """Log in as someone who already verified their email and chose a password."""
        Member.objects.filter(email=email).update(password_hash=make_password(OWN_PASSWORD), email_verified_at=timezone.now())
        client = self.c()
        r = self.post(client, "/api/auth/login", {"email": email, "password": OWN_PASSWORD})
        self.assertEqual((r.status_code, r.json().get("next")), (200, "dashboard"), r.content)
        return client

    def sent(self):
        """Run the mail worker and return what it just sent."""
        mail.outbox.clear()
        mailer.run()
        return list(mail.outbox)

    def login_staff(self, username="organiser", password="a-very-long-password-123"):
        client = self.c()
        if username == "organiser":  # admins log in by email + admin password (tested in AdminLoginTests)
            client.force_login(self.admin)
            return client
        r = self.post(client, "/api/admin/login", {"username": username, "password": password})
        self.assertEqual(r.status_code, 200, r.content)
        return client


class GateAndCsrfTests(Base):
    def test_direct_backend_access_refused(self):
        self.assertEqual(Client().get("/api/results").status_code, 403)
        self.assertEqual(Client().get("/api/health").status_code, 200)

    def test_csrf_enforced(self):
        client = self.c(csrf=True)
        r = self.post(client, "/api/auth/login", {"email": "arun@example.com", "password": PASSWORD})
        self.assertEqual(r.status_code, 403)
        client.get("/api/session")
        token = client.cookies["hs_csrf"].value
        r = client.post("/api/auth/login", data=json.dumps({"email": "arun@example.com", "password": PASSWORD}), content_type="application/json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(r.status_code, 200)

    def test_results_only_when_published(self):
        cfg = SiteConfig.load()
        cfg.results_published = False
        cfg.save()
        self.assertEqual(self.c().get("/api/results").json()["shortlisted"], [])
        cfg.results_published = True
        cfg.save()
        data = self.c().get("/api/results").json()
        self.assertEqual(data["shortlisted"][0]["name"], "Viagra Coders")
        self.assertNotIn("arun@example.com", json.dumps(data))


class LoginTests(Base):
    def test_unknown_email_and_wrong_password_get_same_answer(self):
        unknown = self.post(self.c(), "/api/auth/login", {"email": "nobody@example.com", "password": PASSWORD})
        wrong = self.post(self.c(), "/api/auth/login", {"email": "arun@example.com", "password": "wrong-password"})
        self.assertEqual((unknown.status_code, wrong.status_code), (400, 400))
        self.assertEqual(unknown.json(), wrong.json())

    def test_login_sends_no_mail(self):
        self.login_member("arun@example.com")
        self.assertEqual(self.sent(), [])

    def test_attempts_rate_limited(self):
        client = self.c()
        for _ in range(10):
            self.assertEqual(self.post(client, "/api/auth/login", {"email": "arun@example.com", "password": "wrong-password"}).status_code, 400)
        self.assertEqual(self.post(client, "/api/auth/login", {"email": "arun@example.com", "password": PASSWORD}).status_code, 429)

    def test_unset_password_never_logs_in(self):
        with self.settings(HS_PARTICIPANT_PASSWORD=""):
            self.assertEqual(self.post(self.c(), "/api/auth/login", {"email": "arun@example.com", "password": ""}).status_code, 400)
            self.assertEqual(self.post(self.c(), "/api/auth/login", {"email": "arun@example.com", "password": PASSWORD}).status_code, 400)

    def test_dashboard_shows_the_one_official_payment_link(self):
        client = self.login_member("arun@example.com")
        data = client.get("/api/me").json()
        self.assertEqual(data["me"]["name"], "Arun Kumar")
        self.assertEqual(data["payment_url"], SiteConfig.load().payment_link)

    def test_member_does_not_see_teammate_contacts(self):
        client = self.login_member("bala@example.com")
        members = client.get("/api/me").json()["team"]["members"]
        lead = next(m for m in members if m["is_leader"])
        self.assertNotIn("email", lead)

    def test_logged_out_is_401(self):
        self.assertEqual(self.c().get("/api/me").status_code, 401)


class PaymentFlowTests(Base):
    def test_full_flow_submit_verify_pass_checkin(self):
        arun = self.login_member("arun@example.com")
        r = self.post(arun, "/api/me/payment", {**PAYER, "transaction_id": "pay_ABCDEF12345678"})
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()["me"]["payment_status"], "pending")
        self.assertEqual(arun.get("/api/me/pass").status_code, 403)
        # Same txn by someone else is refused, and a second claim by Arun too.
        bala = self.login_member("bala@example.com")
        self.assertEqual(self.post(bala, "/api/me/payment", {**PAYER, "transaction_id": "pay_ABCDEF12345678"}).status_code, 409)
        self.assertEqual(self.post(arun, "/api/me/payment", {**PAYER, "transaction_id": "pay_ZZZZZZ12345678"}).status_code, 409)

        admin = self.login_staff()
        sub = PaymentSubmission.objects.get(member=self.lead)
        self.assertEqual(self.post(admin, f"/api/admin/payments/{sub.id}/verify").status_code, 200)
        self.assertEqual([m.to for m in self.sent()], [["arun@example.com"]])
        p = arun.get("/api/me/pass").json()
        self.assertEqual(p["team_code"], "HS3-T001")

        gate = self.login_staff("gate1", "another-long-password-123")
        # Volunteers need check-in opened, and can't see payments.
        self.assertEqual(self.post(gate, "/api/admin/checkin", {"code": p["code"]}).status_code, 403)
        self.assertEqual(gate.get("/api/admin/payments").status_code, 403)
        cfg = SiteConfig.load()
        cfg.checkin_open = True
        cfg.save()
        self.assertEqual(self.post(gate, "/api/admin/checkin", {"code": p["code"]}).json()["result"], "valid")
        self.assertEqual(self.post(gate, "/api/admin/checkin", {"code": p["code"], "commit": True}).json()["result"], "checked_in")
        self.assertEqual(self.post(gate, "/api/admin/checkin", {"code": p["code"], "commit": True}).json()["result"], "already")
        self.assertEqual(self.post(gate, "/api/admin/checkin", {"code": "HS3-NOPE"}).json()["result"], "invalid")
        # Undo is refused once the pass was used.
        self.assertEqual(self.post(admin, f"/api/admin/payments/{sub.id}/reopen").status_code, 409)

    def test_reject_then_resubmit(self):
        arun = self.login_member("arun@example.com")
        self.post(arun, "/api/me/payment", {**PAYER, "transaction_id": "pay_WRONG1234567"})
        admin = self.login_staff()
        sub = PaymentSubmission.objects.get(member=self.lead)
        self.assertEqual(self.post(admin, f"/api/admin/payments/{sub.id}/reject", {"reason": "Not in college list"}).status_code, 200)
        self.assertEqual(Member.objects.get(pk=self.lead.pk).payment_status, "rejected")
        r = self.post(arun, "/api/me/payment", {**PAYER, "transaction_id": "pay_RIGHT1234567"})
        self.assertEqual(r.status_code, 200)

    def test_payments_closed(self):
        cfg = SiteConfig.load()
        cfg.payments_open = False
        cfg.save()
        arun = self.login_member("arun@example.com")
        self.assertEqual(self.post(arun, "/api/me/payment", {**PAYER, "transaction_id": "pay_ABCDEF12345678"}).status_code, 403)

    def test_bad_txn_format(self):
        arun = self.login_member("arun@example.com")
        self.assertEqual(self.post(arun, "/api/me/payment", {**PAYER, "transaction_id": "<script>"}).status_code, 400)

    def test_receipt_import_and_bulk_verify(self):
        arun = self.login_member("arun@example.com")
        self.post(arun, "/api/me/payment", {**PAYER, "transaction_id": "pay_GOOD12345678"})
        bala = self.login_member("bala@example.com")
        self.post(bala, "/api/me/payment", {**PAYER, "transaction_id": "pay_UNKNOWN12345"})
        admin = self.login_staff()
        csv_bytes = b"Report title\n\nPayment ID,Amount,Status,Email,Contact\npay_GOOD12345678,500.00,captured,arun@example.com,+919876543210\npay_OTHER1234567,500,captured,x@example.com,999\n"
        r = admin.post("/api/admin/receipts/import", {"file": SimpleUploadedFile("college.csv", csv_bytes, "text/csv")})
        self.assertEqual(r.json()["created"], 2, r.content)
        pays = {p["transaction_id"]: p for p in admin.get("/api/admin/payments").json()["payments"]}
        self.assertTrue(pays["pay_GOOD12345678"]["match"]["exact"])
        self.assertTrue(pays["pay_GOOD12345678"]["match"]["email_match"])
        self.assertFalse(pays["pay_UNKNOWN12345"]["match"]["found"])
        self.assertEqual(self.post(admin, "/api/admin/payments/verify-exact", {}).status_code, 400)
        r = self.post(admin, "/api/admin/payments/verify-exact", {"confirm": True})
        self.assertEqual(r.json()["verified"], 1)
        self.assertEqual(Member.objects.get(pk=self.m2.pk).payment_status, "pending")
        self.assertTrue(EntryPass.objects.filter(member=self.lead).exists())
        self.assertEqual(CollegeReceipt.objects.count(), 2)

    def test_someone_elses_payment_is_never_bulk_verified(self):
        """Bala saw a payment ID on a screenshot, and typed the payer's details with it."""
        Member.objects.filter(pk=self.m2.pk).update(phone="9111111111")  # a lead can give a member any phone
        bala, admin = self.login_member("bala@example.com"), self.login_staff()
        stolen = {**PAYER, "email": "victim@example.com", "phone": "9111111111", "transaction_id": "pay_STOLEN123456"}
        self.assertEqual(self.post(bala, "/api/me/payment", stolen).status_code, 200)
        CollegeReceipt.objects.create(payment_id="pay_STOLEN123456", amount_inr=500, status="captured", email="victim@example.com", phone="9111111111")
        match = admin.get("/api/admin/payments").json()["payments"][0]["match"]
        self.assertEqual((match["amount_ok"], match["phone_match"], match["email_match"], match["exact"]), (True, True, False, False))
        self.assertEqual(self.post(admin, "/api/admin/payments/verify-exact", {"confirm": True}).json()["verified"], 0)
        self.assertFalse(EntryPass.objects.exists())
        # An organiser who checked the receipt can still approve it by hand.
        sub = PaymentSubmission.objects.get()
        self.assertEqual(self.post(admin, f"/api/admin/payments/{sub.id}/verify", {}).status_code, 200)

    def test_receipt_without_amount_or_email_is_not_a_match(self):
        arun, admin = self.login_member("arun@example.com"), self.login_staff()
        self.post(arun, "/api/me/payment", {**PAYER, "transaction_id": "pay_BLANK1234567"})
        receipt = CollegeReceipt.objects.create(payment_id="pay_BLANK1234567", status="captured", email="arun@example.com")
        for amount, email, exact in ((None, "arun@example.com", False), (500, "", False), (500, "Arun@Example.com ", True)):
            receipt.amount_inr, receipt.email = amount, email
            receipt.save()
            match = admin.get("/api/admin/payments").json()["payments"][0]["match"]
            self.assertEqual((match["exact"], match["nights_paid"]), (exact, None), (amount, email))


class StayPaymentTests(Base):
    BOTH = ["2027-02-04", "2027-02-06"]

    def pay(self, client, txn, **extra):
        return self.post(client, "/api/me/payment", {**PAYER, "transaction_id": txn, "stay_arrival": "18:30", **extra})

    def upload(self, admin, *rows):
        text = "Payment ID,Amount,Status,Email\n" + "\n".join(f"{t},{a},captured,arun@example.com" for t, a in rows)
        return admin.post("/api/admin/receipts/import", {"file": SimpleUploadedFile("c.csv", text.encode(), "text/csv")})

    def test_amounts_follow_the_chosen_nights(self):
        arun, bala = self.login_member("arun@example.com"), self.login_member("bala@example.com")
        self.assertEqual(self.pay(arun, "pay_BOTH12345678", stay_dates=self.BOTH, stay_room="men").json()["me"]["submission"]["amount_inr"], 1200)
        self.assertEqual(self.pay(bala, "pay_ONEN12345678", stay_dates=["2027-02-06"], stay_room="women").json()["me"]["submission"]["amount_inr"], 850)
        admin = self.login_staff()
        self.upload(admin, ("pay_BOTH12345678", 1200), ("pay_ONEN12345678", 500))  # Bala paid only the entry fee
        exact = {p["transaction_id"]: p["match"]["exact"] for p in admin.get("/api/admin/payments").json()["payments"]}
        self.assertEqual(exact, {"pay_BOTH12345678": True, "pay_ONEN12345678": False})
        mail.outbox.clear()
        self.assertEqual(self.post(admin, "/api/admin/payments/verify-exact", {"confirm": True}).json()["verified"], 1)
        self.assertIn("4 February and 6 February", self.sent()[0].body)
        people = {p["name"]: p for p in admin.get("/api/admin/stay").json()["people"]}
        self.assertEqual((people["Arun Kumar"]["dates"], people["Arun Kumar"]["status"]), (self.BOTH, "verified"))
        self.assertEqual((people["Bala"]["room"], people["Bala"]["status"]), ("women", "pending"))

    def test_paid_for_one_night_but_chose_two(self):
        arun, admin = self.login_member("arun@example.com"), self.login_staff()
        self.pay(arun, "pay_BOTH12345678", stay_dates=self.BOTH, stay_room="men")
        self.upload(admin, ("pay_BOTH12345678", 850))
        row = admin.get("/api/admin/payments").json()["payments"][0]
        self.assertEqual((row["match"]["exact"], row["match"]["nights_paid"]), (False, 1))
        self.assertEqual(self.post(admin, "/api/admin/payments/verify-exact", {"confirm": True}).json()["verified"], 0)
        url = f"/api/admin/payments/{row['id']}/verify"
        for bad in (self.BOTH, ["2027-02-05"], "x", [1]):
            self.assertEqual(self.post(admin, url, {"only_nights": bad}).status_code, 400, bad)
        mail.outbox.clear()
        self.assertEqual(self.post(admin, url, {"only_nights": ["2027-02-04"]}).status_code, 200)
        self.assertIn("night of 6 February is NOT approved", self.sent()[-1].body)
        sub = PaymentSubmission.objects.get()
        self.assertEqual((sub.stay_dates, sub.amount_inr, sub.status), ("2027-02-04", 850, "verified"))
        self.assertTrue(EntryPass.objects.filter(member=self.lead).exists())
        # The night that wasn't approved can still be paid for.
        r = self.pay(arun, "pay_MORE12345678", purpose="stay", stay_dates=["2027-02-06"], stay_room="men")
        self.assertEqual(r.status_code, 200, r.content)

    def test_paid_only_the_entry_fee_but_chose_nights(self):
        arun, admin = self.login_member("arun@example.com"), self.login_staff()
        self.pay(arun, "pay_NONE12345678", stay_dates=["2027-02-04"], stay_room="men")
        self.upload(admin, ("pay_NONE12345678", 500))
        row = admin.get("/api/admin/payments").json()["payments"][0]
        self.assertEqual(row["match"]["nights_paid"], 0)
        self.assertEqual(self.post(admin, f"/api/admin/payments/{row['id']}/verify", {"only_nights": []}).status_code, 200)
        sub = PaymentSubmission.objects.get()
        self.assertEqual((sub.stay_dates, sub.stay_room, sub.amount_inr), ("", "", 500))

    def test_arrival_time_only_for_4_february(self):
        arun, bala = self.login_member("arun@example.com"), self.login_member("bala@example.com")
        for bad in ("", "25:00", "6 PM", None):
            self.assertEqual(self.pay(arun, "pay_TIME12345678", stay_dates=self.BOTH, stay_room="men", stay_arrival=bad).status_code, 400, bad)
        self.pay(arun, "pay_TIME12345678", stay_dates=self.BOTH, stay_room="men")
        r = self.pay(bala, "pay_LATE12345678", stay_dates=["2027-02-06"], stay_room="men", stay_arrival="")
        self.assertEqual(r.status_code, 200, r.content)
        admin = self.login_staff()
        self.assertEqual({p["name"]: p["arrival"] for p in admin.get("/api/admin/stay").json()["people"]}, {"Arun Kumar": "18:30", "Bala": ""})
        sub = PaymentSubmission.objects.get(member=self.lead)
        self.post(admin, f"/api/admin/payments/{sub.id}/verify", {"only_nights": ["2027-02-06"]})
        sub.refresh_from_db()
        self.assertEqual(sub.stay_arrival, "")

    def test_payment_date(self):
        arun = self.login_member("arun@example.com")
        tomorrow = (timezone.localdate() + timedelta(days=1)).isoformat()
        for bad in ("", None, "soon", "2026-12-25", tomorrow):
            self.assertEqual(self.pay(arun, "pay_DATE12345678", paid_on=bad).status_code, 400, bad)
        self.assertEqual(self.pay(arun, "pay_DATE12345678", paid_on=timezone.localdate().isoformat()).status_code, 200)

    def test_same_details_as_the_college_form(self):
        arun, admin = self.login_member("arun@example.com"), self.login_staff()
        for field in ("payer_name", "college", "department", "team_name", "email", "phone"):
            self.assertEqual(self.pay(arun, "pay_FORM12345678", **{field: ""}).status_code, 400, field)
        self.pay(arun, "pay_FORM12345678")
        csv_bytes = b"Payment ID,Amount,Status,Email,Mobil Phone\npay_FORM12345678,500,captured,payer@example.com,+919000012345\n"
        admin.post("/api/admin/receipts/import", {"file": SimpleUploadedFile("c.csv", csv_bytes, "text/csv")})
        row = admin.get("/api/admin/payments").json()["payments"][0]
        self.assertEqual(row["payer"]["department"], "CSE")
        match = row["match"]
        self.assertEqual((match["typed_match"], match["email_match"], match["phone_match"], match["exact"]), (True, False, False, False))

    def test_bad_choices(self):
        arun = self.login_member("arun@example.com")
        for extra in ({"stay_dates": ["2027-02-05"], "stay_room": "men"}, {"stay_dates": self.BOTH}, {"stay_dates": "x"}, {"stay_dates": [{}]}, {"purpose": "free"}):
            self.assertEqual(self.pay(arun, "pay_BADD12345678", **extra).status_code, 400, extra)
        # Accommodation alone needs an entry-fee payment first.
        self.assertEqual(self.pay(arun, "pay_BADD12345678", purpose="stay", stay_dates=self.BOTH, stay_room="men").status_code, 409)
        self.assertFalse(PaymentSubmission.objects.exists())

    def test_adding_accommodation_later(self):
        arun, admin = self.login_member("arun@example.com"), self.login_staff()
        self.pay(arun, "pay_ENTR12345678", stay_dates=["2027-02-04"], stay_room="men")
        entry = PaymentSubmission.objects.get()
        self.post(admin, f"/api/admin/payments/{entry.id}/verify")
        self.assertEqual(self.pay(arun, "pay_STAY12345678", purpose="stay").status_code, 400)  # no night chosen
        self.assertEqual(self.pay(arun, "pay_STAY12345678", purpose="stay", stay_dates=self.BOTH, stay_room="men").status_code, 409)  # 4 Feb already paid
        r = self.pay(arun, "pay_STAY12345678", purpose="stay", stay_dates=["2027-02-06"], stay_room="men")
        self.assertEqual(r.status_code, 200, r.content)
        me = r.json()["me"]
        self.assertEqual((me["payment_status"], me["submission"]["id"], me["stay_payments"][0]["amount_inr"]), ("verified", entry.id, 350))
        stay = PaymentSubmission.objects.get(purpose="stay")
        # Rejecting, undoing or verifying it never touches the entry fee or the pass.
        for action, body in (("reject", {"reason": "Not in list"}), ("reopen", {}), ("verify", {})):
            self.assertEqual(self.post(admin, f"/api/admin/payments/{stay.id}/{action}", body).status_code, 200)
            self.lead.refresh_from_db()
            self.assertEqual(self.lead.payment_status, "verified")
            self.assertTrue(EntryPass.objects.filter(member=self.lead).exists())
        self.assertEqual(self.post(admin, f"/api/admin/payments/{entry.id}/reopen").status_code, 200)  # the newer stay claim doesn't block it

    def test_undo_cannot_double_book_a_night(self):
        arun, admin = self.login_member("arun@example.com"), self.login_staff()
        self.pay(arun, "pay_ENTR12345678")
        night = {"purpose": "stay", "stay_dates": ["2027-02-04"], "stay_room": "men"}
        self.pay(arun, "pay_STAYA2345678", **night)
        first = PaymentSubmission.objects.get(purpose="stay")
        self.post(admin, f"/api/admin/payments/{first.id}/reject", {"reason": "Not in list"})
        self.assertEqual(self.pay(arun, "pay_STAYB2345678", **night).status_code, 200)
        self.assertEqual(self.post(admin, f"/api/admin/payments/{first.id}/reopen").status_code, 409)

    def test_organiser_records_accommodation(self):
        admin = self.login_staff()
        url = f"/api/admin/members/{self.m2.id}/record-payment"
        self.assertEqual(self.post(admin, url, {"transaction_id": "pay_CASH12345678"}).status_code, 200)
        r = self.post(admin, url, {"transaction_id": "pay_CASH22345678", "purpose": "stay", "stay_dates": self.BOTH, "stay_room": "women"})
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(PaymentSubmission.objects.get(purpose="stay").amount_inr, 700)


class TeamEditTests(Base):
    def test_non_lead_cannot_edit(self):
        bala = self.login_member("bala@example.com")
        r = self.post(bala, f"/api/me/team/members/{self.lead.id}", {"name": "X", "email": "x@example.com", "phone": "9000000000"}, "patch")
        self.assertEqual(r.status_code, 403)

    def test_paid_member_locked_and_team_size_cap(self):
        bala = self.login_member("bala@example.com")
        self.post(bala, "/api/me/payment", {**PAYER, "transaction_id": "pay_BALA12345678"})
        arun = self.login_member("arun@example.com")
        self.assertEqual(self.post(arun, f"/api/me/team/members/{self.m2.id}", {"reason": "Can't come"}, method="delete").status_code, 409)
        for i in range(3):
            r = self.post(arun, "/api/me/team/members", {"name": f"New {i}", "email": f"n{i}@example.com", "phone": "9000000000"})
            self.assertEqual(r.status_code, 200, r.content)
        r = self.post(arun, "/api/me/team/members", {"name": "Sixth", "email": "six@example.com", "phone": "9000000000"})
        self.assertEqual(r.status_code, 409)

    def test_cannot_touch_other_team(self):
        other = Team.objects.create(code="HS3-T002", name="Other")
        x = Member.objects.create(team=other, name="Xavier", email="xavier@example.com", is_leader=True)
        arun = self.login_member("arun@example.com")
        r = self.post(arun, f"/api/me/team/members/{x.id}", {"name": "Hacked", "email": "h@example.com", "phone": "9000000000", "reason": "Because"}, "patch")
        self.assertEqual(r.status_code, 404)


class AdminTests(Base):
    def test_staff_login_lockout(self):
        client = self.c()
        for _ in range(6):
            self.assertEqual(self.post(client, "/api/admin/login", {"username": "gate1", "password": "wrong"}).status_code, 401)
        r = self.post(client, "/api/admin/login", {"username": "gate1", "password": "another-long-password-123"})
        self.assertEqual(r.status_code, 429)

    def test_admin_cannot_log_in_with_password(self):
        client = self.c()
        r = self.post(client, "/api/admin/login", {"username": "organiser", "password": "a-very-long-password-123"})
        self.assertEqual(r.status_code, 403)
        self.assertEqual(client.get("/api/admin/me").status_code, 401)

    def test_participant_cannot_use_admin_api(self):
        arun = self.login_member("arun@example.com")
        self.assertEqual(arun.get("/api/admin/teams").status_code, 401)

    def test_team_import_dry_run_and_commit(self):
        admin = self.login_staff()
        csv_bytes = (
            b"Team Name,Member Name,Email,Phone,Role,College\n"
            b"Rocket,Ravi,ravi@example.com,9876500001,Lead,KAHE\n"
            b"Rocket,Ramya,ramya@example.com,9876500002,Member,KAHE\n"
            b"Solo,Sam,sam@example.com,9876500003,,PSG\n"
        )
        r = admin.post("/api/admin/teams/import", {"file": SimpleUploadedFile("t.csv", csv_bytes), "dry_run": "1"})
        self.assertEqual(r.json()["teams"], 2, r.content)
        self.assertEqual(Team.objects.count(), 1)
        r = admin.post("/api/admin/teams/import", {"file": SimpleUploadedFile("t.csv", csv_bytes)})
        self.assertTrue(r.json()["committed"])
        rocket = Team.objects.get(name="Rocket")
        self.assertEqual(rocket.members.get(is_leader=True).name, "Ravi")
        self.assertTrue(Member.objects.get(email="sam@example.com").is_leader)
        # Re-importing the same file is refused (duplicates), nothing written.
        r = admin.post("/api/admin/teams/import", {"file": SimpleUploadedFile("t.csv", csv_bytes)})
        self.assertEqual(r.status_code, 422)

    def test_delete_paid_team_needs_admin_and_typed_code(self):
        url = f"/api/admin/teams/{self.team.id}"
        Member.objects.filter(pk=self.lead.pk).update(payment_status="verified")
        EntryPass.objects.create(member=self.lead)
        StaffProfile.objects.create(user=self.vol, permissions=["teams_view", "teams_edit"])
        coord = self.login_staff("gate1", "another-long-password-123")
        self.assertEqual(self.post(coord, url, {"confirm": "HS3-T001"}, method="delete").status_code, 403)
        admin = self.login_staff()
        self.assertEqual(admin.delete(url).status_code, 409)
        self.assertEqual(self.post(admin, url, {"confirm": "HS3-T002"}, method="delete").status_code, 409)
        self.assertTrue(Team.objects.exists())
        self.assertEqual(self.post(admin, url, {"confirm": "hs3-t001"}, method="delete").status_code, 200)
        self.assertFalse(Team.objects.exists() or Member.objects.exists() or EntryPass.objects.exists())
        unpaid = Team.objects.create(code="HS3-T009", name="Unpaid")
        self.assertEqual(coord.delete(f"/api/admin/teams/{unpaid.id}").status_code, 200)

    def test_export_is_csv_injection_safe(self):
        self.lead.name = "=HYPERLINK(1)"
        self.lead.save()
        admin = self.login_staff()
        body = admin.get("/api/admin/export/members.csv").content.decode("utf-8")
        self.assertIn("'=HYPERLINK(1)", body)

    def test_record_payment_for_member(self):
        admin = self.login_staff()
        r = self.post(admin, f"/api/admin/members/{self.m2.id}/record-payment", {"transaction_id": "pay_CASH12345678"})
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(Member.objects.get(pk=self.m2.pk).payment_status, "verified")

    def test_stats_and_config(self):
        admin = self.login_staff()
        self.assertEqual(admin.get("/api/admin/stats").json()["members"]["total"], 2)
        r = self.post(admin, "/api/admin/config", {"payment_link": "http://evil.example.com"}, "patch")
        self.assertEqual(r.status_code, 400)
        r = self.post(admin, "/api/admin/config", {"payment_deadline": "2026-12-20T23:59", "announcement": "Hi"}, "patch")
        self.assertEqual(r.status_code, 200, r.content)


class CoordinatorAndRulesTests(Base):
    def make_coordinator(self, perms):
        admin = self.login_staff()
        r = self.post(admin, "/api/admin/staff", {"username": "coord1", "display_name": "Coord", "password": "coordinator-pass-123", "permissions": perms})
        self.assertEqual(r.status_code, 201, r.content)
        return admin, self.login_staff("coord1", "coordinator-pass-123")

    def test_payment_only_coordinator(self):
        arun = self.login_member("arun@example.com")
        self.post(arun, "/api/me/payment", {**PAYER, "transaction_id": "pay_COORD1234567"})
        admin, coord = self.make_coordinator(["payments"])
        me = coord.get("/api/admin/me").json()["user"]
        self.assertEqual(me["role"], "coordinator")
        self.assertEqual(me["permissions"], ["payments"])
        sub = PaymentSubmission.objects.get(member=self.lead)
        self.assertEqual(self.post(coord, f"/api/admin/payments/{sub.id}/verify").status_code, 200)
        # Can't undo, edit teams, change settings, manage staff, or see stats.
        self.assertEqual(self.post(coord, f"/api/admin/payments/{sub.id}/reopen").status_code, 403)
        self.assertEqual(self.post(coord, f"/api/admin/members/{self.m2.id}", {"name": "X", "email": "x@example.com"}, "patch").status_code, 403)
        self.assertEqual(self.post(coord, "/api/admin/config", {"results_published": False}, "patch").status_code, 403)
        self.assertEqual(coord.get("/api/admin/staff").status_code, 403)
        self.assertEqual(coord.get("/api/admin/stats").status_code, 403)
        self.assertEqual(coord.get("/api/admin/teams").status_code, 403)

    def test_admin_changes_permissions_and_logs_coordinator_out(self):
        admin, coord = self.make_coordinator(["checkin"])
        uid = get_user_model().objects.get(username="coord1").id
        r = self.post(admin, f"/api/admin/staff/{uid}", {"permissions": ["teams_view", "overview"]}, "patch")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(coord.get("/api/admin/me").status_code, 401)  # session ended
        coord = self.login_staff("coord1", "coordinator-pass-123")
        self.assertEqual(coord.get("/api/admin/teams").status_code, 200)
        self.assertEqual(self.post(admin, f"/api/admin/staff/{uid}", {"active": False}, "patch").status_code, 200)
        r = self.post(self.c(), "/api/admin/login", {"username": "coord1", "password": "coordinator-pass-123"})
        self.assertEqual(r.status_code, 401)
        # Admin accounts can't be edited from the console; weak passwords refused.
        self.assertEqual(self.post(admin, f"/api/admin/staff/{self.admin.id}", {"active": False}, "patch").status_code, 403)
        r = self.post(admin, "/api/admin/staff", {"username": "weak", "password": "123", "permissions": ["checkin"]})
        self.assertEqual(r.status_code, 400)

    def test_login_any_time_but_only_shortlisted(self):
        cfg = SiteConfig.load()
        cfg.results_published = False
        cfg.save()
        self.login_member("arun@example.com")  # results not published: login works anyway
        wait = Team.objects.create(code="HS3-T009", name="Waiters", status=Team.Status.WAITLIST)
        Member.objects.create(team=wait, name="Wait Person", email="wait@example.com", is_leader=True)
        r = self.post(self.c(), "/api/auth/login", {"email": "wait@example.com", "password": PASSWORD})
        self.assertEqual(r.status_code, 400)
        # A logged-in member is logged out when the team is moved off the shortlist.
        arun = self.login_member("arun@example.com")
        self.team.status = Team.Status.WAITLIST
        self.team.save()
        self.assertEqual(arun.get("/api/me").status_code, 401)

    def test_admin_can_close_team_changes(self):
        cfg = SiteConfig.objects.get(pk=1)
        cfg.team_edits_open = False
        cfg.save()
        arun = self.login_member("arun@example.com")
        r = self.post(arun, f"/api/me/team/members/{self.m2.id}", {"name": "New", "email": "new@example.com", "phone": "9000000000"}, "patch")
        self.assertEqual(r.status_code, 403)

    def test_single_shortlist_team(self):
        admin = self.login_staff()
        url = "/api/admin/teams"
        Team.objects.create(code="WAIT-1", name="Waiting Team", status=Team.Status.WAITLIST)
        body = {"announcement": True, "code": "007", "name": "Fast Track", "college": "KAHE"}
        self.assertEqual(self.post(admin, url, {**body, "college": ""}).status_code, 400)
        created = self.post(admin, url, body)
        self.assertEqual(created.status_code, 201, created.content)
        self.assertEqual(self.post(admin, url, body).status_code, 409)
        preview = admin.get("/api/admin/results/preview").json()["shortlisted"]
        self.assertEqual(preview[-1], {"code": "007", "name": "Fast Track", "college": "KAHE"})
        self.assertIn(self.team.code, [row["code"] for row in preview])
        self.assertIn("WAIT-1", [row["code"] for row in admin.get("/api/admin/results/preview").json()["waitlist"]])
        team_id = created.json()["team"]["id"]
        self.assertEqual(self.post(admin, f"{url}/{team_id}", {}, "delete").status_code, 200)
        self.assertEqual(admin.get("/api/admin/results/preview").json()["shortlisted"], preview[:-1])

    def test_result_sheet_in_upload_order(self):
        from io import BytesIO
        from openpyxl import load_workbook

        admin = self.login_staff()
        response = admin.get("/api/admin/teams/template.xlsx?results=1")
        book = load_workbook(BytesIO(response.content))
        sheet = book.active
        self.assertEqual([c.value for c in sheet[1]], ["Team ID", "Team Name", "College Name"])
        self.assertIsNone(sheet["A2"].value)
        for row, code in enumerate(["Z-9", "001"], 2):
            sheet.cell(row, 1, code)
            sheet.cell(row, 2, "Team " + code)
            sheet.cell(row, 3, "College " + code)
        stream = BytesIO()
        book.save(stream)
        for dry in ("1", "0"):
            upload = SimpleUploadedFile("results.xlsx", stream.getvalue())
            r = admin.post("/api/admin/teams/import", {"file": upload, "results": "1", "dry_run": dry})
            self.assertEqual(r.json()["committed"], dry == "0", r.content)
        teams = admin.get("/api/admin/results/preview").json()["shortlisted"]
        self.assertEqual([t["code"] for t in teams], ["Z-9", "001"])
        self.assertEqual(teams[1]["college"], "College 001")
        self.assertFalse(Member.objects.filter(team__code="001").exists())
        bad = SimpleUploadedFile("invalid.csv", b"Team ID,Team Name,College Name\n001,Team 001,\n")
        self.assertEqual(admin.post("/api/admin/teams/import", {"file": bad, "results": "1"}).status_code, 422)
        self.assertEqual(admin.get("/api/admin/results/preview").json()["shortlisted"], teams)
        members = load_workbook(BytesIO(admin.get("/api/admin/teams/template.xlsx").content))
        for row in [2, 3]:
            self.assertEqual(members.active.cell(row, 1).value, teams[row-2]["code"])
            members.active.cell(row, 4, "Team Leader")
            members.active.cell(row, 5, f"leader{row}@example.com")
            members.active.cell(row, 6, f"987654321{row}")
        stream = BytesIO()
        members.save(stream)
        r = admin.post("/api/admin/teams/import", {"file": SimpleUploadedFile("members.xlsx", stream.getvalue())})
        self.assertTrue(r.json()["committed"], r.content)
        self.assertEqual(Member.objects.get(team__code="001").college, "College 001")
        self.assertEqual(admin.get("/api/admin/results/preview").json()["shortlisted"], teams)

    def test_template_and_wide_import(self):
        admin = self.login_staff()
        r = admin.get("/api/admin/teams/template.xlsx")
        self.assertEqual(r.status_code, 200)
        ids = SimpleUploadedFile("teams.csv", b"Team ID,Team Name\n007,Seven Stars\n")
        result = admin.post("/api/admin/teams/import", {"file": ids})
        self.assertTrue(result.json()["committed"], result.content)
        self.assertTrue(Team.objects.filter(code="007", name="Seven Stars").exists())
        # The template itself (with its example rows) imports cleanly.
        up = SimpleUploadedFile("template.xlsx", r.content)
        r = admin.post("/api/admin/teams/import", {"file": up, "dry_run": "1"})
        self.assertEqual(r.json()["teams"], 3, r.content)
        csv_bytes = (
            b"Team Name,College,Track,Team Status,Lead Name,Lead Email,Lead Phone,Member 2 Name,Member 2 Email,Member 2 Phone\n"
            b"Rocket,KAHE,AgroTech,,Ravi,ravi@example.com,9876500001,Ramya,ramya@example.com,9876500002\n"
            b"Waity,PSG,,waitlist,Wanda,wanda@example.com,9876500003,,,\n"
        )
        r = admin.post("/api/admin/teams/import", {"file": SimpleUploadedFile("t.csv", csv_bytes)})
        self.assertTrue(r.json()["committed"], r.content)
        ravi = Member.objects.get(email="ravi@example.com")
        self.assertTrue(ravi.is_leader)
        self.assertEqual(ravi.college, "KAHE")
        self.assertEqual(Member.objects.get(email="ramya@example.com").college, "KAHE")
        self.assertEqual(Team.objects.get(name="Waity").status, "waitlist")

    def test_medical_note_private(self):
        arun = self.login_member("arun@example.com")
        r = self.post(arun, "/api/me/medical", {"note": "Asthma, carries inhaler"})
        self.assertEqual(r.json()["me"]["medical_note"], "Asthma, carries inhaler")
        admin, coord = self.make_coordinator(["teams_view"])
        self.assertEqual(coord.get("/api/admin/medical").status_code, 403)
        self.assertNotIn("Asthma", coord.get("/api/admin/teams").content.decode())
        notes = admin.get("/api/admin/medical").json()["notes"]
        self.assertEqual(notes[0]["note"], "Asthma, carries inhaler")
        self.assertNotIn("Asthma", json.dumps([e["detail"] for e in admin.get("/api/admin/audit").json()["entries"]]))


@override_settings(HS_ADMIN_EMAILS=["boss@example.com", "chief@example.com"])
class AdminLoginTests(Base):
    URL = "/api/admin/login/email"

    def test_admin_email_and_password_logs_in_as_admin(self):
        client = self.c()
        r = self.post(client, self.URL, {"email": "Boss@Example.com", "password": ADMIN_PASSWORD})
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()["user"]["role"], "admin")
        self.assertEqual(client.get("/api/admin/me").status_code, 200)

    def test_wrong_email_or_password_refused_with_same_answer(self):
        client = self.c()
        other = self.post(client, self.URL, {"email": "arun@example.com", "password": ADMIN_PASSWORD})
        wrong = self.post(client, self.URL, {"email": "boss@example.com", "password": PASSWORD})
        self.assertEqual((other.status_code, wrong.status_code), (400, 400))
        self.assertEqual(other.json(), wrong.json())
        self.assertEqual(client.get("/api/admin/me").status_code, 401)

    def test_repeated_failures_lock(self):
        client = self.c()
        for _ in range(6):
            self.assertEqual(self.post(client, self.URL, {"email": "boss@example.com", "password": "nope"}).status_code, 400)
        self.assertEqual(self.post(client, self.URL, {"email": "boss@example.com", "password": ADMIN_PASSWORD}).status_code, 429)

    def test_unset_password_never_logs_in(self):
        with self.settings(HS_ADMIN_PASSWORD=""):
            for pw in ("", " ", ADMIN_PASSWORD):
                self.assertEqual(self.post(self.c(), self.URL, {"email": "boss@example.com", "password": pw}).status_code, 400)

    def test_participant_login_cannot_open_console(self):
        Member.objects.create(team=self.team, name="Boss", email="boss@example.com", phone="9876511111")
        client = self.login_member("boss@example.com")
        self.assertEqual(client.get("/api/admin/me").status_code, 401)
        self.assertEqual(client.get("/api/admin/stats").status_code, 401)


class RevealTimeTests(Base):
    """Every team goes public together, at the admin's time; nothing leaks before it."""

    def set_config(self, **data):
        r = self.post(self.login_staff(), "/api/admin/config", data, "patch")
        self.assertEqual(r.status_code, 200, r.content)
        return r.json()["config"]

    def test_everything_hidden_before_reveal_time(self):
        Team.objects.create(code="HS3-T002", name="Null Pointers", status="waitlist")
        at = timezone.now() + timedelta(days=1)
        cfg = self.set_config(results_published=True, results_at=at.isoformat())
        self.assertFalse(cfg["results_live"])
        client = self.c()
        data = client.get("/api/results").json()
        self.assertEqual((data["published"], data["shortlisted"], data["waitlist"]), (False, [], []))
        self.assertEqual(datetime.fromisoformat(data["config"]["results_reveal_at"]), at)
        self.assertFalse(client.get("/api/results").json()["config"]["results_published"])
        # Shortlisted members can log in already, and that reveals nothing publicly.
        self.assertEqual(self.login_member("arun@example.com").get("/api/me").status_code, 200)
        # The admin preview still works, for testing.
        preview = self.login_staff().get("/api/admin/results/preview").json()
        self.assertEqual([t["name"] for t in preview["shortlisted"]], ["Viagra Coders"])
        self.assertEqual(client.get("/api/admin/results/preview").status_code, 401)

    def test_all_teams_appear_together_once_time_passes(self):
        names = "\n".join(f"Team {i}" for i in range(79))
        self.post(self.login_staff(), "/api/admin/teams/names", {"names": names})
        self.set_config(results_published=True, results_at=(timezone.now() - timedelta(seconds=1)).isoformat())
        self.assertEqual(len(self.c().get("/api/results").json()["shortlisted"]), 80)

    def test_publish_now_beats_a_future_default(self):
        with self.settings(HS_RESULTS_REVEAL_AT=timezone.now() + timedelta(days=1)):
            self.assertFalse(self.c().get("/api/results").json()["published"])
            self.assertTrue(self.set_config(results_published=True, results_at="now")["results_live"])
            self.assertTrue(self.c().get("/api/results").json()["published"])

    def test_bad_time_rejected(self):
        self.assertEqual(self.post(self.login_staff(), "/api/admin/config", {"results_at": "soon"}, "patch").status_code, 400)


class TeamNamesTests(Base):
    def test_paste_names_then_import_members(self):
        admin = self.login_staff()
        r = self.post(admin, "/api/admin/teams/names", {"names": "Byte Busters\n\n byte  busters \nViagra Coders\nNull Pointers"})
        self.assertEqual(r.json(), {"added": 2, "already_there": 2})
        code = Team.objects.get(name="Byte Busters").code
        csv = b"Team Name,Member Name,Email,Phone,Role\nByte Busters,Divya,divya@example.com,9876500003,Lead\n"
        r = admin.post("/api/admin/teams/import", {"file": SimpleUploadedFile("t.csv", csv)})
        self.assertEqual(r.status_code, 200, r.content)
        team = Team.objects.get(name="Byte Busters")
        self.assertEqual((team.code, team.members.count()), (code, 1))
        # A team that already has members still clashes.
        csv = csv.replace(b"divya@", b"other@")
        self.assertEqual(admin.post("/api/admin/teams/import", {"file": SimpleUploadedFile("t.csv", csv)}).status_code, 422)

    def test_needs_permission(self):
        self.assertEqual(self.post(self.login_staff("gate1", "another-long-password-123"), "/api/admin/teams/names", {"names": "X Y"}).status_code, 403)


class OldStayRequestTests(Base):
    def test_earlier_requests_stay_readable_but_nobody_can_send_new_ones(self):
        StayRequest.objects.create(team=self.team, requested_by=self.lead, men=2, arrive_at=datetime(2027, 2, 4, 12, tzinfo=dt_timezone.utc), phone="9876543210")
        self.assertEqual(self.post(self.login_member("arun@example.com"), "/api/me/stay", {}).status_code, 404)
        self.assertEqual(self.login_staff("gate1", "another-long-password-123").get("/api/admin/stay").status_code, 403)
        self.assertEqual(self.login_staff().get("/api/admin/stay").json()["requests"][0]["dates"], ["2027-02-04"])


class FirstRoundCertificateTests(Base):
    URL = "/api/certificates/first-round"
    ME = {"name": "Divya R", "team_name": "Null Squad", "rating": 4, "liked": "The tracks"}

    def setUp(self):
        super().setUp()
        EventConfig(first_round_open=True).save()

    def test_name_and_team_get_a_certificate_counted_once(self):
        me, admin = self.c(), self.login_staff()
        r = self.post(me, self.URL, self.ME)
        self.assertEqual(r.status_code, 200, r.content)
        code = r.json()["code"]
        self.assertEqual((r.json()["name"], r.json()["team_name"], r.json()["round"]), ("Divya R", "Null Squad", "first"))
        self.assertEqual(admin.get("/api/admin/first-round").json()["downloaded"], 0)  # only looked at so far
        again = self.post(me, self.URL, {"name": " divya  r ", "team_name": "NULL SQUAD", "rating": 5, "improve": "More time"})
        self.assertEqual(again.json()["code"], code)
        for _ in range(2):
            self.assertEqual(self.post(me, f"{self.URL}/{code}/downloaded").status_code, 200)
        data = admin.get("/api/admin/first-round").json()
        self.assertEqual((data["downloaded"], data["teams"], data["latest"][0]["name"]), (1, 1, "Divya R"))
        self.assertEqual((data["responses"], data["average"], data["latest"][0]["improve"]), (1, 5, "More time"))  # latest answer wins
        self.assertEqual(me.get(f"/api/certificates/{code}").json()["round"], "first")
        entries = admin.get("/api/admin/audit?q=certificate_generated").json()["entries"]
        self.assertEqual(len(entries), 2)  # repeats log events, downloads and verification do not
        self.assertEqual([e["detail"]["created"] for e in entries], [False, True])
        for entry in entries:
            self.assertEqual(entry["action"], "first_round_certificate_generated")
            self.assertEqual(entry["actor"], "anonymous")
            self.assertEqual(entry["target"], "Divya R / Null Squad")
            self.assertEqual(entry["detail"]["code"], code)
            self.assertEqual(entry["detail"]["round"], "first")
            self.assertTrue(entry["at"])
        self.assertEqual(len(admin.get("/api/admin/audit?q=Null%20Squad").json()["entries"]), 2)
        self.assertEqual(admin.delete(f"/api/admin/first-round/{data['latest'][0]['id']}").status_code, 200)
        self.assertEqual(me.get(f"/api/certificates/{code}").status_code, 404)

    def test_needs_both_names_and_open_downloads(self):
        for bad in ({**self.ME, "name": ""}, {**self.ME, "team_name": ""}, {**self.ME, "rating": 0}, {**self.ME, "rating": 6}, {}):
            self.assertEqual(self.post(self.c(), self.URL, bad).status_code, 400)
        admin, gate = self.login_staff(), self.login_staff("gate1", "another-long-password-123")
        self.assertEqual(self.post(gate, "/api/admin/event", {"first_round_open": False}, method="patch").status_code, 403)
        r = self.post(admin, "/api/admin/event", {"first_round_open": False}, method="patch")
        self.assertIs(r.json()["first_round_open"], False)
        self.assertEqual(self.post(self.c(), self.URL, self.ME).status_code, 403)
        self.assertEqual(FirstRoundCertificate.objects.count(), 0)
        self.assertEqual(admin.get("/api/admin/audit?q=certificate_generated").json()["entries"], [])
        SiteConfig.objects.update(results_published=False)  # the switch doesn't depend on the results
        self.post(admin, "/api/admin/event", {"first_round_open": True}, method="patch")
        self.assertIs(admin.get("/api/admin/first-round").json()["open"], True)
        self.assertEqual(self.post(self.c(), self.URL, self.ME).status_code, 200)

    def test_staff_only(self):
        self.assertEqual(self.c().get("/api/admin/first-round").status_code, 401)
        self.assertEqual(self.login_staff("gate1", "another-long-password-123").get("/api/admin/first-round").status_code, 403)


class EventDayTests(Base):
    def setUp(self):
        super().setUp()
        self.entry = EntryPass.objects.create(member=self.lead)

    def check_in(self):
        self.entry.checked_in_at = timezone.now()
        self.entry.save()

    def test_one_plate_per_meal(self):
        admin = self.login_staff()
        scan = lambda meal: self.post(admin, "/api/admin/meals/scan", {"code": self.entry.code, "meal": meal})
        self.assertEqual(scan("Day 1 Lunch").json()["result"], "blocked")  # not through the gate yet
        self.check_in()
        self.assertEqual(scan("Day 1 Lunch").json()["result"], "served")
        self.assertEqual(scan("Day 1 Lunch").json()["result"], "already")
        self.assertEqual(scan("Day 1 Dinner").json()["result"], "served")
        self.assertEqual(scan("Midnight Feast").status_code, 409)
        self.assertEqual(admin.get("/api/admin/meals").json()["meals"][0]["served"], 1)
        self.assertEqual(self.login_staff("gate1", "another-long-password-123").get("/api/admin/meals").status_code, 403)
        for _ in range(3):
            self.assertEqual(scan("Tea & coffee").json()["result"], "served")  # unlimited
        self.assertTrue(admin.get("/api/admin/meals").json()["meals"][-1]["unlimited"])
        # A served meal can't disappear from the list
        self.assertEqual(self.post(admin, "/api/admin/event", {"meals": ["Day 1 Dinner"]}, method="patch").status_code, 409)
        self.assertEqual(self.post(admin, "/api/admin/event", {"meals": ["Day 1 Lunch", "Day 1 Dinner", "Tea"]}, method="patch").status_code, 200)

    def test_certificate_needs_event_checkin_and_feedback(self):
        me = self.login_member("arun@example.com")
        self.assertEqual(me.get("/api/me/certificate").status_code, 403)
        cfg = EventConfig.load()
        cfg.certificates_open = True
        cfg.save()
        self.assertEqual(self.post(me, "/api/me/feedback", {"rating": 5}).status_code, 403)
        self.check_in()
        self.assertEqual(me.get("/api/me/certificate").status_code, 403)  # feedback first
        admin = self.login_staff()
        self.assertEqual(admin.get("/api/admin/audit?q=certificate_generated").json()["entries"], [])
        self.assertEqual(self.post(me, "/api/me/feedback", {"rating": 9}).status_code, 400)
        self.assertEqual(self.post(me, "/api/me/feedback", {"rating": 5, "liked": "Mentors"}).status_code, 200)
        cert = me.get("/api/me/certificate").json()
        self.assertEqual(cert["code"], me.get("/api/me/certificate").json()["code"])
        self.assertNotEqual(cert["code"], self.entry.code)
        public = self.c().get(f"/api/certificates/{cert['code']}").json()
        self.assertEqual(public["name"], "Arun Kumar")
        self.assertNotIn("email", public)
        self.assertEqual(self.c().get("/api/certificates/HS3C-NOPE").status_code, 404)
        entries = admin.get("/api/admin/audit?q=certificate_generated").json()["entries"]
        self.assertEqual(len(entries), 2)
        self.assertEqual([e["detail"]["created"] for e in entries], [False, True])
        for entry in entries:
            self.assertEqual(entry["action"], "certificate_generated")
            self.assertEqual(entry["actor"], "member:arun@example.com")
            self.assertEqual(entry["target"], "arun@example.com")
            self.assertEqual(entry["detail"]["code"], cert["code"])
            self.assertEqual(entry["detail"]["name"], self.lead.name)
            self.assertEqual(entry["detail"]["team_name"], self.team.name)
            self.assertEqual(entry["detail"]["round"], "final")
        self.assertEqual(me.get("/api/admin/audit").status_code, 401)
        self.assertEqual(self.login_staff("gate1", "another-long-password-123").get("/api/admin/audit").status_code, 403)
        self.assertEqual(self.login_staff().get("/api/admin/feedback").json()["average"], 5)

    def test_backup_and_speed_are_admin_only(self):
        admin, vol = self.login_staff(), self.login_staff("gate1", "another-long-password-123")
        r = admin.get("/api/admin/backup.json")
        self.assertIn("arun@example.com", r.content.decode())
        self.assertNotIn("password", r.content.decode())
        self.assertIn("database_ms", admin.get("/api/admin/speed").json())
        for url in ("/api/admin/backup.json", "/api/admin/speed", "/api/admin/event"):
            self.assertEqual(vol.get(url).status_code, 403)


@override_settings(HS_ALERT_EMAILS=["ops@example.com"])
class AlertTests(Base):
    def test_crash_emails_once_without_form_data(self):
        client = Client(raise_request_exception=False, **H)
        with patch("portal.views_participant.clean_email", side_effect=RuntimeError("secret-detail")):
            for _ in range(2):
                self.assertEqual(self.post(client, "/api/auth/login", {"email": "a@b.co", "password": PASSWORD}).status_code, 500)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("/api/auth/login", mail.outbox[0].body)
        for secret in (PASSWORD, "secret-detail", "a@b.co"):
            self.assertNotIn(secret, mail.outbox[0].body)
        self.c().get("/api/me")  # a plain 401 is not an alert
        self.assertEqual(len(mail.outbox), 1)


class SessionTests(Base):
    def test_session_call_never_touches_the_database(self):
        with self.assertNumQueries(0):
            r = self.c().get("/api/session")
        self.assertIn("hs_csrf", r.cookies)


class ClearParticipantsTests(Base):
    def test_needs_yes_keeps_staff_and_can_be_restored(self):
        EntryPass.objects.create(member=self.lead, checked_in_at=timezone.now(), checked_in_by=self.admin)
        PaymentSubmission.objects.create(member=self.lead, transaction_id="pay_ABC1234567", amount_inr=300)
        with TemporaryDirectory() as tmp, override_settings(BASE_DIR=Path(tmp)):
            call_command("clear_participants", stdout=StringIO())
            self.assertEqual(Member.objects.count(), 2)  # dry run
            call_command("clear_participants", "--yes", stdout=StringIO())
            self.assertFalse(Team.objects.exists() or Member.objects.exists() or PaymentSubmission.objects.exists() or EntryPass.objects.exists())
            self.assertEqual(get_user_model().objects.count(), 2)
            self.assertTrue(SiteConfig.load().payments_open)
            call_command("loaddata", str(next(Path(tmp, "backups").glob("*.json"))), stdout=StringIO())
        self.assertEqual(Member.objects.count(), 2)
        self.assertIsNotNone(EntryPass.objects.get().checked_in_at)

