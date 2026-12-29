"""Report (and optionally remove) duplicate weighings.

Three kinds of duplicates exist:

- *same reference*: ``(source, source_ref)`` stored twice before the unique constraint was
  restored; migration 0045 renamed the extra copies to ``<ref>#dup-<id>``;
- *scale repeats*: the old scale reader created a weighing every few seconds while a load
  stayed on the platform (same scale and weight, seconds apart, different references);
- *same event, different reference*: one producer event under two references (e.g. a K54
  backup imported over weighings received with the old offset-based references).

``--resolve`` deletes only safe copies: not validated, not in a partita and (for the same
reference) with the same weight, time and customer as the record that is kept. Everything
else is listed as MANUAL.
"""

from datetime import timedelta

from django.core.management.base import BaseCommand
from django.db import transaction

from oilmill.models import Weighing
from oilmill.services.audit import record as audit

DUP_MARK = "#dup-"
MAX_REF = 120


def _original_of(copy):
    prefix, _, copy_id = copy.source_ref.rpartition(DUP_MARK)
    others = Weighing.objects.filter(source=copy.source).exclude(source_ref__contains=DUP_MARK)
    kept = others.filter(source_ref=prefix).first()
    if kept is None and len(prefix) == MAX_REF - len(DUP_MARK + copy_id):  # truncated by the rename
        kept = others.filter(source_ref__startswith=prefix).order_by("id").first()
    return kept


def reference_duplicates():
    """{kept: [copies]} for the copies renamed by migration 0045."""
    groups = {}
    for copy in Weighing.objects.filter(source_ref__contains=DUP_MARK).order_by("id"):
        kept = _original_of(copy)
        if kept is not None:
            groups.setdefault(kept, []).append(copy)
    return groups


def scale_repeats(window_seconds=60):
    """{kept: [copies]}: scale weighings repeating the previous one within the window."""
    groups = {}
    kept = last = None
    for weighing in Weighing.objects.filter(source="scale_device").order_by("occurred_at", "id"):
        repeat = (
            kept is not None
            and weighing.net_kg == kept.net_kg
            and weighing.customer_id == kept.customer_id
            and (weighing.raw or {}).get("scale_number") == (kept.raw or {}).get("scale_number")
            and weighing.occurred_at - last.occurred_at <= timedelta(seconds=window_seconds)
        )
        if repeat:
            groups.setdefault(kept, []).append(weighing)
        else:
            kept = weighing
        last = weighing
    return groups


LEGACY_K54_REFS = ("offset:", "line:")


def same_event_copies():
    """{kept: [copies]}: one K54 event stored under the old reference (byte offset or line)
    and the new content-based one (``k54:``), e.g. a backup imported after the upgrade.

    Only that pattern: identical manual deliveries (same customer, minute and weight) or
    day-precision import rows are distinct weighings and must never be merged."""
    from django.db.models import Count

    groups = {}
    keys = (
        Weighing.objects.filter(source="forklift.log")
        .values("occurred_at", "gross_kg", "net_kg", "customer_id")
        .annotate(n=Count("id"))
        .filter(n__gt=1)
    )
    for key in keys:
        event = {field: value for field, value in key.items() if field != "n"}
        rows = list(Weighing.objects.filter(source="forklift.log", **event).exclude(source_ref="").order_by("-is_validated", "queue_ticket_id", "id"))
        new_refs = [row for row in rows if row.source_ref.startswith("k54:")]
        old_refs = [row for row in rows if row.source_ref.startswith(LEGACY_K54_REFS)]
        if len(new_refs) != 1 or not old_refs or len(new_refs) + len(old_refs) != len(rows):
            continue  # not the old/new reference pair: leave it alone
        # keep the validated/queued one when there is one, else the new reference
        ranked = sorted(rows, key=lambda w: (not w.is_validated, w.queue_ticket_id is None, not w.source_ref.startswith("k54:"), w.id))
        groups[ranked[0]] = ranked[1:]
    return groups


def _untouched(weighing):
    return not weighing.is_validated and weighing.queue_ticket_id is None


def _state(weighing):
    return "validated" if weighing.is_validated else ("in partita" if weighing.queue_ticket_id else "pending")


class Command(BaseCommand):
    help = "Report duplicate weighings; with --resolve delete the safe copies (never validated or queued ones)."

    def add_arguments(self, parser):
        parser.add_argument("--resolve", action="store_true", help="delete the safe copies")
        parser.add_argument("--scale-window", type=int, default=60, help="max seconds between scale repeats (default 60)")

    def handle(self, *args, **options):
        resolve = options["resolve"]
        safe_count = manual_count = 0
        sections = [
            ("same reference", reference_duplicates(), lambda copy, kept: _untouched(copy) and copy.net_kg == kept.net_kg
             and copy.occurred_at == kept.occurred_at and copy.customer_id == kept.customer_id),
            ("scale repeats", scale_repeats(options["scale_window"]), lambda copy, kept: _untouched(copy)),
            ("same event, different reference", same_event_copies(), lambda copy, kept: _untouched(copy)),
        ]
        handled = set()  # a weighing belongs to the first section that lists it
        for title, groups, is_safe in sections:
            groups = {
                kept: [copy for copy in copies if copy.pk not in handled]
                for kept, copies in groups.items()
                if kept.pk not in handled
            }
            groups = {kept: copies for kept, copies in groups.items() if copies}
            self.stdout.write(self.style.MIGRATE_HEADING(f"{title}: {len(groups)} group(s)"))
            for kept, copies in groups.items():
                handled.add(kept.pk)
                handled.update(copy.pk for copy in copies)
                self.stdout.write(f"  keep   #{kept.pk} {kept.source}/{kept.source_ref} {kept.net_kg} kg {kept.occurred_at:%Y-%m-%d %H:%M:%S} ({_state(kept)})")
                for copy in copies:
                    safe = is_safe(copy, kept)
                    self.stdout.write(f"  {'delete' if safe else 'MANUAL'} #{copy.pk} {copy.source_ref} {copy.net_kg} kg {copy.occurred_at:%H:%M:%S} ({_state(copy)})")
                    if not safe:
                        manual_count += 1
                        continue
                    safe_count += 1
                    if resolve:
                        with transaction.atomic():
                            audit(
                                "weighing.duplicate_removed",
                                {"weighing_id": copy.pk, "kept_id": kept.pk, "source": copy.source, "source_ref": copy.source_ref},
                                actor=None,
                                target=copy,
                            )
                            copy.delete()
        done = "deleted" if resolve else "can be deleted with --resolve"
        self.stdout.write(self.style.SUCCESS(f"{safe_count} {done}; {manual_count} need a manual decision"))
