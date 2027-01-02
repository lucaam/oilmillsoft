#!/usr/bin/env python3
"""Plan a release from Conventional Commits: the next version and its notes.

The release tag (``vX.Y.Z``) is the only record of a release: no version is
ever committed to the repository. On every push to ``main`` the release
workflow (``.github/workflows/release.yml``) runs ``plan``, which reads the
commits since the newest release tag reachable from the pushed commit. When
they call for a release, the workflow tags the three images of OilMillSoft
(``oilmillsoft-backend``, ``oilmillsoft-web``, ``oilmillsoft-ingestion``) and
packages the chart (``helm package --version --app-version``) with that
version, then creates the tag and the GitHub release with the notes written
here. One version for the whole monorepo.

What each commit releases (its header: pull requests are squash-merged, so
the header of a commit on ``main`` is the title of its pull request):

    feat                                     minor
    fix, perf, revert, build(deps)           patch
    ``type!:`` or a ``BREAKING CHANGE:`` footer
                                             major, minor while the version
                                             is 0.y.z (and for the first
                                             release)
    build, chore, ci, docs, refactor, style, test
                                             nothing

The release bumps by the largest of them.

The first release (no ``vX.Y.Z`` tag yet) is ``0.1.0``, whatever the commits
before it declare: the history of OilMillSoft before its first release has
breaking changes of versions that were never released. A forced major (a
manual run with ``bump=major``) makes it ``1.0.0``. Its notes do not list the
commits of that history, only how many they are.

The plan refuses to release (the workflow then publishes nothing) a commit
that a newer release tag already contains (a run older than that release),
and a version that a release tag outside the history of the commit equals or
exceeds (a tag pushed by hand, or a branch behind ``main``). A republished
tag must be in the history of the planned commit (the tip of ``main``): the
workflow skips the gate for it.

The news of a release (shown to the people who use the program: the banner
of the web app, the "Novità" page of the manual) come from the ``## Novità``
section of the body of each commit, which is the body of its squash-merged
pull request: its ``- `` bullets, in Italian, as plain text (no ``**``, no
backticks, links reduced to their text), at most 160 characters each. The
release notes open with them (``### Novità``), and ``novita`` writes the
history of every release that has some (``novita.json`` of the web image,
the manual page), from the release tags and the history of git.

Commands:

    version.py plan                   the next release (a dry run locally)
    version.py check-title "<title>"  what a pull request title releases
    version.py novita --format json|md [--version X.Y.Z] [--output FILE]
                                      the news of every release, newest first

Only the standard library: the workflows run it before installing anything.
"""

from __future__ import annotations

import argparse
import datetime as dt
import enum
import json
import os
import re
import subprocess
import sys
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass
from pathlib import Path

#: Commit types of commitlint's config-conventional (commitlint.config.mjs).
TYPES = frozenset(
    {
        "build",
        "chore",
        "ci",
        "docs",
        "feat",
        "fix",
        "perf",
        "refactor",
        "revert",
        "style",
        "test",
    }
)
#: Types that release a patch version (besides `build(deps)`).
PATCH_TYPES = frozenset({"fix", "perf", "revert"})
#: Scope of dependency updates (Renovate: `fix(deps)` for the image's
#: runtime dependencies, `chore(deps)` / `ci(deps)` for the tooling).
DEPS_SCOPE = "deps"
#: First version when the repository has no release tag yet; a forced major
#: (manual run, bump=major) makes it the second one. A breaking change in the
#: commits before the first release does not count: they were never released.
INITIAL_VERSION = "0.1.0"
INITIAL_MAJOR_VERSION = "1.0.0"

RELEASE_TAG = re.compile(r"^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$")
HEADER = re.compile(
    r"^(?P<type>\w+)(?:\((?P<scope>[^()\r\n]*)\))?(?P<bang>!)?: (?P<subject>.*\S)$"
)
#: Title of the pull requests opened by GitHub's "Revert" button.
GITHUB_REVERT = re.compile(r'^Revert "(?P<header>.+)"$')
#: Reference GitHub appends to the title of a squash-merged pull request.
PR_REFERENCE = re.compile(r"\s+\(#(?P<number>\d+)\)$")
BREAKING_FOOTER = re.compile(r"^BREAKING[ -]CHANGE: ?(?P<text>.*)$")
#: Start of a git trailer / Conventional Commits footer (ends a footer text).
FOOTER = re.compile(r"^[\w-]+(?:: | #)")

