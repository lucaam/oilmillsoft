import os

from django.core.management.base import BaseCommand, CommandError

from oilmill.device_auth import issue_device_token
from oilmill.models import DeviceToken

# name -> (env var holding the key, allowed Weighing.source values, scopes)
DEVICES = {
    "scale": ("OILMILL_SCALE_DEVICE_TOKEN", ["scale_device"], [DeviceToken.SCOPE_INGEST, DeviceToken.SCOPE_SCALE_CONFIG]),
    "forklift": ("OILMILL_FORKLIFT_DEVICE_TOKEN", ["forklift.log"], [DeviceToken.SCOPE_INGEST]),
}


class Command(BaseCommand):
    help = (
        "Create/update the device tokens of the scale reader and the forklift daemon from "
        "OILMILL_SCALE_DEVICE_TOKEN / OILMILL_FORKLIFT_DEVICE_TOKEN (idempotent, run at startup). "
        "Devices whose variable is unset are left untouched."
    )

    def handle(self, *args, **options):
        for name, (env_var, sources, scopes) in DEVICES.items():
            key = os.getenv(env_var, "").strip()
            if not key:
                self.stdout.write(f"{env_var} not set: device '{name}' unchanged")
                continue
            try:
                issue_device_token(name, key, allowed_sources=sources, scopes=scopes)
            except ValueError as exc:
                raise CommandError(f"{env_var}: {exc}") from exc
            self.stdout.write(self.style.SUCCESS(f"Device token '{name}' ready ({key[:8]}…)"))
