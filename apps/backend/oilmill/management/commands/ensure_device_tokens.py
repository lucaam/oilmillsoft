import os

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from oilmill.device_auth import issue_device_token
from oilmill.models import DeviceToken
from oilmill.permissions import PLANT_SCOPE
from oilmill.services.audit import record as audit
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
}
# Devices whose endpoint does not exist yet: never issued (the dashboard would list them as silent
# forever), and a token issued before is revoked. The plant gateway (WH-I, OPC-UA/Modbus, read only)
# waits for its ingest endpoint (views/plant.py has only the policy section).
DEFERRED_DEVICES = {
    "plant": ("OILMILL_PLANT_DEVICE_TOKEN", [], [PLANT_SCOPE]),
}


def _revoke(name, reason):
    """No key configured: the device's token stops working. Its key is wiped (an empty prefix and
    hash never match a key) and it shows as off in the dashboard. A key set again re-enables it;
    a token switched off from the Django admin keeps its key and stays off."""
    with transaction.atomic():
        token = DeviceToken.objects.select_for_update().filter(name=name).first()
        if token is None or (not token.is_active and not token.key_hash):
            return False
        DeviceToken.objects.filter(pk=token.pk).update(is_active=False, key_prefix="", key_hash="")
        audit("device.deactivated", {"device": name, "reason": reason}, actor=None, target=token)
    return True


def _issue(name, key, sources, scopes):
    with transaction.atomic():
        before = DeviceToken.objects.select_for_update().filter(name=name).first()
        revoked_by_variable = before is not None and not before.is_active and not before.key_hash
        token = issue_device_token(name, key, allowed_sources=sources, scopes=scopes)
        if revoked_by_variable:
            DeviceToken.objects.filter(pk=token.pk).update(is_active=True)
            audit("device.activated", {"device": name, "reason": "variable_set"}, actor=None, target=token)


class Command(BaseCommand):
    help = (
        "Create/update the device tokens of the scale reader, the forklift daemon and the temperature "
        "probes from OILMILL_SCALE_DEVICE_TOKEN / OILMILL_FORKLIFT_DEVICE_TOKEN / "
        "OILMILL_TEMPERATURE_DEVICE_TOKEN (idempotent, run at startup). "
        "A device whose variable is empty or unset is revoked."
    )

    def handle(self, *args, **options):
        for name, (env_var, sources, scopes) in DEVICES.items():
            key = os.getenv(env_var, "").strip()
            if not key:
                if _revoke(name, "variable_empty"):
                    self.stdout.write(self.style.WARNING(f"{env_var} empty: device '{name}' revoked"))
                else:
                    self.stdout.write(f"{env_var} empty: device '{name}' off")
                continue
            if key in DEVELOPMENT_KEYS and not settings.DEBUG:
                raise CommandError(f"{env_var} is the public development key: set a real key when OILMILL_DEBUG is off.")
            try:
                _issue(name, key, sources, scopes)
            except ValueError as exc:
                raise CommandError(f"{env_var}: {exc}") from exc
            self.stdout.write(self.style.SUCCESS(f"Device token '{name}' ready"))
        for name in DEFERRED_DEVICES:
            if _revoke(name, "device_not_available"):
                self.stdout.write(self.style.WARNING(f"device '{name}' revoked: its endpoint does not exist yet"))
