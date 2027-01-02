"""scripts/release/version.py: next version and release notes from commits.

Run with ``python -m pytest scripts/release`` (pytest only, no other dependency).
"""

import importlib.util
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parent / "version.py"
GIT = shutil.which("git")
REPO_URL = "https://github.com/owner/repo"


def load_module():
    spec = importlib.util.spec_from_file_location("_release_version", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    # dataclasses look the module up in sys.modules while building classes.
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


rv = load_module()
Bump, Version = rv.Bump, rv.Version


def change(message: str, sha: str = "a" * 40):
    return rv.parse_commit(sha, message)


def sha_of(index: int) -> str:
    """A fake commit id whose short form is the 7-digit index."""
    return f"{index:07d}".ljust(40, "0")


def plan(messages, previous="0.8.1", **kwargs):
    changes = [change(m, sha=sha_of(i)) for i, m in enumerate(messages, 1)]
    previous = Version.parse(previous) if previous else None
    existing = kwargs.pop("existing", [previous] if previous else [])
    return rv.plan_release(
        changes, sha="f" * 40, previous=previous, existing=existing, **kwargs
    )


# ---------------------------------------------------------------------------
# Parsing
# ---------------------------------------------------------------------------
def test_parses_a_squash_merged_pull_request_title():
    parsed = change("fix(worker): keep the queue on restart (#94)\n\nBody.")

    assert (parsed.type, parsed.scope, parsed.subject) == (
        "fix",
        "worker",
        "keep the queue on restart",
    )
    assert parsed.pr == 94
    assert not parsed.breaking


def test_parses_a_header_without_scope_or_pull_request():
    parsed = change("feat: add an album mode")

    assert (parsed.type, parsed.scope, parsed.pr) == ("feat", "", None)
    assert parsed.header == "feat: add an album mode"


@pytest.mark.parametrize(
    "message",
    [
        "feat(api)!: drop the v1 endpoints",
        "chore!: require Python 3.14",
        "feat: new queue\n\nBREAKING CHANGE: the old queue table is dropped",
        "fix: x\n\nBREAKING-CHANGE: renamed a setting",
        "fix: x\n\nSome text.\n\nBREAKING CHANGE:\nCo-authored-by: A <a@b.c>",
    ],
)
def test_detects_breaking_changes(message):
    assert change(message).breaking


def test_keeps_the_text_of_breaking_change_footers():
    parsed = change(
        "feat(chart): rework values (#7)\n\n"
        "BREAKING CHANGE: image.tag defaults to the chart appVersion;\n"
        "set it only to pin another release.\n"
        "Refs: #6\n"
        "Co-authored-by: A <a@example.com>"
    )

    assert parsed.notes == (
        (
            "image.tag defaults to the chart appVersion; set it only to pin "
            "another release."
        ),
    )


@pytest.mark.parametrize(
    "message",
    [
        "fix: mention BREAKING CHANGE: in the middle of a line",
        "docs: explain breaking change: footers",
        "feat: x\n\n* fix!: a squashed commit listed in the body",
    ],
)
def test_ignores_breaking_change_mentions_that_are_not_footers(message):
    assert not change(message).breaking


@pytest.mark.parametrize(
    ("message", "subject"),
    [
        ('Revert "feat: add albums (#12)" (#13)', "feat: add albums (#12)"),
        ("revert: feat: add albums", "feat: add albums"),
    ],
)
def test_parses_reverts(message, subject):
    parsed = change(message)

    assert parsed.type == "revert"
    assert parsed.subject == subject
    assert parsed.bump is Bump.PATCH


@pytest.mark.parametrize(
    "message",
    ["Update README.md", "fix:missing space", "fix(: unbalanced", "WIP", ""],
)
def test_non_conventional_commits_release_nothing(message):
    parsed = change(message)

    assert parsed.type == ""
    assert parsed.bump is Bump.NONE
    assert parsed.section == "other"


# ---------------------------------------------------------------------------
# Bump rules
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    ("message", "bump"),
    [
        ("feat: x", Bump.MINOR),
        ("feat(bot): x (#3)", Bump.MINOR),
        ("fix: x", Bump.PATCH),
        ("perf(media): x", Bump.PATCH),
        ("revert: x", Bump.PATCH),
        ("fix(deps): update dependency django to v5.2.9", Bump.PATCH),
        ("build(deps): bump aiogram", Bump.PATCH),
        ("build(docker): x", Bump.NONE),
        ("chore(deps): update dependency ruff to v0.16.1", Bump.NONE),
        ("ci(deps): update actions/checkout action to v7.0.2", Bump.NONE),
        ("chore: x", Bump.NONE),
        ("docs: x", Bump.NONE),
        ("ci: x", Bump.NONE),
        ("test: x", Bump.NONE),
        ("style: x", Bump.NONE),
        ("refactor: x", Bump.NONE),
        ("Feat: upper-case types still count", Bump.MINOR),
        ("refactor!: x", Bump.MAJOR),
        ("docs: x\n\nBREAKING CHANGE: y", Bump.MAJOR),
    ],
)
def test_bump_of_each_commit(message, bump):
    assert change(message).bump is bump


