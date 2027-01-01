"""Every test of this folder gets the ``migrations`` marker: ``-m "not migrations"`` leaves them out."""

from pathlib import Path

import pytest

HERE = Path(__file__).parent


@pytest.hookimpl(tryfirst=True)
def pytest_collection_modifyitems(items):
    # the hook receives the items of the whole session: only those of this folder get the marker
    for item in items:
        if HERE in item.path.parents:
            item.add_marker(pytest.mark.migrations)
