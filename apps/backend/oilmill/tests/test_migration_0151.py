"""Migration 0151: the seeded notes and sources lose the development's internal references (opinions, reviews,
requirement and migration numbers, field names); the rest of a text stays, and the reverse puts the old fragments
back."""

import importlib
import re
from datetime import date

import pytest
from django.apps import apps

from oilmill.models import RegulatoryThreshold, TaxLegalReference
from oilmill.tests.factories import (
    ProcessingLineFactory,
    RegulatoryThresholdFactory,
    SpreadingRuleSetFactory,
    TaxLegalReferenceFactory,
    VatNatureCodeFactory,
)

migration = importlib.import_module("oilmill.migrations.0151_seeded_notes_user_language")

INTERNAL = re.compile(r"ondata|parere|migrazione|revisione|\(R\d+\)|Q-ICQRF|stamp_duty|Linea di default")
FACTORIES = {
    "RegulatoryThreshold": RegulatoryThresholdFactory,
    "TaxLegalReference": TaxLegalReferenceFactory,
    "VatNatureCode": VatNatureCodeFactory,
    "SpreadingRuleSet": SpreadingRuleSetFactory,
    "ProcessingLine": ProcessingLineFactory,
}


@pytest.mark.django_db
def test_the_seeded_texts_carry_no_internal_reference():
    found = [
        f"{model_name}.{field}: {value}"
        for model_name, field in migration.FRAGMENTS
        for value in apps.get_model("oilmill", model_name).objects.values_list(field, flat=True)
        if INTERNAL.search(value)
    ]
    assert found == []
    assert RegulatoryThreshold.objects.get(code="CASH_LIMIT", valid_from=date(2023, 1, 1)).notes == (
        "Limite all'uso del contante.")
    assert TaxLegalReference.objects.filter(notes__endswith="Testo verificato il 26/11/2026.").count() >= 10


@pytest.mark.django_db
def test_each_fragment_is_replaced_inside_the_text_and_the_reverse_puts_it_back():
    rows = []
    for (model_name, field), pairs in migration.FRAGMENTS.items():
        for old, new in pairs:
            row = FACTORIES[model_name](**{field: f"Nota del superuser. {old} Fine."})
            rows.append((row, field, old, new))
    own_text = RegulatoryThresholdFactory(notes="Letto il 26/11/2026 in Gazzetta, nota del superuser.")

    migration.forwards(apps, None)
    for row, field, _old, new in rows:
        row.refresh_from_db()
        assert getattr(row, field) == f"Nota del superuser. {new} Fine."

    migration.backwards(apps, None)
    for row, field, old, _new in rows:
        row.refresh_from_db()
        assert getattr(row, field) == f"Nota del superuser. {old} Fine."
    own_text.refresh_from_db()
    assert own_text.notes == "Letto il 26/11/2026 in Gazzetta, nota del superuser."