#: Heading of the news section of a pull request body (``## Novità``).
NEWS_HEADING = re.compile(r"^#{1,6}\s+novit[àa]\s*:?\s*#*\s*$", re.IGNORECASE)
#: Any Markdown heading: it ends the news section.
HEADING = re.compile(r"^#{1,6}(?:\s|$)")
#: A bullet of the news section.
NEWS_BULLET = re.compile(r"^[-*]\s+(?P<text>.*)$")
#: Longest news line, the ellipsis included.
NEWS_MAX_LENGTH = 160
ELLIPSIS = "…"
#: HTML comments (the hints of the pull request template).
HTML_COMMENT = re.compile(r"<!--.*?(?:-->|$)", re.DOTALL)
#: ``![alt](src)``, ``[text](url)``, ``[text][ref]``: the text (or alt) stays.
MARKDOWN_LINK = re.compile(r"!?\[(?P<text>[^\]]*)\](?:\([^)]*\)|\[[^\]]*\])")
#: ``<https://...>`` autolinks: the address stays, without the brackets.
AUTOLINK = re.compile(r"<(?P<url>[a-z][a-z0-9+.-]*:[^<>\s]*)>", re.IGNORECASE)
#: The time zone of the dates of the news (the mill's, as the program's).
NEWS_TIME_ZONE = "Europe/Rome"
ITALIAN_MONTHS = (
    "gennaio",
    "febbraio",
    "marzo",
    "aprile",
    "maggio",
    "giugno",
    "luglio",
    "agosto",
    "settembre",
    "ottobre",
    "novembre",
    "dicembre",
)


class ReleaseError(Exception):
    """The release cannot be planned (reported without a traceback)."""


class Bump(enum.IntEnum):
    """Version increment, ordered: the largest one of a release wins."""

    NONE = 0
    PATCH = 1
    MINOR = 2
    MAJOR = 3

    def __str__(self) -> str:
        return self.name.lower()

    @classmethod
    def parse(cls, value: str) -> Bump:
        """``auto`` / ``none`` / ``patch`` / ``minor`` / ``major``."""
        name = value.strip().lower()
        if name in {"", "auto"}:
            return cls.NONE
        try:
            return cls[name.upper()]
        except KeyError:
            raise ReleaseError(f"unknown bump level {value!r}") from None


@dataclass(frozen=True, order=True)
class Version:
    """A release version ``MAJOR.MINOR.PATCH`` (no pre-release, no build)."""

    major: int
    minor: int
    patch: int

    @classmethod
    def parse(cls, text: str) -> Version:
        found = cls.from_tag(text if text.startswith("v") else f"v{text}")
        if found is None:
            raise ReleaseError(f"{text!r} is not a version like 1.2.3")
        return found

    @classmethod
    def from_tag(cls, tag: str) -> Version | None:
        """The version of a release tag ``vX.Y.Z``; None for other tags."""
        match = RELEASE_TAG.match(tag)
        if match is None:
            return None
        major, minor, patch = (int(part) for part in match.groups())
        return cls(major, minor, patch)

    @property
    def tag(self) -> str:
        return f"v{self}"

    def __str__(self) -> str:
        return f"{self.major}.{self.minor}.{self.patch}"

    def bumped(self, bump: Bump) -> Version:
        if bump is Bump.MAJOR:
            return Version(self.major + 1, 0, 0)
        if bump is Bump.MINOR:
            return Version(self.major, self.minor + 1, 0)
        if bump is Bump.PATCH:
            return Version(self.major, self.minor, self.patch + 1)
        return self


@dataclass(frozen=True)
class Change:
    """One commit, as Conventional Commits sees it."""

    sha: str
    #: Lower-case type; empty for a commit that is not conventional.
    type: str
    scope: str
    subject: str
    pr: int | None = None
    breaking: bool = False
    #: Texts of the BREAKING CHANGE footers (may be empty).
    notes: tuple[str, ...] = ()
    #: Lines of the ``## Novità`` section, in Italian, for the people who use
    #: the program (plain text, at most 160 characters each).
    news: tuple[str, ...] = ()

    @property
    def bump(self) -> Bump:
        if self.breaking:
            return Bump.MAJOR
        if self.type == "feat":
            return Bump.MINOR
        if self.type in PATCH_TYPES:
            return Bump.PATCH
        if self.type == "build" and self.scope == DEPS_SCOPE:
            return Bump.PATCH
        return Bump.NONE

    @property
    def section(self) -> str:
        """Key of the release notes section listing this change."""
        if self.breaking:
            return "breaking"
        if self.scope == DEPS_SCOPE and self.type in {"fix", "build"}:
            return "deps"
        if self.type in {"feat", *PATCH_TYPES}:
            return self.type
        return "other"

    @property
    def header(self) -> str:
        """``type(scope): subject`` (no ``!``, no pull request reference)."""
        if not self.type:
            return self.subject
        scope = f"({self.scope})" if self.scope else ""
        return f"{self.type}{scope}: {self.subject}"