@pytest.mark.parametrize(
    ("previous", "messages", "expected"),
    [
        ("0.8.1", ["fix: a"], "0.8.2"),
        ("0.8.1", ["fix: a", "feat: b", "chore: c"], "0.9.0"),
        # 0.y.z: a breaking change bumps the minor version.
        ("0.8.1", ["feat!: a", "fix: b"], "0.9.0"),
        ("1.2.3", ["fix: a"], "1.2.4"),
        ("1.2.3", ["feat: a"], "1.3.0"),
        ("1.2.3", ["fix: a\n\nBREAKING CHANGE: b"], "2.0.0"),
        ("0.9.9", ["fix(deps): a"], "0.9.10"),
    ],
)
def test_next_version(previous, messages, expected):
    result = plan(messages, previous=previous)

    assert result.release and result.new
    assert str(result.version) == expected
    assert result.version.tag == f"v{expected}"


@pytest.mark.parametrize(
    "messages",
    [[], ["chore: a", "docs: b", "ci: c", "test: d", "refactor: e", "style: f"]],
)
def test_no_releasable_commit_means_no_release(messages):
    result = plan(messages)

    assert not result.release
    assert result.version is None
    assert result.outputs()["release"] == "false"
    assert result.outputs()["version"] == ""


def test_the_first_release_starts_at_0_1_0():
    result = plan(["feat: a", "fix: b"], previous=None)

    assert str(result.version) == "0.1.0"
    assert result.previous is None


@pytest.mark.parametrize(
    "messages",
    [
        ["Initial version", "fix(queue)!: a refused line is invalid_processing_line"],
        ["fix: a", "feat: b\n\nBREAKING CHANGE: new database layout"],
    ],
)
def test_a_breaking_change_before_the_first_release_still_starts_at_0_1_0(messages):
    # The history of OilMillSoft before its first release has breaking
    # changes of versions that were never released.
    result = plan(messages, previous=None)

    assert str(result.version) == "0.1.0"
    assert result.bump is Bump.MINOR
    assert result.outputs()["stable"] == "false"


def test_a_forced_major_first_release_is_1_0_0():
    result = plan(["docs: a"], previous=None, forced=Bump.MAJOR)

    assert str(result.version) == "1.0.0"


@pytest.mark.parametrize(
    ("forced", "messages", "expected"),
    [
        (Bump.PATCH, [], "0.8.2"),
        (Bump.PATCH, ["chore: a"], "0.8.2"),
        # The forced level is a minimum: the commits may ask for more.
        (Bump.PATCH, ["feat: a"], "0.9.0"),
        (Bump.MINOR, ["fix: a"], "0.9.0"),
        # Literal: a forced major on 0.y.z releases 1.0.0.
        (Bump.MAJOR, ["fix: a"], "1.0.0"),
    ],
)
def test_forced_bumps(forced, messages, expected):
    assert str(plan(messages, forced=forced).version) == expected


def test_an_already_released_commit_is_not_released_again():
    assert not plan(["fix: a"], already_tagged="v0.8.1").release
    with pytest.raises(rv.ReleaseError, match="already released as v0.8.1"):
        plan(["fix: a"], already_tagged="v0.8.1", forced=Bump.PATCH)


def test_refuses_a_version_that_exists_elsewhere():
    existing = [Version.parse("0.8.1"), Version.parse("0.8.2")]

    with pytest.raises(rv.ReleaseError, match="v0.8.2 already exists as a tag outside"):
        plan(["fix: a"], existing=existing)


def test_refuses_to_release_below_a_tag_elsewhere():
    # The workflow would never publish 0.8.2 below 1.0.0 (nor make it the
    # latest): say why at once.
    existing = [Version.parse("0.8.1"), Version.parse("1.0.0"), Version.parse("0.9.0")]

    with pytest.raises(rv.ReleaseError) as raised:
        plan(["fix: a"], existing=existing)

    assert str(raised.value).startswith(
        "v1.0.0 is higher than the next version v0.8.2 but outside the history"
    )
    assert "rebase it on main" in str(raised.value)


def test_a_new_release_is_the_latest():
    assert plan(["fix: a"]).latest
    # Lower tags elsewhere (e.g. on another branch) do not matter.
    existing = [Version.parse("0.8.1"), Version.parse("0.8.0"), Version.parse("0.7.9")]
    result = plan(["feat: a"], existing=existing)
    assert (str(result.version), result.latest) == ("0.9.0", True)


def test_outputs_for_the_workflow():
    outputs = plan(["feat: a"]).outputs()

    assert outputs == {
        "release": "true",
        "new": "true",
        "version": "0.9.0",
        "tag": "v0.9.0",
        "previous": "v0.8.1",
        "bump": "minor",
        "sha": "f" * 40,
        "short_sha": "f" * 7,
        "latest": "true",
        "stable": "false",
    }
    assert plan(["feat: a"], previous="1.0.0").outputs()["stable"] == "true"


@pytest.mark.parametrize(
    ("text", "bump"),
    [("auto", Bump.NONE), ("patch", Bump.PATCH), ("MINOR", Bump.MINOR)],
)
def test_bump_levels_from_text(text, bump):
    assert Bump.parse(text) is bump


@pytest.mark.parametrize("text", ["1.2", "v1.2.3-rc.1", "01.2.3", "latest"])
def test_versions_are_plain_semver(text):
    with pytest.raises(rv.ReleaseError):
        Version.parse(text)
    assert Version.from_tag(f"v{text}") is None


