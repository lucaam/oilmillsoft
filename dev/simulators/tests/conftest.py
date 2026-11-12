"""The generators are checked against the code that consumes their output in the real system:
the K54 parser and the forklift daemon (services/ingestion), the socket reader's frame parser and
WeightCapture, the backend's codice fiscale and P.IVA checks (apps/backend/oilmill).

Paths follow the repository layout (the compose test service copies it the same way). The two
backend modules are loaded from their files: they need no Django, the ``oilmill`` package does.
"""

import importlib.util
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[3]
SIMULATORS = REPO / "dev" / "simulators"
INGESTION = REPO / "services" / "ingestion"
BACKEND_APP = REPO / "apps" / "backend" / "oilmill"

for path in (SIMULATORS, INGESTION):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))


def _backend_module(name):
    spec = importlib.util.spec_from_file_location(f"backend_oilmill_{name}", BACKEND_APP / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="session")
def socket_reader():
    return _backend_module("socket_reader_service")


@pytest.fixture(scope="session")
def customer_quality():
    return _backend_module("customer_quality")