#: Release notes sections, in order.
SECTIONS = (
    ("breaking", "Breaking changes"),
    ("feat", "Features"),
    ("fix", "Bug fixes"),
    ("perf", "Performance"),
    ("revert", "Reverts"),
    ("deps", "Dependencies"),
    ("other", "Other changes"),
)


def footer_notes(lines: Iterable[str]) -> tuple[bool, tuple[str, ...]]:
    """Whether the body has BREAKING CHANGE footers, and their texts."""
    found = False
    notes: list[str] = []
    current: list[str] | None = None
    for line in lines:
        match = BREAKING_FOOTER.match(line)
        if match is not None:
            found = True
            if current is not None:
                notes.append(" ".join(current))
            current = [match["text"].strip()]
        elif current is not None:
            if not line.strip() or FOOTER.match(line):
                notes.append(" ".join(current))
                current = None
            else:
                current.append(line.strip())
    if current is not None:
        notes.append(" ".join(current))
    return found, tuple(note.strip() for note in notes if note.strip())


def clean_news(text: str) -> str:
    """A news line as plain text: no ``**``, backticks or links, one line, at
    most 160 characters (a longer one is cut and ends with «…»)."""
    text = MARKDOWN_LINK.sub(lambda match: match["text"], text)
    text = AUTOLINK.sub(lambda match: match["url"], text)
    text = text.replace("**", "").replace("`", "")
    text = " ".join(text.split())
    if len(text) > NEWS_MAX_LENGTH:
        text = text[: NEWS_MAX_LENGTH - len(ELLIPSIS)].rstrip() + ELLIPSIS
    return text


def news_section(body: str) -> tuple[str, ...]:
    """The bullets of the ``## Novità`` section of a commit (pull request)
    body, up to the next heading, cleaned by ``clean_news``.

    The lines after a bullet, indented or not (GitHub wraps a squash body at
    72 columns), continue it up to a blank line, a trailer or a code block;
    other lines are left out.
    """
    bullets: list[list[str]] = []
    #: The bullet an indented line continues (None after a paragraph).
    current: list[str] | None = None
    inside = False
    fenced = False
    for line in HTML_COMMENT.sub("", body).splitlines():
        stripped = line.strip()
        if stripped.startswith(("```", "~~~")):
            fenced = not fenced
            current = None
            continue
        if fenced:
            continue
        if NEWS_HEADING.match(stripped):
            inside = True
            continue
        if not inside:
            continue
        if HEADING.match(stripped):
            inside = False
            current = None
            continue
        bullet = NEWS_BULLET.match(line)
        if bullet is not None:
            # An empty bullet is left out, and no line continues it.
            current = [bullet["text"]] if bullet["text"].strip() else None
            if current is not None:
                bullets.append(current)
        elif current is not None and stripped and not FOOTER.match(stripped):
            current.append(stripped)
        else:
            # A blank line, a trailer or a paragraph ends the bullet above it.
            current = None
    items: list[str] = []
    for parts in bullets:
        item = clean_news(" ".join(parts))
        if item and item not in items:
            items.append(item)
    return tuple(items)


def parse_commit(sha: str, message: str) -> Change:
    """Parse a commit message (header, body and footers)."""
    lines = message.strip().splitlines() or [""]
    header = lines[0].strip()
    breaking_footer, notes = footer_notes(lines[1:])
    news = news_section("\n".join(lines[1:]))
    pr = None
    reference = PR_REFERENCE.search(header)
    if reference is not None:
        pr = int(reference["number"])
        header = header[: reference.start()]
    revert = GITHUB_REVERT.match(header)
    if revert is not None:
        return Change(
            sha, "revert", "", revert["header"], pr, breaking_footer, notes, news
        )
    match = HEADER.match(header)
    if match is None:
        # Not conventional: listed in the notes, never released by itself
        # (unless it declares a breaking change).
        return Change(sha, "", "", header, pr, breaking_footer, notes, news)
    return Change(
        sha=sha,
        type=match["type"].lower(),
        scope=(match["scope"] or "").strip(),
        subject=match["subject"].strip(),
        pr=pr,
        breaking=bool(match["bang"]) or breaking_footer,
        notes=notes,
        news=news,
    )


def release_news(changes: Iterable[Change]) -> tuple[str, ...]:
    """The news lines of a release, in the order of its changes (each once)."""
    items: list[str] = []
    for change in changes:
        items.extend(item for item in change.news if item not in items)
    return tuple(items)


def release_bump(changes: Iterable[Change], previous: Version | None) -> Bump:
    """The bump the changes call for (a breaking change is minor on 0.y.z and
    before the first release)."""
    bump = max((change.bump for change in changes), default=Bump.NONE)
    if bump is Bump.MAJOR and (previous is None or previous.major == 0):
        return Bump.MINOR
    return bump