def test_versions_sort_numerically():
    tags = ["v0.10.0", "v0.9.1", "v0.9.10", "v1.0.0", "v0.2.2"]

    assert max(Version.from_tag(t) for t in tags) == Version(1, 0, 0)
    assert sorted(Version.from_tag(t) for t in tags)[1:3] == [
        Version(0, 9, 1),
        Version(0, 9, 10),
    ]


def test_republish_plan():
    existing = [Version.parse(v) for v in ("0.9.0", "0.9.1", "0.10.0")]

    old = rv.plan_republish(Version(0, 9, 1), sha="c" * 40, existing=existing)
    assert old.release and not old.new and not old.latest
    assert old.outputs()["version"] == "0.9.1"
    newest = rv.plan_republish(Version(0, 10, 0), sha="c" * 40, existing=existing)
    assert newest.latest
    with pytest.raises(rv.ReleaseError, match="no release tag v0.9.2"):
        rv.republished_version("v0.9.2", existing)
    with pytest.raises(rv.ReleaseError, match="not a release tag"):
        rv.republished_version("main", existing)


def test_republish_compares_latest_with_the_releases_of_main_only():
    merged = [Version.parse(v) for v in ("0.9.0", "0.9.1")]
    existing = [*merged, Version.parse("2.0.0")]  # v2.0.0: not on main

    # An older release: `latest` stays where it is, whatever the stray tag.
    old = rv.plan_republish(
        Version(0, 9, 0), sha="c" * 40, existing=existing, merged=merged
    )
    assert not old.latest
    # The newest release of main would be the latest, but v2.0.0 is in the
    # way: refused, like the workflow would.
    with pytest.raises(rv.ReleaseError, match="v2.0.0 is higher than v0.9.1"):
        rv.plan_republish(
            Version(0, 9, 1), sha="c" * 40, existing=existing, merged=merged
        )


def test_the_no_release_summary_names_every_releasing_type():
    summary = rv.render_summary(plan(["chore: a", "build(docker): b"]))

    assert "**no release**: no feat, fix, perf, revert, build(deps) or breaking" in (
        summary
    )


# ---------------------------------------------------------------------------
# Release notes
# ---------------------------------------------------------------------------
def test_release_notes_group_the_changes_by_type():
    result = plan(
        [
            "docs: explain the chart (#9)",
            "fix(deps): update dependency django to v5.2.9 (#8)",
            'Revert "feat: albums (#5)" (#7)',
            "perf(media): faster probes (#6)",
            "fix(worker): keep the queue (#4)",
            "feat(gui): live stats (#3)",
            (
                "feat(chart)!: one PVC for bot and GUI (#2)\n\n"
                "BREAKING CHANGE: the PVC is renamed."
            ),
            "Update something by hand",
        ]
    )

    notes = rv.render_notes(result, repo_url=REPO_URL)

    headings = [line for line in notes.splitlines() if line.startswith("### ")]
    assert headings == [
        "### Breaking changes",
        "### Features",
        "### Bug fixes",
        "### Performance",
        "### Reverts",
        "### Dependencies",
        "### Other changes",
    ]
    assert "- feat(chart): one PVC for bot and GUI ([#2](" in notes
    assert "  the PVC is renamed." in notes
    assert (
        "- **gui:** live stats ([#3](https://github.com/owner/repo/pull/3), " in notes
    )
    assert f"- **media:** faster probes ([#6]({REPO_URL}/pull/6), " in notes
    assert f"[0000004]({REPO_URL}/commit/{sha_of(4)})" in notes
    assert "- feat: albums (#5) ([#7](" in notes
    assert "- update dependency django to v5.2.9 ([#8](" in notes
    assert "- docs: explain the chart ([#9](" in notes
    assert "- Update something by hand (" in notes
    assert notes.endswith(f"**Full changelog**: {REPO_URL}/compare/v0.8.1...v0.9.0\n")


def test_release_notes_without_repository_url_and_with_install_commands():
    result = plan(["fix: a (#4)"], forced=Bump.PATCH)

    notes = rv.render_notes(
        result,
        images=["ghcr.io/owner/app-backend", "ghcr.io/owner/app-web"],
        chart="oci://ghcr.io/owner/charts/app",
    )

    assert "- a (#4, 0000001)" in notes
    assert "docker pull ghcr.io/owner/app-backend:0.8.2" in notes
    assert "docker pull ghcr.io/owner/app-web:0.8.2" in notes
    assert "oci://ghcr.io/owner/charts/app --version 0.8.2" in notes
    assert "Full changelog" not in notes


def test_the_notes_of_the_first_release_count_the_history_without_listing_it():
    result = plan(["Initial version", "feat: a (#1)", "fix: b (#2)"], previous=None)

    notes = rv.render_notes(result, repo_url=REPO_URL)

    assert notes.startswith(
        "First release of OilMillSoft, from the 3 commits of its "
        f"[history]({REPO_URL}/commits/v0.1.0): they are not listed here.\n"
    )
    assert "###" not in notes
    assert "#1" not in notes
    assert "Full changelog" not in notes


def test_release_notes_of_a_forced_release_without_changes():
    notes = rv.render_notes(plan([], forced=Bump.PATCH))

    assert "No changes since the previous release." in notes


