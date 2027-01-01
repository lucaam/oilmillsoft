"""Migrations: moved from test_retail.py."""

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from oilmill.models import RetailSale
from oilmill.tests import retail_helpers as h
from oilmill.tests.retail_helpers import line

pytestmark = pytest.mark.django_db


def _migrate(target):
    MigrationExecutor(connection).migrate([("oilmill", target)])
    return MigrationExecutor(connection).loader.project_state([("oilmill", target)]).apps


@pytest.mark.django_db(transaction=True)
def test_the_wh_r_migration_goes_back_and_forward_and_refuses_with_counter_sales():
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]
    try:
        h.reseed()
        run, _fmt, article, _item = h.counter(units=5, kg="3.44")
        h.draft([line(run, article, 1)])
        with pytest.raises(RuntimeError, match="1 vendite al banco"):
            _migrate("0126_whe_backfill_lot_cold_flags")
        RetailSale.objects.all().delete()
        apps = _migrate("0126_whe_backfill_lot_cold_flags")
        assert "oilmill_retailsale" not in set(connection.introspection.table_names())
        assert not hasattr(apps.get_model("oilmill", "FinishedGoodsMovement"), "retail_sale")
        _migrate(leaf)
        assert {"oilmill_retailsale", "oilmill_rtdailyclose", "oilmill_retailreturn"} <= set(connection.introspection.table_names())
    finally:
        _migrate(leaf)