@dataclass(frozen=True)
class Plan:
    """What the release workflow does for one commit."""

    sha: str
    previous: Version | None
    #: The version to publish; None when there is nothing to release.
    version: Version | None
    bump: Bump
    #: Create the tag and the GitHub release (False when republishing).
    new: bool
    #: Highest release of the history: the image tags `latest`, `X.Y` and `X`
    #: move to it (always True for a new release).
    latest: bool
    changes: tuple[Change, ...] = ()

    @property
    def release(self) -> bool:
        return self.version is not None

    def outputs(self) -> dict[str, str]:
        """``$GITHUB_OUTPUT`` entries (strings, "true" / "false" flags)."""
        flag = {True: "true", False: "false"}
        version = self.version
        return {
            "release": flag[self.release],
            "new": flag[self.new],
            "version": str(version) if version else "",
            "tag": version.tag if version else "",
            "previous": self.previous.tag if self.previous else "",
            "bump": str(self.bump),
            "sha": self.sha,
            # The `sha-<short>` image tag (7 characters, like `git log`).
            "short_sha": self.sha[:7],
            "latest": flag[self.latest],
            # The `X` image tag only exists from 1.0.0 on (0.y.z is unstable).
            "stable": flag[bool(version and version.major >= 1)],
        }


#: What a release tag outside the history of the planned commit means.
OFF_HISTORY = (
    "on a branch, rebase it on main first; on main, that tag was pushed "
    "outside the release workflow (see RELEASE.md)"
)


def plan_release(
    changes: Sequence[Change],
    *,
    sha: str,
    previous: Version | None,
    existing: Collection[Version] = (),
    already_tagged: str = "",
    forced: Bump = Bump.NONE,
    initial: Version | None = None,
) -> Plan:
    """The next release after ``previous`` for ``changes``.

    ``previous``: the highest release tag in the history of ``sha``;
    ``existing``: every release tag of the repository (in that history or
    not); ``already_tagged``: a release tag already on ``sha``; ``forced``:
    the minimum bump asked for by hand (literal: a forced major on 0.y.z
    releases 1.0.0).
    """
    bump = max(release_bump(changes, previous), forced)
    if already_tagged:
        if forced:
            raise ReleaseError(
                f"{sha[:12]} is already released as {already_tagged}: "
                "republish that tag instead of cutting a new release"
            )
        bump = Bump.NONE
    if bump is Bump.NONE:
        return Plan(sha, previous, None, bump, False, False, tuple(changes))
    if previous is None:
        default = INITIAL_MAJOR_VERSION if forced is Bump.MAJOR else INITIAL_VERSION
        version = initial or Version.parse(default)
    else:
        version = previous.bumped(bump)
    # The tags in the history of sha are at most `previous`: a tag from the
    # next version up is elsewhere. The workflow never publishes a version
    # below an existing release tag, so stop here and say why.
    if version in existing:
        raise ReleaseError(
            f"the next version {version.tag} already exists as a tag outside "
            f"the history of {sha[:12]}: {OFF_HISTORY}"
        )
    higher = max((other for other in existing if other > version), default=None)
    if higher is not None:
        raise ReleaseError(
            f"{higher.tag} is higher than the next version {version.tag} but "
            f"outside the history of {sha[:12]}: {OFF_HISTORY}"
        )
    return Plan(sha, previous, version, bump, True, True, tuple(changes))


def republished_version(tag: str, existing: Collection[Version]) -> Version:
    """The version of ``tag``, which must be an existing release tag."""
    version = Version.from_tag(tag.strip())
    if version is None:
        raise ReleaseError(f"{tag!r} is not a release tag like v1.2.3")
    if version not in existing:
        raise ReleaseError(f"there is no release tag {version.tag}")
    return version


def plan_republish(
    version: Version,
    *,
    sha: str,
    existing: Collection[Version],
    merged: Collection[Version] | None = None,
    head: str = "main",
) -> Plan:
    """Publish the image and the chart of an existing release again.

    ``merged``: the release tags in the history of ``head``, the tip of
    main (default: ``existing``). The release is the latest when no tag of
    that history is higher; a higher tag elsewhere would keep `latest` away
    from it, which the workflow refuses.
    """
    released = existing if merged is None else merged
    latest = all(version >= other for other in released)
    higher = max((other for other in existing if other > version), default=None)
    if latest and higher is not None:
        raise ReleaseError(
            f"{higher.tag} is higher than {version.tag} but outside the history "
            f"of {head[:12]}, so `latest` cannot move to {version.tag}: "
            f"{OFF_HISTORY}"
        )
    return Plan(sha, None, version, Bump.NONE, False, latest)