# ---------------------------------------------------------------------------
# Pull request titles
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    ("title", "impact"),
    [
        ("fix(worker): retry uploads", "a **patch** release"),
        ("feat: albums", "a **minor** release"),
        ("feat(api)!: drop v1", "a **major** release"),
        ("docs: typo", "**no release**"),
        ("fix(deps): update dependency django to v5.2.9", "a **patch** release"),
        ('Revert "feat: albums (#5)"', "a **patch** release"),
    ],
)
def test_check_title_accepts_conventional_titles(title, impact):
    ok, explanation = rv.check_title(title)

    assert ok
    assert explanation.startswith(impact)


@pytest.mark.parametrize(
    ("title", "reason"),
    [
        ("Update README.md", "not a Conventional Commits header"),
        ("fix:no space", "not a Conventional Commits header"),
        ("fix: ", "not a Conventional Commits header"),
        ("feature: albums", "unknown type `feature`"),
        ("Fix: albums", "unknown type `Fix`"),
    ],
)
def test_check_title_rejects_other_titles(title, reason):
    ok, explanation = rv.check_title(title)

    assert not ok
    assert reason in explanation


def test_check_title_command(capsys):
    assert rv.main(["check-title", "fix(bot): x"]) == 0
    assert "a **patch** release" in capsys.readouterr().out
    assert rv.main(["check-title", "nope"]) == 1
    assert "error: pull request title" in capsys.readouterr().err


# ---------------------------------------------------------------------------
# Against a real git repository
# ---------------------------------------------------------------------------
@pytest.fixture
def repo(tmp_path, monkeypatch):
    """An empty git repository; commit(message) and tag(name) helpers."""
    if GIT is None:
        pytest.skip("git is not installed")
    # Git exports GIT_DIR, GIT_INDEX_FILE, ... to hooks (pytest runs as a
    # pre-push hook): drop them, or git would use the real repository.
    for key in list(os.environ):
        if key.startswith("GIT_"):
            monkeypatch.delenv(key)
    for key, value in {
        "GIT_CONFIG_GLOBAL": os.devnull,
        "GIT_CONFIG_NOSYSTEM": "1",
        "GIT_AUTHOR_NAME": "Test",
        "GIT_AUTHOR_EMAIL": "test@example.com",
        "GIT_COMMITTER_NAME": "Test",
        "GIT_COMMITTER_EMAIL": "test@example.com",
    }.items():
        monkeypatch.setenv(key, value)
    path = tmp_path / "repo"
    path.mkdir()

    def git(*args):
        return subprocess.run(
            [GIT, *args], cwd=path, check=True, capture_output=True, text=True
        ).stdout.strip()

    git("init", "-q", "-b", "main")

    class Repo:
        root = path
        run = staticmethod(git)

        @staticmethod
        def commit(message):
            git("commit", "-q", "--allow-empty", "-m", message)
            return git("rev-parse", "HEAD")

        @staticmethod
        def tag(name, ref="HEAD", annotated=False):
            if annotated:
                git("tag", "-a", "-m", f"Release {name}", name, ref)
            else:
                git("tag", name, ref)

    return Repo


def test_plan_from_git_reads_the_commits_since_the_latest_reachable_tag(repo):
    repo.commit("feat: first")
    repo.tag("v0.1.0")
    repo.tag("not-a-release")
    repo.tag("v0.1.0-rc.1")
    repo.commit("feat: second")
    repo.tag("v0.2.0")
    repo.commit("fix(worker): x (#12)")
    repo.commit("chore: y")
    head = repo.commit("docs: z\n\nLonger body.\n\nRefs: #3")

    result = rv.plan_from_git(rv.Git(repo.root))

    assert result.previous == Version(0, 2, 0)
    assert str(result.version) == "0.2.1"
    assert result.sha == head
    assert [c.type for c in result.changes] == ["docs", "chore", "fix"]
    assert result.changes[2].pr == 12


def test_plan_from_git_refuses_tags_of_other_branches_in_the_way(repo):
    repo.commit("feat: first")
    repo.tag("v1.0.0")
    repo.run("checkout", "-q", "-b", "hotfix")
    repo.commit("fix: hotfix")
    repo.tag("v1.0.1")
    repo.tag("v2.0.0")
    repo.run("checkout", "-q", "main")
    head = repo.commit("feat: on main")

    # A stray v2.0.0 would keep `latest` (and the workflow) away for good.
    with pytest.raises(
        rv.ReleaseError,
        match=f"v2.0.0 is higher than the next version v1.1.0 but outside the "
        f"history of {head[:12]}",
    ):
        rv.plan_from_git(rv.Git(repo.root))

    repo.run("tag", "-d", "v2.0.0")
    result = rv.plan_from_git(rv.Git(repo.root))
    assert result.previous == Version(1, 0, 0)
    # A lower tag elsewhere (v1.0.1) does not keep the release from `latest`.
    assert (str(result.version), result.latest) == ("1.1.0", True)

    repo.commit("chore: noise")
    repo.run("reset", "-q", "--hard", "HEAD~2")
    repo.commit("fix: only a fix")
    with pytest.raises(rv.ReleaseError, match="v1.0.1 already exists as a tag"):
        rv.plan_from_git(rv.Git(repo.root))


