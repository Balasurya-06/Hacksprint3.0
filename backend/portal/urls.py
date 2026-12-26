from django.urls import path

from . import views_admin as a
from . import views_common as c
from . import views_event as e
from . import views_participant as p

urlpatterns = [
    # Public
    path("health", c.health),
    path("session", c.session_init),
    path("results", c.results),
    # The website's server only (never reachable from a browser)
    path("internal/mail", c.mail_worker),
    # Participants
    path("auth/login", p.login),
    path("auth/logout", p.logout),
    path("me", p.me),
    path("me/payment", p.submit_txn),
    path("me/pass", p.my_pass),
    path("me/medical", p.update_medical),
    path("me/team/members", p.add_member),
    path("me/team/members/<int:member_id>", p.change_member),
    # Organisers
    path("me/after", e.my_after),
    path("me/feedback", e.send_feedback),
    path("me/certificate", e.my_certificate),
    path("certificates/first-round", e.first_round_certificate),
    path("certificates/first-round/<str:code>/downloaded", e.first_round_downloaded),
    path("certificates/<str:code>", e.verify_certificate),
    path("admin/login", a.staff_login),
    path("admin/login/email", a.admin_email_login),
    path("admin/logout", a.staff_logout),
    path("admin/me", a.staff_me),
    path("admin/stats", a.stats),
    path("admin/results/preview", a.results_preview),
    path("admin/teams", a.teams),
    path("admin/teams/import", a.import_teams),
    path("admin/teams/names", a.add_team_names),
    path("admin/teams/template.xlsx", a.team_template),
    path("admin/teams/<int:team_id>", a.team_detail),
    path("admin/teams/<int:team_id>/members", a.team_add_member),
    path("admin/members/<int:member_id>", a.member_detail),
    path("admin/members/<int:member_id>/record-payment", a.member_record_payment),
    path("admin/mail", a.mail_status),
    path("admin/invites", a.send_invite_emails),
    path("admin/payments", a.payments),
    path("admin/payments/verify-exact", a.verify_exact_matches),
    path("admin/payments/<int:sub_id>/<str:action>", a.payment_action),
    path("admin/receipts", a.receipts),
    path("admin/receipts/import", a.import_receipts),
    path("admin/receipts/<int:receipt_id>", a.receipt_detail),
    path("admin/checkin", a.checkin),
    path("admin/config", a.config),
    path("admin/export/members.csv", a.export_members),
    path("admin/audit", a.audit_log),
    path("admin/medical", a.medical_notes),
    path("admin/stay", e.stay_list),
    path("admin/meals", e.meals),
    path("admin/meals/scan", e.meal_scan),
    path("admin/feedback", e.feedback_list),
    path("admin/first-round", e.first_round_list),
    path("admin/first-round/<int:cert_id>", e.first_round_detail),
    path("admin/event", e.event_config),
    path("admin/backup.json", e.backup),
    path("admin/speed", e.speed),
    path("admin/staff", a.staff),
    path("admin/staff/<int:user_id>", a.staff_detail),
]
