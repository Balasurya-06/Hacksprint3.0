from django.urls import path

from . import views_admin as a
from . import views_common as c
from . import views_participant as p

urlpatterns = [
    # Public
    path("health", c.health),
    path("session", c.session_init),
    path("results", c.results),
    path("results/check", c.results_check),
    # Participants
    path("auth/request-code", p.request_code),
    path("auth/verify-code", p.verify_code),
    path("auth/logout", p.logout),
    path("me", p.me),
    path("me/payment", p.submit_txn),
    path("me/pass", p.my_pass),
    path("me/medical", p.update_medical),
    path("me/team/members", p.add_member),
    path("me/team/members/<int:member_id>", p.change_member),
    # Organisers
    path("admin/login", a.staff_login),
    path("admin/login/request-code", a.staff_request_code),
    path("admin/login/verify-code", a.staff_verify_code),
    path("admin/logout", a.staff_logout),
    path("admin/me", a.staff_me),
    path("admin/stats", a.stats),
    path("admin/results/preview", a.results_preview),
    path("admin/teams", a.teams),
    path("admin/teams/import", a.import_teams),
    path("admin/teams/template.xlsx", a.team_template),
    path("admin/teams/<int:team_id>", a.team_detail),
    path("admin/teams/<int:team_id>/members", a.team_add_member),
    path("admin/members/<int:member_id>", a.member_detail),
    path("admin/members/<int:member_id>/record-payment", a.member_record_payment),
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
    path("admin/staff", a.staff),
    path("admin/staff/<int:user_id>", a.staff_detail),
]