# ---------------------------------------------------------------------------
# Release notes
# ---------------------------------------------------------------------------
def _links(change: Change, repo_url: str | None) -> str:
    refs = []
    if change.pr is not None:
        pr = f"#{change.pr}"
        refs.append(f"[{pr}]({repo_url}/pull/{change.pr})" if repo_url else pr)
    if change.sha:
        short = change.sha[:7]
        refs.append(f"[{short}]({repo_url}/commit/{change.sha})" if repo_url else short)
    return f" ({', '.join(refs)})" if refs else ""


def _entry(change: Change, section: str, repo_url: str | None) -> list[str]:
    if section in {"breaking", "other"}:
        text = change.header
    elif section == "deps" or not change.scope:
        text = change.subject
    else:
        text = f"**{change.scope}:** {change.subject}"
    lines = [f"- {text}{_links(change, repo_url)}"]
    lines.extend(f"  {note}" for note in change.notes)
    return lines


def render_notes(
    plan: Plan,
    *,
    repo_url: str | None = None,
    images: Sequence[str] = (),
    chart: str | None = None,
) -> str:
    """Markdown release notes: the changes grouped by type, how to install."""
    if plan.version is None:
        raise ReleaseError("nothing to release")
    version = plan.version
    lines: list[str] = []
    news = release_news(plan.changes)
    if news:
        # In Italian, for the people who use the program (the pull requests'
        # "## Novità" sections).
        lines.extend(["### Novità", ""])
        lines.extend(f"- {item}" for item in news)
        lines.append("")
    if plan.previous is None:
        # The whole history of the repository: too long for the notes (and for
        # the body of a GitHub release).
        history = f"[history]({repo_url}/commits/{version.tag})" if repo_url else "history"
        lines.extend(
            [
                f"First release of OilMillSoft, from the {len(plan.changes)} commits "
                f"of its {history}: they are not listed here.",
                "",
            ]
        )
    else:
        grouped: dict[str, list[Change]] = {key: [] for key, _ in SECTIONS}
        for change in plan.changes:
            grouped[change.section].append(change)
        for key, title in SECTIONS:
            if grouped[key]:
                lines.extend([f"### {title}", ""])
                for change in grouped[key]:
                    lines.extend(_entry(change, key, repo_url))
                lines.append("")
        if not plan.changes:
            lines.extend(["No changes since the previous release.", ""])
    if images or chart:
        lines.extend(["### Install", "", "```bash"])
        for image in images:
            lines.append(f"docker pull {image}:{version}")
        if chart:
            lines.append(
                f"helm upgrade --install oilmillsoft {chart} --version {version} "
                "-f values.yaml  # docs/deploy/kubernetes.md"
            )
        lines.extend(["```", ""])
    if plan.previous and repo_url:
        compare = f"{repo_url}/compare/{plan.previous.tag}...{version.tag}"
        lines.extend([f"**Full changelog**: {compare}", ""])
    return "\n".join(lines).rstrip() + "\n"


def render_summary(plan: Plan) -> str:
    """A short Markdown account of the plan (workflow logs and summary)."""
    since = plan.previous.tag if plan.previous else "the first commit"
    counts: dict[str, int] = {}
    for change in plan.changes:
        kind = change.type or "other"
        counts[kind] = counts.get(kind, 0) + 1
    kinds = ", ".join(f"{n} {kind}" for kind, n in sorted(counts.items()))
    lines = [f"- commit: `{plan.sha[:12]}`"]
    if plan.new or not plan.release:
        lines.append(f"- commits since {since}: {len(plan.changes)} ({kinds or '-'})")
    if plan.version is None:
        lines.append(
            "- **no release**: no feat, fix, perf, revert, build(deps) "
            "or breaking change"
        )
    elif plan.new:
        lines.append(f"- **release {plan.version.tag}** ({plan.bump} bump)")
    else:
        lines.append(f"- **republish {plan.version.tag}** (no new tag or release)")
    if plan.version is not None:
        lines.append(f"- moves `latest`: {'yes' if plan.latest else 'no'}")
    return "\n".join(lines) + "\n"


# ---------------------------------------------------------------------------
# Pull request titles
# ---------------------------------------------------------------------------
def check_title(title: str) -> tuple[bool, str]:
    """Whether a pull request title is a valid commit header, and why."""
    header = title.strip()
    if GITHUB_REVERT.match(header):
        return True, "a **patch** release (revert)"
    match = HEADER.match(header)
    if match is None:
        return False, (
            "not a Conventional Commits header `type(scope): description`, "
            "e.g. `fix(queue): keep the ticket number after a refused move`"
        )
    kind = match["type"]
    if kind not in TYPES:
        allowed = ", ".join(sorted(TYPES))
        return False, f"unknown type `{kind}` (allowed, lower case: {allowed})"
    change = parse_commit("", header)
    impact = {
        Bump.NONE: "**no release**",
        Bump.PATCH: "a **patch** release",
        Bump.MINOR: "a **minor** release",
        Bump.MAJOR: "a **major** release (minor while the version is 0.y.z)",
    }[change.bump]
    return True, f"{impact} (`{change.header}`)"