@pytest.mark.parametrize("annotated", [False, True])
def test_plan_from_git_refuses_commits_of_a_newer_release(repo, annotated):
    # "Re-run all jobs" of the run of an old commit, after newer releases.
    repo.commit("chore: init")
    repo.tag("v0.8.1", annotated=annotated)
    old = repo.commit("fix: a")
    # The newer release has the very version this commit would get.
    released = repo.commit("fix: b")
    repo.tag("v0.8.2", annotated=annotated)
    repo.commit("feat: c")
    repo.tag("v0.9.0", annotated=annotated)
    repo.commit("fix: d (not released yet)")

    with pytest.raises(rv.ReleaseError) as raised:
        rv.plan_from_git(rv.Git(repo.root), ref=old)
    assert str(raised.value) == (
        f"{old[:12]} is already in the release v0.8.2, tagged on a later "
        "commit: this run is older than that release and has nothing to publish"
    )
    with pytest.raises(rv.ReleaseError, match="already in the release v0.9.0"):
        rv.plan_from_git(rv.Git(repo.root), ref=released, forced=Bump.PATCH)

    # The tip of main is planned as usual.
    result = rv.plan_from_git(rv.Git(repo.root))
    assert (str(result.previous), str(result.version)) == ("0.9.0", "0.9.1")
    # So is a commit whose own tag is its newest release.
    repo.tag("v0.9.1", annotated=annotated)
    assert not rv.plan_from_git(rv.Git(repo.root)).release


def test_plan_from_git_without_tags_and_with_a_tagged_head(repo):
    repo.commit("chore: init")
    repo.commit("fix: a")

    first = rv.plan_from_git(rv.Git(repo.root))
    assert str(first.version) == "0.1.0"
    assert len(first.changes) == 2

    repo.tag("v0.1.0")
    assert not rv.plan_from_git(rv.Git(repo.root)).release
    with pytest.raises(rv.ReleaseError, match="already released as v0.1.0"):
        rv.plan_from_git(rv.Git(repo.root), forced=Bump.PATCH)


def test_plan_from_git_starts_at_0_1_0_after_a_breaking_history(repo):
    repo.commit("Initial version")
    repo.commit("fix(queue)!: a refused line is invalid_processing_line")
    repo.commit("feat: release images and chart (#3)")

    result = rv.plan_from_git(rv.Git(repo.root))

    assert str(result.version) == "0.1.0"
    assert result.new and result.latest
    assert "from the 3 commits" in rv.render_notes(result)


def test_plan_from_git_cuts_1_0_0_on_a_forced_major_first_release(repo):
    repo.commit("feat: a")

    result = rv.plan_from_git(rv.Git(repo.root), forced=Bump.MAJOR)

    assert str(result.version) == "1.0.0"
    assert result.outputs()["stable"] == "true"


def test_plan_from_git_republishes_an_existing_tag(repo):
    sha = repo.commit("feat: a")
    repo.tag("v0.3.0")
    repo.commit("fix: b")

    result = rv.plan_from_git(rv.Git(repo.root), republish="v0.3.0")

    assert result.sha == sha
    assert (str(result.version), result.new, result.latest) == ("0.3.0", False, True)
    with pytest.raises(rv.ReleaseError, match="no release tag v0.4.0"):
        rv.plan_from_git(rv.Git(repo.root), republish="v0.4.0")


def test_plan_from_git_republishes_only_releases_of_main(repo):
    repo.commit("chore: init")
    repo.tag("v0.8.0")
    repo.commit("fix: a")
    repo.tag("v0.8.1")
    repo.run("checkout", "-q", "-b", "unreviewed")
    stray = repo.commit("feat: never merged")
    repo.tag("v0.9.9")
    repo.run("checkout", "-q", "main")
    head = repo.commit("docs: b")

    # The gate is skipped for a republished tag: one that never reached main
    # is refused.
    with pytest.raises(rv.ReleaseError) as raised:
        rv.plan_from_git(rv.Git(repo.root), republish="v0.9.9")
    assert str(raised.value) == (
        f"v0.9.9 ({stray[:12]}) is not in the history of {head[:12]}: only a "
        "release of main can be published again"
    )
    # An older release of main: published again without moving `latest`.
    older = rv.plan_from_git(rv.Git(repo.root), republish="v0.8.0")
    assert (older.release, older.new, older.latest) == (True, False, False)
    # The newest release of main would move `latest`, which v0.9.9 forbids.
    with pytest.raises(rv.ReleaseError, match="v0.9.9 is higher than v0.8.1"):
        rv.plan_from_git(rv.Git(repo.root), republish="v0.8.1")
    repo.run("tag", "-d", "v0.9.9")
    assert rv.plan_from_git(rv.Git(repo.root), republish="v0.8.1").latest


def test_plan_from_git_refuses_shallow_clones(repo, tmp_path):
    repo.commit("feat: a")
    repo.commit("fix: b")
    clone = tmp_path / "clone"
    subprocess.run(
        [GIT, "clone", "-q", "--depth", "1", repo.root.as_uri(), str(clone)],
        check=True,
        capture_output=True,
    )

    with pytest.raises(rv.ReleaseError, match="shallow"):
        rv.plan_from_git(rv.Git(clone))


