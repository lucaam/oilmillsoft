import json

from channels.generic.websocket import AsyncWebsocketConsumer


class CustomerEventsConsumer(AsyncWebsocketConsumer):
    group_name = "customers"

    async def connect(self):
        await self.channel_layer.group_add(self.group_name, self.channel_name)
        await self.accept()

    async def disconnect(self, close_code):
        await self.channel_layer.group_discard(self.group_name, self.channel_name)

    async def event_message(self, event):
        payload = event.get("payload", {})
        actor_id = payload.get("actor_id")

        user = self.scope.get("user")
        if actor_id and user and getattr(user, "is_authenticated", False) and user.id == actor_id:
            # Don't send the notification to the user that caused the event
            return

        await self.send(text_data=json.dumps(payload))


class OperationsEventsConsumer(CustomerEventsConsumer):
    group_name = "operations"
