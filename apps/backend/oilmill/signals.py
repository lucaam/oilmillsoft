from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.db.models.signals import post_save
from django.dispatch import receiver

from .models import AuditEvent, Customer


@receiver(post_save, sender=Customer)
def broadcast_customer_created(sender, instance: Customer, created: bool, **kwargs):
    if not created:
        return

    payload = {
        "event": "customer.created",
        "id": instance.id,
        "customer_number": instance.customer_number,
        "full_name": instance.full_name,
        "created_at": instance.created_at.isoformat(),
    }

    AuditEvent.objects.create(event_type="customer.created", payload=payload)

    layer = get_channel_layer()
    async_to_sync(layer.group_send)(
        "customers",
        {"type": "customer_event", "payload": payload},
    )
