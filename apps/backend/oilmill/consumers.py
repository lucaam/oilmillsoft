import json

from channels.generic.websocket import AsyncWebsocketConsumer


class CustomerEventsConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        await self.channel_layer.group_add("customers", self.channel_name)
        await self.accept()

    async def disconnect(self, close_code):
        await self.channel_layer.group_discard("customers", self.channel_name)

    async def customer_event(self, event):
        await self.send(text_data=json.dumps(event["payload"]))
