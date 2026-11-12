import json
import os

from .models import PushSubscription


def send_push_event(payload):
    private_key = os.getenv("OILMILL_VAPID_PRIVATE_KEY", "")
    subject = os.getenv("OILMILL_VAPID_SUBJECT", "mailto:admin@example.com")
    if not private_key:
        return

    try:
        from pywebpush import WebPushException, webpush
    except ImportError:
        return

    # Generic text only: pushes go through third-party push services and appear on lock
    # screens, so no names, tax codes or phone numbers (the app refetches the details).
    title = {
        "customer.created": "Nuovo cliente",
        "weighing.created": "Nuova pesata",
    }.get(payload.get("event"), "OilMill")
    code = payload.get("customer_number")
    body = f"Cliente {code}" if code else "Nuovo evento operativo"
    data = {"event": payload.get("event"), "id": payload.get("id")}
    actor_id = payload.get("actor_id")
    subscriptions = PushSubscription.objects.exclude(user_id=actor_id) if actor_id else PushSubscription.objects.all()

    for subscription in subscriptions.iterator():
        try:
            webpush(
                subscription_info={
                    "endpoint": subscription.endpoint,
                    "keys": {"p256dh": subscription.p256dh, "auth": subscription.auth},
                },
                data=json.dumps({"title": title, "body": body, "tag": payload.get("event", "oilmill"), "data": data}),
                vapid_private_key=private_key,
                vapid_claims={"sub": subject},
            )
        except WebPushException as error:
            response = getattr(error, "response", None)
            if response is not None and response.status_code in {404, 410}:
                subscription.delete()
        except Exception:
            continue
