from celery import shared_task

from .models import AuditEvent


@shared_task
def process_sian_outbox(record_id: int) -> None:
    AuditEvent.objects.create(
        event_type="sian.outbox.stub",
        payload={"record_id": record_id, "status": "queued"},
    )