def test_plan_command_writes_the_workflow_outputs_and_the_notes(repo, tmp_path):
    repo.commit("feat: a")
    repo.tag("v0.4.2")
    repo.commit("feat(gui): b (#5)")
    outputs, notes, summary = (tmp_path / n for n in ("out", "notes.md", "sum"))
    outputs.write_text("earlier=entry\n", encoding="utf-8")

    code = rv.main(
        [
            "plan",
            "--repo",
            str(repo.root),
            "--repo-url",
            REPO_URL,
            "--image",
            "ghcr.io/owner/repo-backend",
            "--image",
            "ghcr.io/owner/repo-web",
            "--github-output",
            str(outputs),
            "--notes-file",
            str(notes),
            "--summary-file",
            str(summary),
        ]
    )

    assert code == 0
    lines = outputs.read_text(encoding="utf-8").splitlines()
    assert lines[0] == "earlier=entry"
    assert "version=0.5.0" in lines
    assert "tag=v0.5.0" in lines
    assert "new=true" in lines
    text = notes.read_text(encoding="utf-8")
    assert "- **gui:** b ([#5](https://github.com/owner/repo/pull/5)" in text
    assert "docker pull ghcr.io/owner/repo-web:0.5.0" in text
    assert "**release v0.5.0** (minor bump)" in summary.read_text(encoding="utf-8")


def test_plan_command_reports_errors_without_a_traceback(repo, capsys, monkeypatch):
    repo.commit("feat: a")
    monkeypatch.setenv("GITHUB_ACTIONS", "true")

    code = rv.main(["plan", "--repo", str(repo.root), "--republish", "v9.9.9"])

    assert code == 1
    captured = capsys.readouterr()
    assert "::error::there is no release tag v9.9.9" in captured.out
    assert "Traceback" not in captured.err


def test_a_blank_republish_tag_is_an_error_not_a_new_release(repo, tmp_path):
    # The workflow skips the gate for any non-empty `tag` input: blanks must
    # not turn into an ungated new release.
    repo.commit("feat: a")
    outputs = tmp_path / "out"

    code = rv.main(
        [
            "plan",
            "--repo",
            str(repo.root),
            "--republish",
            " ",
            "--github-output",
            str(outputs),
        ]
    )

    assert code == 1
    assert not outputs.exists()


def test_the_script_runs_standalone(repo):
    repo.commit("fix: a")

    result = subprocess.run(
        [sys.executable, "-I", str(SCRIPT), "plan", "--repo", str(repo.root)],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )

    assert result.returncode == 0, result.stderr
    assert "**release v0.1.0**" in result.stdout


# ---------------------------------------------------------------------------
# News ("## Novità" of the pull requests)
# ---------------------------------------------------------------------------
NEWS_BODY = (
    "feat(ui): the version in the user menu (#135)\n\n"
    "The menu shows the release.\n\n"
    "## Novità\n"
    "- Nel menu utente si vede la versione del gestionale.\n"
    "- Le email degli avvisi dicono che serve il PIN della ricevuta.\n\n"
    "## Testing done\n"
    "- `pytest` passes\n\n"
    "Co-authored-by: A <a@example.com>"
)


def test_reads_the_news_section_up_to_the_next_heading():
    parsed = change(NEWS_BODY)

    assert parsed.news == (
        "Nel menu utente si vede la versione del gestionale.",
        "Le email degli avvisi dicono che serve il PIN della ricevuta.",
    )


def test_a_body_without_the_news_section_has_no_news():
    assert change("fix(ci): faster cache\n\n## Changes\n- the cache key").news == ()
    assert change("feat: a").news == ()


def test_news_section_details():
    parsed = change(
        "fix: x (#3)\r\n\r\n"
        "Intro.\r\n\r\n"
        "### Novità:\r\n"
        "<!-- In italiano, per chi usa il gestionale.\r\n- not a news line -->\r\n"
        "* La coda si aggiorna da sola\r\n"
        "  anche sul tablet.\r\n"
        "-    \r\n"
        "Un paragrafo che non è una riga.\r\n"
        "  e nemmeno questa.\r\n"
        "- La coda si aggiorna da sola anche sul tablet.\r\n"
        "```\n- in a code block\n```\n"
        "[skip ci]\r\n"
        "Co-authored-by: A <a@example.com>\r\n"
    )

    # bullets with `- ` or `* `, an indented line continues one, comments, empty
    # bullets, paragraphs, code blocks and repeats left out
    assert parsed.news == ("La coda si aggiorna da sola anche sul tablet.",)


def test_a_news_line_wrapped_by_the_squash_goes_on_up_to_the_blank_line():
    # GitHub writes the pull request body into the squash commit wrapped at 72
    # columns, with no indent (v0.8.0 cut these lines at the wrap)
    parsed = change(
        "feat(sian): x (#167)\n\n"
        "## Novità\n"
        "- Un lotto confezionato «in attesa» classificato insieme alla sua botte\n"
        "ha ora la sua riga nel registro SIAN.\n"
        "- Registrare a mano un'operazione SIAN passa dai quattro occhi e dai\n"
        "controlli bloccanti, come la conferma.\n"
        "- Solo il superuser può spegnere i quattro occhi del registro SIAN.\n"
        "\n"
        "🤖 Generated with [Claude Code](https://claude.com/claude-code)\n"
        "Co-Authored-By: A <a@example.com>\n"
    )

    assert parsed.news == (
        "Un lotto confezionato «in attesa» classificato insieme alla sua botte ha ora la sua riga nel registro SIAN.",
        "Registrare a mano un'operazione SIAN passa dai quattro occhi e dai controlli bloccanti, come la conferma.",
        "Solo il superuser può spegnere i quattro occhi del registro SIAN.",
    )


