import os

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from oilmill.device_auth import issue_device_token
from oilmill.models import DeviceToken
from oilmill.permissions import PLANT_SCOPE
from oilmill.services.quality_cold import TEMPERATURE_SCOPE

# Public development defaults (docker-compose.yml): never valid with debug off.
DEVELOPMENT_KEYS = {"dev-scale-token-0123456789abcdef", "dev-forklift-token-0123456789abcdef",
                    "dev-temperature-token-0123456789abcdef", "dev-plant-token-0123456789abcdef"}

# name -> (env var holding the key, allowed Weighing.source values, scopes)
DEVICES = {
    "scale": ("OILMILL_SCALE_DEVICE_TOKEN", ["scale_device"], [DeviceToken.SCOPE_INGEST, DeviceToken.SCOPE_SCALE_CONFIG]),
    "forklift": ("OILMILL_FORKLIFT_DEVICE_TOKEN", ["forklift.log"], [DeviceToken.SCOPE_INGEST]),
    # wave G (WG-Q): the temperature probes of the millings, no weighing source
    "temperature": ("OILMILL_TEMPERATURE_DEVICE_TOKEN", [], [TEMPERATURE_SCOPE]),
    # wave H (H0-8, WH-I): the plant gateway (OPC-UA/Modbus, read only), no weighing source
    "plant": ("OILMILL_PLANT_DEVICE_TOKEN", [], [PLANT_SCOPE]),
}


class Command(BaseCommand):
    help = (
        "Create/update the device tokens of the scale reader, the forklift daemon, the temperature probes and "
        "the plant gateway from OILMILL_SCALE_DEVICE_TOKEN / OILMILL_FORKLIFT_DEVICE_TOKEN / "
        "OILMILL_TEMPERATURE_DEVICE_TOKEN / OILMILL_PLANT_DEVICE_TOKEN "
        "(idempotent, run at startup). "
        "Devices whose variable is unset are left untouched."
    )

    def handle(self, *args, **options):
        for name, (env_var, sources, scopes) in DEVICES.items():
            key = os.getenv(env_var, "").strip()
            if not key:
                self.stdout.write(f"{env_var} not set: device '{name}' unchanged")
                continue
            if key in DEVELOPMENT_KEYS and not settings.DEBUG:
                raise CommandError(f"{env_var} is the public development key: set a real key when OILMILL_DEBUG is off.")
            try:
                issue_device_token(name, key, allowed_sources=sources, scopes=scopes)
            except ValueError as exc:
                raise CommandError(f"{env_var}: {exc}") from exc
            self.stdout.write(self.style.SUCCESS(f"Device token '{name}' ready ({key[:8]}…)"))