# ---------------------------------------------------------------------------
# git
# ---------------------------------------------------------------------------
class Git:
    """The few git queries the plan needs (``repo``: the working tree)."""

    def __init__(self, repo: Path | None = None) -> None:
        self.repo = repo

    def __call__(self, *args: str) -> str:
        return self.run(*args).stdout

    def run(
        self, *args: str, ok: Collection[int] = (0,)
    ) -> subprocess.CompletedProcess[str]:
        """Run ``git args``; an exit status outside ``ok`` is an error."""
        result = subprocess.run(
            ["git", *args],
            cwd=self.repo,
            check=False,
            capture_output=True,
            text=True,
            timeout=120,
        )
        if result.returncode not in ok:
            detail = result.stderr.strip() or result.stdout.strip()
            raise ReleaseError(f"git {' '.join(args)} failed: {detail}")
        return result

    def resolve(self, ref: str) -> str:
        return self(
            "rev-parse", "--verify", "--end-of-options", f"{ref}^{{commit}}"
        ).strip()

    def is_ancestor(self, ancestor: str, descendant: str) -> bool:
        """Whether commit ``ancestor`` is in the history of ``descendant``."""
        result = self.run(
            "merge-base", "--is-ancestor", ancestor, descendant, ok=(0, 1)
        )
        return result.returncode == 0

    def is_shallow(self) -> bool:
        return self("rev-parse", "--is-shallow-repository").strip() == "true"

    def release_tags(self, *options: str) -> dict[Version, str]:
        """Release tags (``vX.Y.Z``), filtered by `git tag` ``options``."""
        found: dict[Version, str] = {}
        for name in self("tag", "--list", *options, "v*").split():
            version = Version.from_tag(name)
            if version is not None:
                found[version] = name
        return found

    def tag_time(self, name: str) -> int:
        """When a tag was made (Unix time): the tagger's date of an annotated
        tag, the committer's date of its commit for a lightweight one (the
        tags of GitHub releases)."""
        return int(
            self(
                "for-each-ref", "--format=%(creatordate:unix)", f"refs/tags/{name}"
            ).strip()
        )

    def commit_time(self, sha: str) -> int:
        """The committer's date of a commit (Unix time)."""
        return int(self("log", "-1", "--format=%ct", sha, "--").strip())

    def changes(self, revisions: str) -> list[Change]:
        """The commits of ``revisions`` (newest first, merges left out)."""
        output = self("log", "-z", "--no-merges", "--format=%H%n%B", revisions)
        changes = []
        for record in output.split("\0"):
            sha, _, message = record.strip("\n").partition("\n")
            if sha:
                changes.append(parse_commit(sha, message))
        return changes


def plan_from_git(
    git: Git, *, ref: str = "HEAD", forced: Bump = Bump.NONE, republish: str = ""
) -> Plan:
    if git.is_shallow():
        raise ReleaseError(
            "the clone is shallow: the plan needs every commit and tag "
            "(actions/checkout with fetch-depth: 0)"
        )
    existing = git.release_tags()
    head = git.resolve(ref)
    if republish:
        # Validated before git sees it.
        version = republished_version(republish, existing)
        sha = git.resolve(f"refs/tags/{version.tag}")
        # The workflow skips the gate for a republished tag: its commit must
        # be one that reached main (and passed the gate there).
        if not git.is_ancestor(sha, head):
            raise ReleaseError(
                f"{version.tag} ({sha[:12]}) is not in the history of "
                f"{head[:12]}: only a release of main can be published again"
            )
        return plan_republish(
            version,
            sha=sha,
            existing=existing,
            merged=git.release_tags("--merged", head),
            head=head,
        )
    sha = head
    here = git.release_tags("--points-at", sha)
    # A release cut from a later commit contains this one: this run is older
    # than that release (e.g. "Re-run all jobs" of an old run).
    newer = sorted(set(git.release_tags("--contains", sha)) - set(here))
    if newer:
        raise ReleaseError(
            f"{sha[:12]} is already in the release {newer[0].tag}, tagged on "
            "a later commit: this run is older than that release and has "
            "nothing to publish"
        )
    reachable = git.release_tags("--merged", sha)
    previous = max(reachable, default=None)
    revisions = f"{reachable[previous]}..{sha}" if previous else sha
    return plan_release(
        git.changes(revisions),
        sha=sha,
        previous=previous,
        existing=existing,
        already_tagged=", ".join(here[version] for version in sorted(here)),
        forced=forced,
    )


# ---------------------------------------------------------------------------
# The news of every release (novita.json, the manual page)
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class ReleaseNews:
    """The news lines of one release, with the date of its tag."""

    version: Version
    date: dt.date
    items: tuple[str, ...]


