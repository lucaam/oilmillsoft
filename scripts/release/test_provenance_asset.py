"""scripts/release/provenance-asset.sh, the provenance asset of the chart archive, against a fake
`cosign` (the real verification runs in release.yml and in release-dry-run.yml)."""

import base64
import hashlib
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parent / "provenance-asset.sh"
IDENTITY = "https://github.com/owner/repo/.github/workflows/release.yml@refs/heads/main"
ISSUER = "https://token.actions.githubusercontent.com"

pytestmark = pytest.mark.skipif(
    shutil.which("bash") is None or shutil.which("jq") is None, reason="needs bash and jq"
)


def bundle(name, sha256, *, predicate_type="https://slsa.dev/provenance/v1",
           payload_type="application/vnd.in-toto+json",
           media_type="application/vnd.dev.sigstore.bundle.v0.3+json"):
    """A Sigstore bundle as actions/attest writes it, with a fake signature."""
    statement = {
        "_type": "https://in-toto.io/Statement/v1",
        "subject": [{"name": name, "digest": {"sha256": sha256}}],
        "predicateType": predicate_type,
        "predicate": {},
    }
    payload = base64.b64encode(json.dumps(statement).encode()).decode()
    return {
        "mediaType": media_type,
        "verificationMaterial": {"certificate": {"rawBytes": "AAAA"}},
        "dsseEnvelope": {"payload": payload, "payloadType": payload_type, "signatures": [{"sig": "AAAA"}]},
    }


@pytest.fixture
def asset(tmp_path):
    path = tmp_path / "oilmillsoft-1.2.3.tgz"
    path.write_bytes(b"the chart archive")
    return path


def sha256_of(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run(tmp_path, asset, content, *, cosign_fails=False):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir(exist_ok=True)
    calls = tmp_path / "cosign-calls"
    cosign = bin_dir / "cosign"
    # records its arguments and the bundle it was given (the 3rd argument, after --bundle)
    cosign.write_text(
        "#!/usr/bin/env bash\n"
        f'printf "%s\\n" "$@" > "{calls}"\n'
        f'cp "$3" "{tmp_path / "cosign-bundle"}"\n'
        f"exit {1 if cosign_fails else 0}\n",
        encoding="utf-8",
    )
    cosign.chmod(0o755)
    source = tmp_path / "attestation.json"
    source.write_text(content, encoding="utf-8")
    env = {"PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}"}
    result = subprocess.run(
        ["bash", str(SCRIPT), str(source), str(asset), IDENTITY],
        env=env, capture_output=True, text=True, check=False,
    )
    args = calls.read_text(encoding="utf-8").splitlines() if calls.exists() else None
    return result, args


def provenance_of(asset):
    return asset.with_name(asset.name + ".intoto.jsonl")


def test_writes_the_verified_bundle_on_one_line_next_to_the_asset(tmp_path, asset):
    source = bundle(asset.name, sha256_of(asset))
    result, args = run(tmp_path, asset, json.dumps(source, indent=2) + "\n")

    assert result.returncode == 0, result.stdout + result.stderr
    provenance = provenance_of(asset)
    assert result.stdout == f"{provenance}\n"
    # one bundle per line: Scorecard's *.intoto.jsonl, and what gh attestation verify --bundle reads
    lines = provenance.read_text(encoding="utf-8").splitlines()
    assert len(lines) == 1
    assert json.loads(lines[0]) == source
    # verified as RELEASE.md tells the users, on the very file that is attached
    assert args == [
        "verify-blob-attestation",
        "--bundle", args[2],
        "--type", "slsaprovenance1",
        "--certificate-oidc-issuer", ISSUER,
        "--certificate-identity", IDENTITY,
        str(asset),
    ]
    assert (tmp_path / "cosign-bundle").read_text(encoding="utf-8").splitlines() == lines
    assert provenance.stat().st_mode & 0o777 == 0o644
    assert list(asset.parent.glob("*.intoto.jsonl.*")) == []


@pytest.mark.parametrize(
    "change, error",
    [
        ({"sha256": "0" * 64}, "is not the SLSA provenance of oilmillsoft-1.2.3.tgz"),
        ({"name": "oilmillsoft-1.2.4.tgz"}, "is not the SLSA provenance of oilmillsoft-1.2.3.tgz"),
        ({"predicate_type": "https://spdx.dev/Document/v2.3"}, "is not the SLSA provenance of"),
        ({"payload_type": "application/json"}, "is not a Sigstore bundle of an in-toto statement"),
        ({"media_type": "application/json"}, "is not a Sigstore bundle of an in-toto statement"),
    ],
)
def test_refuses_a_bundle_that_is_not_the_provenance_of_the_asset(tmp_path, asset, change, error):
    fields = {"name": asset.name, "sha256": sha256_of(asset)}
    fields.update({key: change[key] for key in ("name", "sha256") if key in change})
    options = {key: value for key, value in change.items() if key not in ("name", "sha256")}
    content = json.dumps(bundle(fields["name"], fields["sha256"], **options))

    result, args = run(tmp_path, asset, content)

    assert result.returncode == 1
    assert f"::error::{tmp_path / 'attestation.json'} {error}" in result.stdout
    assert args is None  # never verified, never written
    assert not provenance_of(asset).exists()


@pytest.mark.parametrize("content", ["", "null\n", "not json\n"])
def test_refuses_what_is_not_one_bundle(tmp_path, asset, content):
    result, args = run(tmp_path, asset, content)

    assert result.returncode == 1
    assert args is None
    assert not provenance_of(asset).exists()


def test_refuses_two_bundles(tmp_path, asset):
    one = json.dumps(bundle(asset.name, sha256_of(asset)))

    result, args = run(tmp_path, asset, f"{one}\n{one}\n")

    assert result.returncode == 1
    assert "is not one JSON document (one Sigstore bundle)" in result.stdout
    assert args is None


def test_leaves_no_provenance_when_cosign_does_not_verify_it(tmp_path, asset):
    # a stale file of an earlier attempt goes too
    provenance_of(asset).write_text("stale\n", encoding="utf-8")

    result, args = run(tmp_path, asset, json.dumps(bundle(asset.name, sha256_of(asset))), cosign_fails=True)

    assert result.returncode == 1
    assert args[0] == "verify-blob-attestation"
    assert not provenance_of(asset).exists()
    assert list(asset.parent.glob("*.intoto.jsonl*")) == []
