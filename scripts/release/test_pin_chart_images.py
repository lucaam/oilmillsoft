"""scripts/release/pin_chart_images.py on the chart's real values.yaml."""

import importlib.util
from pathlib import Path

import pytest

yaml = pytest.importorskip("yaml")

SCRIPT = Path(__file__).resolve().parent / "pin_chart_images.py"
VALUES = Path(__file__).resolve().parents[2] / "charts" / "oilmillsoft" / "values.yaml"


def load_module():
    spec = importlib.util.spec_from_file_location("_release_pin_chart_images", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


pci = load_module()
DIGESTS = {
    "backend": "sha256:" + "a" * 64,
    "web": "sha256:" + "b" * 64,
    "ingestion": "sha256:" + "c" * 64,
}


def test_pins_every_image_and_changes_nothing_else():
    text = VALUES.read_text(encoding="utf-8")

    pinned = pci.pin(text, DIGESTS)

    before, after = yaml.safe_load(text), yaml.safe_load(pinned)
    for component, digest in DIGESTS.items():
        assert before["images"][component]["releaseDigest"] == ""
        assert after["images"][component]["releaseDigest"] == digest
        after["images"][component]["releaseDigest"] = ""
    assert after == before
    # a line edit: the comments stay, one line per image changes
    changed = [pair for pair in zip(text.splitlines(), pinned.splitlines()) if pair[0] != pair[1]]
    assert len(changed) == 3
    assert len(pinned.splitlines()) == len(text.splitlines())


def test_the_valkey_image_keeps_its_own_pin():
    pinned = yaml.safe_load(pci.pin(VALUES.read_text(encoding="utf-8"), DIGESTS))

    assert "releaseDigest" not in pinned["redis"]["image"]


@pytest.mark.parametrize(
    "digests, error",
    [
        ({"backend": "sha256:" + "A" * 64}, "must be sha256"),
        ({"backend": "latest"}, "must be sha256"),
        ({"worker": "sha256:" + "a" * 64}, "no empty releaseDigest in images.worker"),
    ],
)
def test_refuses_what_it_cannot_pin(digests, error):
    with pytest.raises(pci.PinError, match=error):
        pci.pin(VALUES.read_text(encoding="utf-8"), digests)


def test_an_image_pinned_already_is_not_pinned_again():
    once = pci.pin(VALUES.read_text(encoding="utf-8"), DIGESTS)

    with pytest.raises(pci.PinError, match="images.backend, images.ingestion, images.web"):
        pci.pin(once, DIGESTS)


def test_only_the_images_block_counts():
    text = 'images:\n  backend:\n    tag: ""\nother:\n  backend:\n    releaseDigest: ""\n'

    with pytest.raises(pci.PinError, match="images.backend"):
        pci.pin(text, {"backend": DIGESTS["backend"]})


def test_the_command_edits_the_file_in_place(tmp_path, capsys):
    values = tmp_path / "values.yaml"
    values.write_text(VALUES.read_text(encoding="utf-8"), encoding="utf-8")

    code = pci.main([str(values), *(f"--digest={c}={d}" for c, d in DIGESTS.items())])

    assert code == 0
    assert yaml.safe_load(values.read_text(encoding="utf-8"))["images"]["web"]["releaseDigest"] == DIGESTS["web"]
    assert f"images.web.releaseDigest: {DIGESTS['web']}" in capsys.readouterr().out


@pytest.mark.parametrize("argument", ["backend", "=sha256:" + "a" * 64])
def test_the_command_refuses_a_malformed_digest_argument(tmp_path, capsys, argument):
    values = tmp_path / "values.yaml"
    values.write_text(VALUES.read_text(encoding="utf-8"), encoding="utf-8")

    assert pci.main([str(values), "--digest", argument]) == 1
    assert "::error::--digest takes" in capsys.readouterr().out
    assert values.read_text(encoding="utf-8") == VALUES.read_text(encoding="utf-8")