def _last_sunday(year: int, month: int) -> dt.date:
    last = dt.date(year + month // 12, month % 12 + 1, 1) - dt.timedelta(days=1)
    return last - dt.timedelta(days=(last.weekday() - 6) % 7)


def rome_offset(moment: dt.datetime) -> dt.timedelta:
    """The UTC offset of Italy at ``moment`` (aware), by the EU rule: summer
    time from 01:00 UTC of the last Sunday of March to 01:00 UTC of the last
    Sunday of October. Used only without the time zone database."""
    year = moment.year
    start = dt.datetime.combine(
        _last_sunday(year, 3), dt.time(1), tzinfo=dt.timezone.utc
    )
    end = dt.datetime.combine(
        _last_sunday(year, 10), dt.time(1), tzinfo=dt.timezone.utc
    )
    return dt.timedelta(hours=2 if start <= moment < end else 1)


def local_date(timestamp: int) -> dt.date:
    """The day of a Unix time in Europe/Rome."""
    moment = dt.datetime.fromtimestamp(timestamp, dt.timezone.utc)
    try:
        from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
    except ImportError:  # pragma: no cover - Python < 3.9
        return (moment + rome_offset(moment)).date()
    try:
        return moment.astimezone(ZoneInfo(NEWS_TIME_ZONE)).date()
    except ZoneInfoNotFoundError:
        # No tz database (a slim image without tzdata): the same day by rule.
        return (moment + rome_offset(moment)).date()


def news_from_git(
    git: Git, *, ref: str = "HEAD", version: Version | None = None
) -> list[ReleaseNews]:
    """The news of every release tag in the history of ``ref``, newest first,
    only those with some. ``version``: the release being cut, not tagged yet:
    the commits after the latest tag, with the date of ``ref``'s commit (the
    date its lightweight tag will have)."""
    if git.is_shallow():
        raise ReleaseError(
            "the clone is shallow: the news need every commit and tag "
            "(actions/checkout with fetch-depth: 0)"
        )
    sha = git.resolve(ref)
    reachable = git.release_tags("--merged", sha)
    releases: list[ReleaseNews] = []
    previous: str | None = None
    for tagged in sorted(reachable):
        name = reachable[tagged]
        revisions = f"{previous}..{name}" if previous else name
        items = release_news(git.changes(revisions))
        releases.append(ReleaseNews(tagged, local_date(git.tag_time(name)), items))
        previous = name
    if version is not None and version not in reachable:
        latest = max(reachable, default=None)
        if latest is not None and version < latest:
            raise ReleaseError(
                f"{version.tag} is older than the release {latest.tag} in the "
                f"history of {sha[:12]}"
            )
        revisions = f"{reachable[latest]}..{sha}" if latest else sha
        items = release_news(git.changes(revisions))
        releases.append(ReleaseNews(version, local_date(git.commit_time(sha)), items))
    return [release for release in reversed(releases) if release.items]


def render_news_json(releases: Sequence[ReleaseNews]) -> str:
    """``{"versions": [{"version", "date", "items"}]}``, newest first."""
    data = {
        "versions": [
            {
                "version": str(release.version),
                "date": release.date.isoformat(),
                "items": list(release.items),
            }
            for release in releases
        ]
    }
    return json.dumps(data, ensure_ascii=False, indent=2) + "\n"


#: Characters Markdown (and HTML) would read in a news line.
MARKDOWN_SPECIAL = re.compile(r"([\\`*_\[\]<>{}|~&])")
#: A line start that Markdown would read as a heading, a list or a quote.
MARKDOWN_BLOCK_START = re.compile(r"^(#|[-+>]|\d+[.)])")


def _markdown_text(text: str) -> str:
    escaped = MARKDOWN_SPECIAL.sub(r"\\\1", text)
    return MARKDOWN_BLOCK_START.sub(lambda m: m[0][:-1] + "\\" + m[0][-1], escaped)


def italian_date(day: dt.date) -> str:
    return f"{day.day} {ITALIAN_MONTHS[day.month - 1]} {day.year}"


def render_news_markdown(releases: Sequence[ReleaseNews]) -> str:
    """The "Novità" page of the manual (docs/manuale, Starlight)."""
    lines = [
        "---",
        "title: Novità",
        "description: Che cosa cambia per chi usa il gestionale, versione per versione.",
        "---",
        "",
        (
            "<!-- Generata da scripts/release/version.py novita alla pubblicazione"
            " del manuale: non modificarla a mano. -->"
        ),
        "",
    ]
    if not releases:
        lines.extend(["Nessuna versione ha ancora novità.", ""])
    else:
        lines.extend(["Le novità di ogni versione, dalla più recente.", ""])
    for release in releases:
        lines.extend(
            [
                f"## Versione {release.version}",
                "",
                f"Pubblicata il {italian_date(release.date)}.",
                "",
            ]
        )
        lines.extend(f"- {_markdown_text(item)}" for item in release.items)
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"


# ---------------------------------------------------------------------------
# Command line
# ---------------------------------------------------------------------------
def default_repo_url() -> str | None:
    """``https://github.com/<owner>/<repo>`` inside GitHub Actions."""
    server = os.environ.get("GITHUB_SERVER_URL")
    repository = os.environ.get("GITHUB_REPOSITORY")
    return f"{server}/{repository}" if server and repository else None


def _append(path: Path | None, text: str) -> None:
    if path is not None:
        with path.open("a", encoding="utf-8") as fh:
            fh.write(text)


def _error(message: str) -> int:
    if os.environ.get("GITHUB_ACTIONS") == "true":
        print(f"::error::{message}")
    print(f"error: {message}", file=sys.stderr)
    return 1


def command_plan(args: argparse.Namespace) -> int:
    # Only an empty --republish means "no republish": anything else (even
    # blanks) must be a release tag, or the run stops before any release.
    plan = plan_from_git(
        Git(args.repo),
        ref=args.ref,
        forced=Bump.parse(args.bump),
        republish=args.republish,
    )
    summary = render_summary(plan)
    print(summary)
    _append(args.summary_file, f"### Release plan\n\n{summary}\n")
    outputs = "".join(f"{key}={value}\n" for key, value in plan.outputs().items())
    _append(args.github_output, outputs)
    if plan.release and plan.new:
        notes = render_notes(
            plan, repo_url=args.repo_url, images=args.image or (), chart=args.chart
        )
        print(notes)
        if args.notes_file is not None:
            args.notes_file.write_text(notes, encoding="utf-8")
    return 0


def command_novita(args: argparse.Namespace) -> int:
    version = Version.parse(args.version) if args.version else None
    releases = news_from_git(Git(args.repo), ref=args.ref, version=version)
    render = render_news_json if args.format == "json" else render_news_markdown
    text = render(releases)
    if args.output is None:
        sys.stdout.write(text)
    else:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(text, encoding="utf-8")
        count = sum(len(release.items) for release in releases)
        print(f"{args.output}: {len(releases)} versions, {count} news lines")
    return 0


def command_check_title(args: argparse.Namespace) -> int:
    ok, explanation = check_title(args.title)
    if ok:
        print(f"Once squash-merged, this pull request makes {explanation}.")
        return 0
    return _error(f"pull request title: {explanation}")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=__doc__.split("\n\n")[0],
        epilog="Bump rules and workflow: see the module docstring and RELEASE.md.",
    )
    commands = parser.add_subparsers(dest="command", required=True)

    plan = commands.add_parser("plan", help="the next release of a commit")
    plan.add_argument("--repo", type=Path, help="git working tree (default: cwd)")
    plan.add_argument("--ref", default="HEAD", help="commit to release (HEAD)")
    plan.add_argument(
        "--bump",
        default="auto",
        choices=["auto", "patch", "minor", "major"],
        help="minimum bump: release at least this level (auto: from commits)",
    )
    plan.add_argument(
        "--republish",
        default="",
        metavar="TAG",
        help="plan publishing an existing release tag again (no new release)",
    )
    plan.add_argument("--repo-url", default=default_repo_url())
    plan.add_argument(
        "--image",
        action="append",
        help="image repository named in the notes (repeat it for each image)",
    )
    plan.add_argument("--chart", help="OCI chart reference named in the notes")
    plan.add_argument("--notes-file", type=Path, help="write the release notes")
    plan.add_argument("--github-output", type=Path, help="append key=value lines")
    plan.add_argument("--summary-file", type=Path, help="append a Markdown summary")
    plan.set_defaults(handler=command_plan)

    title = commands.add_parser("check-title", help="lint a pull request title")
    title.add_argument("title")
    title.set_defaults(handler=command_check_title)

    novita = commands.add_parser(
        "novita", help="the news of every release (novita.json, the manual page)"
    )
    novita.add_argument("--repo", type=Path, help="git working tree (default: cwd)")
    novita.add_argument("--ref", default="HEAD", help="history to read (HEAD)")
    novita.add_argument(
        "--format",
        required=True,
        choices=["json", "md"],
        help="json: novita.json of the web image; md: the manual page",
    )
    novita.add_argument(
        "--version",
        metavar="X.Y.Z",
        help="the release being cut (no tag yet): its news at the top",
    )
    novita.add_argument("--output", type=Path, help="write here (default: stdout)")
    novita.set_defaults(handler=command_novita)
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        return args.handler(args)
    except ReleaseError as exc:
        return _error(str(exc))


if __name__ == "__main__":
    sys.exit(main())
