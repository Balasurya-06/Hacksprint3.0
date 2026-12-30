"""Emergency back-office (only mounted when ENABLE_DJANGO_ADMIN=true)."""

from django.contrib import admin

from .models import AuditLog, CollegeReceipt, EntryPass, Member, PaymentSubmission, SiteConfig, Team


class MemberInline(admin.TabularInline):
    model = Member
    extra = 0
    fields = ("name", "email", "phone", "is_leader", "payment_status")


@admin.register(Team)
class TeamAdmin(admin.ModelAdmin):
    list_display = ("code", "name", "status", "track")
    list_filter = ("status",)
    search_fields = ("code", "name", "members__email")
    inlines = [MemberInline]


@admin.register(Member)
class MemberAdmin(admin.ModelAdmin):
    exclude = ("password_hash",)
    list_display = ("name", "email", "team", "is_leader", "payment_status")
    list_filter = ("payment_status", "is_leader")
    search_fields = ("name", "email", "phone", "team__code", "team__name")


@admin.register(PaymentSubmission)
class PaymentSubmissionAdmin(admin.ModelAdmin):
    list_display = ("transaction_id", "member", "status", "created_at", "reviewed_by")
    list_filter = ("status",)
    search_fields = ("transaction_id", "member__email", "member__name")


@admin.register(CollegeReceipt)
class CollegeReceiptAdmin(admin.ModelAdmin):
    list_display = ("payment_id", "amount_inr", "status", "email", "phone", "imported_at")
    search_fields = ("payment_id", "email", "phone", "payer_name")


@admin.register(EntryPass)
class EntryPassAdmin(admin.ModelAdmin):
    list_display = ("code", "member", "issued_at", "checked_in_at")
    search_fields = ("code", "member__email", "member__name")


@admin.register(AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    list_display = ("created_at", "actor", "action", "target", "ip")
    search_fields = ("actor", "action", "target")

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


admin.site.register(SiteConfig)