@pytest.mark.parametrize(
    ("line", "expected"),
    [
        ("Il **totale** della `ricevuta` è in euro", "Il totale della ricevuta è in euro"),
        (
            "Vedi [la guida](https://example.com/manuale/) e ![logo](a.png) e [x][ref]",
            "Vedi la guida e logo e x",
        ),
        ("Il manuale è su <https://example.com/manuale/>", "Il manuale è su https://example.com/manuale/"),
        ("  spazi   in   più  ", "spazi in più"),
    ],
)
def test_news_lines_are_plain_text(line, expected):
    assert change(f"feat: a\n\n## Novità\n- {line}").news == (expected,)


def test_news_lines_longer_than_160_characters_are_cut_with_an_ellipsis():
    exact = "a" * 160
    longer = "parola " * 30
    parsed = change(f"feat: a\n\n## Novità\n- {exact}\n- {longer}")

    assert parsed.news[0] == exact
    cut = parsed.news[1]
    assert len(cut) == 160
    assert cut.endswith("…")
    assert cut == longer[:159].rstrip() + "…"


def test_release_notes_open_with_the_news_of_the_pull_requests_that_have_some():
    # criterion 1: two pull requests, only one with "## Novità"
    result = plan(["fix(ci): faster builds (#140)\n\nNo news here.", NEWS_BODY])

    notes = rv.render_notes(result, repo_url=REPO_URL)

    assert notes.startswith(
        "### Novità\n\n"
        "- Nel menu utente si vede la versione del gestionale.\n"
        "- Le email degli avvisi dicono che serve il PIN della ricevuta.\n\n"
        "### Features\n"
    )
    assert notes.count("### Novità") == 1
    assert "pytest" not in notes.split("### Features")[0]


def test_release_notes_without_news_have_no_news_section():
    notes = rv.render_notes(plan(["fix: a (#4)", "feat: b (#5)\n\n## Novità\n\n## Why"]))

    assert "Novità" not in notes


def test_the_news_of_a_release_are_listed_once_in_the_order_of_its_changes():
    changes = [
        change("feat: b\n\n## Novità\n- Due\n- Uno"),
        change("feat: a\n\n## Novità\n- Uno"),
    ]

    assert rv.release_news(changes) == ("Due", "Uno")


@pytest.mark.parametrize(
    "moment",
    [
        "2027-01-01T23:30:00+00:00",
        "2027-03-28T00:59:59+00:00",
        "2027-03-28T01:00:00+00:00",
        "2027-07-01T22:00:00+00:00",
        "2027-10-31T00:59:59+00:00",
        "2027-10-31T01:00:00+00:00",
        "2026-12-31T22:59:59+00:00",
    ],
)
def test_the_rule_of_the_italian_offset_matches_the_time_zone_database(moment):
    zoneinfo = pytest.importorskip("zoneinfo")
    try:
        rome = zoneinfo.ZoneInfo("Europe/Rome")
    except zoneinfo.ZoneInfoNotFoundError:
        pytest.skip("no time zone database")
    instant = rv.dt.datetime.fromisoformat(moment)

    assert rv.rome_offset(instant) == instant.astimezone(rome).utcoffset()
    assert rv.local_date(int(instant.timestamp())) == instant.astimezone(rome).date()


def test_news_json_and_markdown():
    releases = [
        rv.ReleaseNews(
            Version(0, 6, 0),
            rv.dt.date(2027, 1, 2),
            ("Il <b>totale</b> è *in* euro & [altro]", "1. non una lista"),
        ),
        rv.ReleaseNews(Version(0, 5, 0), rv.dt.date(2026, 12, 30), ("Prima",)),
    ]

    assert rv.json.loads(rv.render_news_json(releases)) == {
        "versions": [
            {
                "version": "0.6.0",
                "date": "2027-01-02",
                "items": ["Il <b>totale</b> è *in* euro & [altro]", "1. non una lista"],
            },
            {"version": "0.5.0", "date": "2026-12-30", "items": ["Prima"]},
        ]
    }
    markdown = rv.render_news_markdown(releases)
    assert markdown.startswith("---\ntitle: Novità\n")
    assert (
        "## Versione 0.6.0\n\nPubblicata il 2 gennaio 2027.\n\n"
        "- Il \\<b\\>totale\\</b\\> è \\*in\\* euro \\& \\[altro\\]\n"
        "- 1\\. non una lista\n\n"
        "## Versione 0.5.0\n\nPubblicata il 30 dicembre 2026.\n\n- Prima\n"
    ) in markdown
    assert markdown.index("0.6.0") < markdown.index("0.5.0")
    assert "Nessuna versione" in rv.render_news_markdown([])
    assert rv.render_news_json([]) == '{\n  "versions": []\n}\n'


def news_commit(repo, monkeypatch, message, when):
    monkeypatch.setenv("GIT_COMMITTER_DATE", when)
    monkeypatch.setenv("GIT_AUTHOR_DATE", when)
    return repo.commit(message)


