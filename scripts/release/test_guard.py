"""scripts/release/guard.sh, the guard of the release jobs that push, against a fake `gh`."""

import os
import shutil
import subprocess
from pathlib import Path

import pytest

GUARD = Path(__file__).resolve().parent / "guard.sh"

pytestmark = pytest.mark.skipif(shutil.which("bash") is None, reason="needs bash")


def run_guard(tmp_path, *, tags, tag, new, latest, gh_fails=False):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    refs = "".join(f"refs/tags/{t}\n" for t in tags)
    (tmp_path / "refs").write_text(refs, encoding="utf-8")
    body = "exit 1" if gh_fails else f'cat "{tmp_path / "refs"}"'
    gh = bin_dir / "gh"
    gh.write_text(f"#!/usr/bin/env bash\n{body}\n", encoding="utf-8")
    gh.chmod(0o755)
    env = {
        "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}",
        "GITHUB_REPOSITORY": "owner/repo",
        "TAG": tag,
        "NEW": new,
        "LATEST": latest,
    }
    return subprocess.run(["bash", str(GUARD)], env=env, capture_output=True, text=True, check=False)


@pytest.mark.parametrize(
    "tags, tag, new, latest",
    [
        ([], "v0.1.0", "true", "true"),  # the first release
        (["v0.1.0", "v0.1.1", "v0.1.1-rc1", "vnext"], "v0.2.0", "true", "true"),
        (["v0.1.0", "v0.1.1"], "v0.1.1", "false", "true"),  # republish the latest
        (["v0.1.0", "v0.1.1"], "v0.1.0", "false", "false"),  # republish an older one
    ],
)
def test_lets_the_planned_release_through(tmp_path, tags, tag, new, latest):
    result = run_guard(tmp_path, tags=tags, tag=tag, new=new, latest=latest)

    assert result.returncode == 0, result.stdout
    assert f"No release tag in the way of {tag}" in result.stdout


@pytest.mark.parametrize(
    "tags, tag, new, latest, error",
    [
        ([], "", "true", "true", "no release tag in the plan"),
        ([], "0.1.0", "true", "true", "no release tag in the plan"),
        (["v0.1.0"], "v0.1.0", "true", "true", "v0.1.0 exists already"),
        (["v0.1.0"], "v0.1.1", "false", "true", "v0.1.1 is no longer a release tag"),
        (["v0.1.0", "v0.1.2"], "v0.1.1", "true", "true", "v0.1.2 is a higher release than v0.1.1"),
        # a republished release that would move `latest` back
        (["v0.1.0", "v0.1.1"], "v0.1.0", "false", "true", "v0.1.1 is a higher release than v0.1.0"),
        # sorted as versions, not as strings
        (["v0.9.0", "v0.10.0"], "v0.9.1", "true", "true", "v0.10.0 is a higher release than v0.9.1"),
    ],
)
def test_stops_when_a_release_is_in_the_way(tmp_path, tags, tag, new, latest, error):
    result = run_guard(tmp_path, tags=tags, tag=tag, new=new, latest=latest)

    assert result.returncode == 1
    assert f"::error::{error}" in result.stdout


def test_fails_closed_without_the_tag_list(tmp_path):
    result = run_guard(tmp_path, tags=[], tag="v0.1.0", new="true", latest="true", gh_fails=True)

    assert result.returncode == 1
    assert "::error::cannot read the tags of owner/repo: refusing to publish" in result.stdout
