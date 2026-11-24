"""Domain review of wave E, A4 and B1 (data): the existing AdminPolicy row takes the new prudent
defaults (``oil_edit_lock`` ``completion``, ``molenda_tank_required`` True) for each field nobody
chose: still at the old default and never in the fields of a ``policy.changed`` audit. A value an
administrator saved stays as it is. Data only.

Reverse: nothing to do (documented). After the change a ``completion`` or a True can no longer be
told apart from a choice; the reverse of 0071 only restores the old defaults for new rows.
"""

from django.db import migrations

# field, old default, new default
CHANGES = (
    ("oil_edit_lock", "delivery", "completion"),
    ("molenda_tank_required", False, True),
)


def apply_defaults(apps, schema_editor):
    AdminPolicy = apps.get_model("oilmill", "AdminPolicy")
    AuditEvent = apps.get_model("oilmill", "AuditEvent")
    policy = AdminPolicy.objects.filter(pk=1).first()
    if policy is None:
        return  # created later with the new db_default
    changed = []
    for field, old, new in CHANGES:
        chosen = AuditEvent.objects.filter(event_type="policy.changed", payload__fields__contains=[field]).exists()
        if getattr(policy, field) == old and not chosen:
            setattr(policy, field, new)
            changed.append(field)
    if changed:
        policy.save(update_fields=changed)


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0072_seed_sian_reg_days_no_broadband")]

    operations = [migrations.RunPython(apply_defaults, migrations.RunPython.noop)]
