"""Migrations: moved from test_finished_goods.py."""

from decimal import Decimal

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from oilmill.tests.label_helpers import mill_lot, mill_oil
from oilmill.tests.test_finished_goods import FGM

pytestmark = pytest.mark.django_db


def _migrate(target):
    MigrationExecutor(connection).migrate([("oilmill", target)])
    return MigrationExecutor(connection).loader.project_state([("oilmill", target)]).apps


@pytest.mark.django_db(transaction=True)
def test_the_wh_e_migrations_go_back_and_forward_and_fill_the_cold_flags_of_the_old_lots():
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]
    try:
        run, _warnings, fmt = mill_lot(units=20, kg="13.74")
        cold_storage = mill_oil(cold={"cold_extraction": True, "first_cold_pressing": False})
        cold_run, _warnings, _fmt = mill_lot(cold_storage, units=20, kg="13.74", fmt=fmt)
        assert cold_run.cold_extraction is True
        FGM.objects.all().delete()  # the production rows of these lots: not what the way back is about
        apps = _migrate("0125_whe_labels_schema")
        assert apps.get_model("oilmill", "BottlingRun").objects.get(pk=cold_run.pk).cold_extraction is False
        apps = _migrate("0126_whe_backfill_lot_cold_flags")
        Run = apps.get_model("oilmill", "BottlingRun")
        assert (Run.objects.get(pk=cold_run.pk).cold_extraction, Run.objects.get(pk=run.pk).cold_extraction) == (True, False)
        apps = _migrate("0125_whe_labels_schema")
        Print = apps.get_model("oilmill", "LabelPrint")
        Template = apps.get_model("oilmill", "LabelTemplate")
        layout = Template.objects.create(code="MIG", name="Migrazione", width_mm=Decimal("70.0"), height_mm=Decimal("50.0"))
        Print.objects.create(run_id=run.pk, format_id=fmt.pk, template_id=layout.pk, mode="lot_only", units=1)
        with pytest.raises(RuntimeError, match="1 stampe di etichette"):
            _migrate("0122_whc_seed_member_series_withholding")
        Print.objects.all().delete()
        Template.objects.all().delete()
        _migrate("0122_whc_seed_member_series_withholding")
        tables = set(connection.introspection.table_names())
        assert not tables & {"oilmill_labelprint", "oilmill_labeltemplate", "oilmill_categorylabeltext", "oilmill_originlabeltext"}
        _migrate(leaf)
        assert {"oilmill_labelprint", "oilmill_labeltemplate"} <= set(connection.introspection.table_names())
    finally:
        _migrate(leaf)
