from django.contrib import admin

from .models import AuditEvent, Customer, MillingBatch, QueueTicket, Weighing


@admin.register(Customer)
class CustomerAdmin(admin.ModelAdmin):
    list_display = ("customer_number", "full_name", "phone", "tax_code", "created_at")
    search_fields = ("customer_number", "full_name", "phone", "tax_code")


@admin.register(QueueTicket)
class QueueTicketAdmin(admin.ModelAdmin):
    list_display = ("queue_number", "customer", "status", "olives_kg", "updated_at")
    list_filter = ("status",)
    search_fields = ("customer__full_name", "customer__customer_number")


@admin.register(MillingBatch)
class MillingBatchAdmin(admin.ModelAdmin):
    list_display = ("ticket", "started_at", "completed_at", "oil_liters")


@admin.register(AuditEvent)
class AuditEventAdmin(admin.ModelAdmin):
    list_display = ("event_type", "created_at")
    readonly_fields = ("event_type", "payload", "created_at")


@admin.register(Weighing)
class WeighingAdmin(admin.ModelAdmin):
    list_display = ("occurred_at", "customer", "net_kg", "tare_kg", "source", "movement_type")
    list_filter = ("source", "movement_type")
    search_fields = ("customer__customer_number", "source_ref")
