"""Write the digests of a release's images into the chart's values.yaml before ``helm package``.

    python scripts/release/pin_chart_images.py charts/oilmillsoft/values.yaml \\
        --digest backend=sha256:... --digest web=sha256:... --digest ingestion=sha256:...

Each ``images.<component>.releaseDigest: ""`` becomes the digest of the signed image index, so the
published chart deploys ``repository:<appVersion>@<digest>`` (the helper ``oilmillsoft.image``
uses it only while the tag is not set). A line edit: the comments of values.yaml stay as they
are. Standard library only (release.yml runs it with the runner's python3).
"""

from __future__ import annotations

import argparse
import re
import sys
from collections.abc import Sequence
from pathlib import Path

DIGEST = re.compile(r"^sha256:[0-9a-f]{64}$")
COMPONENT = re.compile(r"^  ([a-z][a-z0-9-]*):\s*$")
PLACEHOLDER = '    releaseDigest: ""'


class PinError(Exception):
    pass


def pin(text: str, digests: dict[str, str]) -> str:
    """``text`` with the ``releaseDigest`` of every component of ``digests`` set."""
    for component, digest in digests.items():
        if not DIGEST.match(digest):
            raise PinError(f"the digest of {component} must be sha256:<64 hex digits>, not {digest!r}")
    lines = text.splitlines(keepends=True)
    pinned: dict[str, int] = {}
    in_images = False
    component = None
    for number, line in enumerate(lines):
        body = line.rstrip("\r\n")
        if not body.strip() or body.lstrip().startswith("#"):
            continue
        if not body.startswith(" "):
            in_images = body.rstrip() == "images:"
            component = None
            continue
        if not in_images:
            continue
        match = COMPONENT.match(body)
        if match:
            component = match.group(1)
        elif not body.startswith("   "):
            component = None  # another key of `images`, e.g. pullPolicy
        elif component in digests and body.rstrip() == PLACEHOLDER:
            if component in pinned:
                raise PinError(f"images.{component} has two releaseDigest keys")
            lines[number] = f'    releaseDigest: "{digests[component]}"' + line[len(body):]
            pinned[component] = number
    missing = sorted(set(digests) - set(pinned))
    if missing:
        raise PinError(
            "no empty releaseDigest in " + ", ".join(f"images.{c}" for c in missing)
        )
    return "".join(lines)


def parse_digests(values: Sequence[str]) -> dict[str, str]:
    digests: dict[str, str] = {}
    for value in values:
        component, sep, digest = value.partition("=")
        if not sep or not component:
            raise PinError(f"--digest takes <component>=sha256:..., not {value!r}")
        if component in digests:
            raise PinError(f"two digests for {component}")
        digests[component] = digest
    return digests


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("values", type=Path, help="the chart's values.yaml, edited in place")
    parser.add_argument(
        "--digest", action="append", required=True, metavar="COMPONENT=sha256:...",
        help="the digest of a component's image index (repeatable)",
    )
    args = parser.parse_args(argv)
    try:
        digests = parse_digests(args.digest)
        text = pin(args.values.read_text(encoding="utf-8"), digests)
    except PinError as error:
        print(f"::error::{error}")
        return 1
    args.values.write_text(text, encoding="utf-8")
    for component, digest in digests.items():
        print(f"images.{component}.releaseDigest: {digest}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
