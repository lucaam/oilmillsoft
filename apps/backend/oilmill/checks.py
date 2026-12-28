"""System checks of the deployment's configuration (``manage.py check``, run at every start)."""

from django.conf import settings
from django.core.checks import Warning, register

EXAMPLE_DOMAINS = ("example.com", "example.it")


@register()
def vapid_configuration(app_configs, **kwargs):
    """Web push needs both VAPID keys, and a real contact in ``OILMILL_VAPID_SUBJECT``: Apple
    refuses the pushes of an example domain. Nothing to say while push is off on purpose (no key,
    or ``OILMILL_OUTBOUND_MESSAGES_ENABLED=false``, which drops the private key)."""
    from .push_notifications import _vapid, vapid_public_key

    private_key, subject = _vapid()
    public_key = vapid_public_key()
    if not settings.OUTBOUND_MESSAGES_ENABLED or not (public_key or private_key):
        return []
    warnings = []
    if not (public_key and private_key):
        warnings.append(Warning(
            "Only one of OILMILL_VAPID_PUBLIC_KEY and OILMILL_VAPID_PRIVATE_KEY is set: web push stays off.",
            hint="Set both, from the same `manage.py generate_vapid_keys`.",
            id="oilmill.W001",
        ))
    if any(domain in subject.lower() for domain in EXAMPLE_DOMAINS):
        warnings.append(Warning(
            f"OILMILL_VAPID_SUBJECT is {subject!r}: Apple's push service refuses an example domain.",
            hint="Set it to the mill's contact, e.g. mailto:info@<mill domain> or https://<mill domain>.",
            id="oilmill.W002",
        ))
    return warnings
