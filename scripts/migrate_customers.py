#!/usr/bin/env python3
"""Go-live tool: the legacy customers of ``customers.jsonl`` created in OilMill through the API
(docs/go-live.md). The code is ``ingestion.legacy_customers`` in services/ingestion, run from there."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "services" / "ingestion"))

from ingestion.legacy_customers import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