def news_history(repo, monkeypatch):
    """Three release tags, v0.2.0 with no news; then a commit not tagged yet."""
    news_commit(repo, monkeypatch, "chore: init", "2026-12-01T10:00:00Z")
    news_commit(repo, monkeypatch, "feat: a (#1)\n\n## Novità\n- Prima riga.", "2026-12-01T11:00:00Z")
    repo.tag("v0.1.0")
    news_commit(repo, monkeypatch, "fix: b (#2)\n\nNo section.", "2026-12-10T12:00:00Z")
    repo.tag("v0.2.0")
    news_commit(repo, monkeypatch, "feat: c (#3)\n\n## Novità\n- Terza riga.\n- Quarta riga.", "2026-12-20T09:00:00Z")
    # 23:30 UTC on the 31st is already 1 January in Rome
    news_commit(repo, monkeypatch, "fix: d (#4)\n\n## Novità\n- Quinta riga.", "2026-12-31T23:30:00Z")
    repo.tag("v0.3.0")
    news_commit(repo, monkeypatch, "feat: e (#5)\n\n## Novità\n- Sesta riga.", "2027-01-02T08:00:00Z")


def test_novita_lists_the_releases_with_news_newest_first_with_the_dates_of_their_tags(
    repo, monkeypatch, tmp_path
):
    # criterion 2: three tags, one without news
    news_history(repo, monkeypatch)
    output = tmp_path / "public" / "novita.json"

    assert rv.main(["novita", "--repo", str(repo.root), "--format", "json", "--output", str(output)]) == 0
    first = output.read_bytes()
    assert rv.json.loads(first) == {
        "versions": [
            {"version": "0.3.0", "date": "2027-01-01", "items": ["Quinta riga.", "Terza riga.", "Quarta riga."]},
            {"version": "0.1.0", "date": "2026-12-01", "items": ["Prima riga."]},
        ]
    }
    # the same git, the same file
    assert rv.main(["novita", "--repo", str(repo.root), "--format", "json", "--output", str(output)]) == 0
    assert output.read_bytes() == first


def test_novita_puts_the_release_being_cut_at_the_top(repo, monkeypatch):
    news_history(repo, monkeypatch)
    git = rv.Git(repo.root)

    releases = rv.news_from_git(git, version=Version(0, 4, 0))

    assert (str(releases[0].version), str(releases[0].date), releases[0].items) == (
        "0.4.0",
        "2027-01-02",
        ("Sesta riga.",),
    )
    assert [str(r.version) for r in releases] == ["0.4.0", "0.3.0", "0.1.0"]
    # the history of an older commit (a republished tag) ends at its tag
    older = rv.news_from_git(git, ref="v0.3.0", version=Version(0, 3, 0))
    assert [str(r.version) for r in older] == ["0.3.0", "0.1.0"]
    with pytest.raises(rv.ReleaseError, match="v0.2.1 is older than the release v0.3.0"):
        rv.news_from_git(git, version=Version(0, 2, 1))


def test_novita_of_a_release_with_no_news_leaves_it_out(repo, monkeypatch):
    news_history(repo, monkeypatch)
    repo.tag("v0.4.0")
    news_commit(repo, monkeypatch, "fix: f (#6)", "2027-01-03T08:00:00Z")

    releases = rv.news_from_git(rv.Git(repo.root), version=Version(0, 4, 1))

    assert [str(r.version) for r in releases] == ["0.4.0", "0.3.0", "0.1.0"]


def test_novita_uses_the_date_of_an_annotated_tag(repo, monkeypatch):
    news_commit(repo, monkeypatch, "feat: a\n\n## Novità\n- Riga.", "2026-12-01T11:00:00Z")
    monkeypatch.setenv("GIT_COMMITTER_DATE", "2026-12-05T11:00:00Z")
    repo.tag("v0.1.0", annotated=True)

    (release,) = rv.news_from_git(rv.Git(repo.root))

    assert str(release.date) == "2026-12-05"


def test_novita_refuses_shallow_clones(repo, monkeypatch, tmp_path):
    news_history(repo, monkeypatch)
    clone = tmp_path / "clone"
    subprocess.run(
        [GIT, "clone", "-q", "--depth", "1", repo.root.as_uri(), str(clone)],
        check=True,
        capture_output=True,
    )

    with pytest.raises(rv.ReleaseError, match="shallow"):
        rv.news_from_git(rv.Git(clone))


def test_the_novita_command_writes_the_manual_page_standalone(repo, monkeypatch, tmp_path):
    news_history(repo, monkeypatch)
    page = tmp_path / "novita.md"

    result = subprocess.run(
        [
            sys.executable,
            "-I",
            str(SCRIPT),
            "novita",
            "--repo",
            str(repo.root),
            "--format",
            "md",
            "--version",
            "0.4.0",
            "--output",
            str(page),
        ],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )

    assert result.returncode == 0, result.stderr
    text = page.read_text(encoding="utf-8")
    assert text.startswith("---\ntitle: Novità\n")
    assert "## Versione 0.4.0\n\nPubblicata il 2 gennaio 2027.\n\n- Sesta riga.\n" in text
    assert "## Versione 0.3.0\n\nPubblicata il 1 gennaio 2027." in text
    assert "0.2.0" not in text


def test_the_novita_command_refuses_a_malformed_version(repo, capsys):
    repo.commit("feat: a")

    code = rv.main(["novita", "--repo", str(repo.root), "--format", "json", "--version", "abc"])

    assert code == 1
    assert "'abc' is not a version" in capsys.readouterr().err
