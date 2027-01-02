"""The release workflows keep the invariants that RELEASE.md promises.

release.yml publishes; release-dry-run.yml rehearses it on pull requests. Their copies (the guard
of the jobs that push, the build tools, the build inputs) are kept in step by these tests, not by
the comments. Every workflow checks what it downloads from a GitHub release against a sha256
written in it, which Renovate updates with the version. Run with ``python -m pytest
scripts/release`` (pytest and PyYAML); the Lint job of ci.yml runs this file on every pull
request.
"""

import json
import re
from pathlib import Path

import pytest

yaml = pytest.importorskip("yaml")

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = ROOT / ".github" / "workflows"
GUARD = "No release in the way"
COMPONENTS = ["backend", "web", "ingestion"]
PLATFORMS = ["linux/amd64", "linux/arm64"]


def load(name):
    return yaml.safe_load((WORKFLOWS / name).read_text(encoding="utf-8"))


RELEASE = load("release.yml")
DRY_RUN = load("release-dry-run.yml")


def step(job, name):
    found = [s for s in job["steps"] if s.get("name", "").startswith(name)]
    assert len(found) == 1, f"one step '{name}' expected in {job.get('name')}"
    return found[0]


def pushing_jobs():
    return {
        name: job
        for name, job in RELEASE["jobs"].items()
        if "write" in (job.get("permissions") or {}).get("packages", "")
        or (job.get("permissions") or {}).get("contents") == "write"
    }


def test_every_job_that_pushes_opens_with_the_same_guard():
    jobs = pushing_jobs()

    assert set(jobs) == {"image", "index", "publish"}
    openings = [job["steps"][:2] for job in jobs.values()]
    assert all(opening == openings[0] for opening in openings)
    checkout, guard = openings[0]
    # the script of this workflow's commit: a republished tag may predate it
    assert checkout["uses"].startswith("actions/checkout@")
    assert checkout["with"]["ref"] == "${{ github.sha }}"
    assert checkout["with"]["persist-credentials"] is False
    assert guard["name"] == GUARD
    assert guard["run"] == f"{checkout['with']['path']}/scripts/release/guard.sh"
    assert set(guard["env"]) == {"GH_TOKEN", "TAG", "NEW", "LATEST"}


def test_only_publish_creates_tags_and_releases():
    writers = [
        name
        for name, job in RELEASE["jobs"].items()
        if (job.get("permissions") or {}).get("contents") == "write"
    ]

    assert writers == ["publish"]
    assert RELEASE["permissions"] == {}
    assert DRY_RUN["permissions"] == {}
    for job in DRY_RUN["jobs"].values():
        assert "write" not in str(job.get("permissions", {}))


def test_publish_tags_the_images_before_the_chart_and_the_release_last():
    names = [s["name"] for s in RELEASE["jobs"]["publish"]["steps"]]

    assert names.index("Tag the images") < names.index("Push the chart to GHCR (OCI)")
    assert names.index("Sign the OCI chart (keyless)") < names.index("Create the tag and the release")
    assert names[-1] == "Create the tag and the release"


def test_the_dry_run_uses_the_build_tools_of_the_release():
    for key in ("BUILDKIT_IMAGE", "SBOM_GENERATOR", "HELM_VERSION", "PYTHON_VERSION", "CHART_PATH"):
        assert DRY_RUN["env"][key] == RELEASE["env"][key], key


def test_every_component_is_built_natively_for_both_platforms():
    for workflow, job in ((RELEASE, "image"), (DRY_RUN, "images")):
        matrix = workflow["jobs"][job]["strategy"]["matrix"]
        assert matrix["component"] == COMPONENTS
        assert matrix["platform"] == PLATFORMS
        runners = {i["platform"]: i["runner"] for i in matrix["include"] if "runner" in i}
        assert runners == {"linux/amd64": "ubuntu-24.04", "linux/arm64": "ubuntu-24.04-arm"}
        builds = {i["component"]: (i["context"], i["file"], i["target"]) for i in matrix["include"] if "component" in i}
        assert builds == {
            "backend": ("apps/backend", "apps/backend/Dockerfile", ""),
            "web": (".", "apps/web-ui/Dockerfile", "prod"),
            "ingestion": ("services/ingestion", "services/ingestion/Dockerfile", ""),
        }


def test_the_dry_run_builds_with_the_inputs_of_the_release():
    release = step(RELEASE["jobs"]["image"], "Build (")["with"]
    dry_run = step(DRY_RUN["jobs"]["images"], "Build and push by digest")["with"]

    for key in ("context", "file", "target", "platforms", "tags", "outputs", "provenance", "attests"):
        assert key in release and key in dry_run, key
    for key in ("context", "file", "target", "platforms", "provenance", "attests", "no-cache"):
        assert dry_run[key] == release[key], key
    # the release builds first and pushes in the next steps; the dry run does both at once
    assert release["outputs"] == dry_run["outputs"].replace("push=true", "push=false")
    assert release["no-cache"] is True
    assert release["provenance"] == "mode=max"


def build_args(text):
    return dict(line.split("=", 1) for line in text.splitlines() if line)


def test_the_images_know_the_release_they_are_built_for():
    release = build_args(step(RELEASE["jobs"]["image"], "Build (")["with"]["build-args"])
    dry_run = build_args(step(DRY_RUN["jobs"]["images"], "Build and push by digest")["with"]["build-args"])

    # the plan's version and released commit, not those of this run (a republished tag)
    assert release == {
        "OILMILL_VERSION": "${{ needs.version.outputs.version }}",
        "OILMILL_COMMIT": "${{ needs.version.outputs.short-sha }}",
    }
    assert RELEASE["jobs"]["version"]["outputs"]["short-sha"] == "${{ steps.plan.outputs.short_sha }}"
    assert dry_run == {"OILMILL_VERSION": "${{ env.DRY_RUN_VERSION }}", "OILMILL_COMMIT": "${{ env.DRY_RUN_COMMIT }}"}
    # every image takes them, and a build without them is «sviluppo»
    matrix = RELEASE["jobs"]["image"]["strategy"]["matrix"]
    for dockerfile in (i["file"] for i in matrix["include"] if "file" in i):
        text = (ROOT / dockerfile).read_text(encoding="utf-8")
        assert "ARG OILMILL_VERSION=sviluppo\nARG OILMILL_COMMIT=\n" in text, dockerfile
    checked = step(DRY_RUN["jobs"]["images"], "The image knows its version")
    assert checked["env"]["DIGEST"] == "${{ steps.build.outputs.digest }}"


def test_the_release_retries_only_the_push_of_its_build():
    job = RELEASE["jobs"]["image"]
    build = step(job, "Build (")
    attempts = [step(job, f"Push by digest (attempt {n})") for n in (1, 2, 3)]

    # the same inputs as the build, from its cache (no no-cache), pushed
    expected = {key: value for key, value in build["with"].items() if key != "no-cache"}
    expected["outputs"] = build["with"]["outputs"].replace("push=false", "push=true")
    assert all(attempt["uses"] == build["uses"] for attempt in attempts)
    assert all(attempt["with"] == expected for attempt in attempts)
    # never more than three, each one only after the previous failed; the last one fails the job
    assert "if" not in attempts[0] and "if" not in build
    assert [a.get("if") for a in attempts[1:]] == ["steps.push1.outcome == 'failure'", "steps.push2.outcome == 'failure'"]
    assert [a.get("continue-on-error", False) for a in attempts] == [True, True, False]
    assert "continue-on-error" not in build
    names = [s["name"] for s in job["steps"]]
    assert names.index(build["name"]) < names.index(attempts[0]["name"])
    # the digest of the push that worked, for the smoke test and the index
    digest = step(job, "Digest of the push")
    assert digest["id"] == "build"
    assert " ".join(digest["env"]["DIGEST"].split()) == (
        "${{ steps.push1.outcome == 'success' && steps.push1.outputs.digest || "
        "steps.push2.outcome == 'success' && steps.push2.outputs.digest || "
        "steps.push3.outputs.digest }}"
    )
    assert step(job, "Smoke test the pushed image")["env"]["DIGEST"] == "${{ steps.build.outputs.digest }}"
    assert step(job, "Digest of the component and platform")["env"]["DIGEST"] == "${{ steps.build.outputs.digest }}"


def test_both_smoke_test_the_pushed_image():
    for workflow, job in ((RELEASE, "image"), (DRY_RUN, "images")):
        run = step(workflow["jobs"][job], "Smoke test the pushed image")["run"]
        assert 'scripts/release/smoke-test-image.sh "$COMPONENT" "$IMAGE@$DIGEST" "$PLATFORM"' in run


def test_the_index_has_both_platforms_and_is_signed():
    steps = RELEASE["jobs"]["index"]["steps"]
    names = [s["name"] for s in steps]

    assert RELEASE["jobs"]["index"]["strategy"]["matrix"]["component"] == COMPONENTS
    assert '"linux/amd64 linux/arm64"' in step(RELEASE["jobs"]["index"], "Push the index by digest")["run"]
    assert names.index("Attest the build provenance") < names.index("Sign the image (keyless)")


def test_the_chart_is_checked_against_every_image_of_its_release():
    for workflow, job, step_name in (
        (RELEASE, "chart", "Package the chart"),
        (DRY_RUN, "plan", "Package and push the chart"),
    ):
        run = step(workflow["jobs"][job], step_name)["run"]
        assert "for component in backend web ingestion; do" in run
        assert "ingestion.enabled=true" in run


def test_the_release_needs_the_gate():
    assert RELEASE["jobs"]["gate"]["uses"] == "./.github/workflows/ci.yml"
    assert RELEASE["jobs"]["version"]["needs"] == "gate"
    # a skipped gate only for a manual run with a tag, which plans a republish (never new)
    condition = " ".join(RELEASE["jobs"]["version"]["if"].split())
    assert condition == (
        "${{ !cancelled() && (needs.gate.result == 'success' || "
        "(needs.gate.result == 'skipped' && github.event_name == 'workflow_dispatch' && inputs.tag != '')) }}"
    )
    plan = step(RELEASE["jobs"]["version"], "Plan the release")
    assert plan["env"]["REPUBLISH"] == "${{ inputs.tag }}"
    assert '--republish "$REPUBLISH"' in plan["run"]
    assert set(RELEASE["jobs"]["publish"]["needs"]) == {"version", "index", "chart"}


def test_a_nightly_run_releases_what_a_failed_gate_left_behind():
    # PyYAML reads the key `on` as True
    triggers = RELEASE[True]
    assert triggers["push"] == {"branches": ["main"]}
    assert len(triggers["schedule"]) == 1
    # the nightly run is gated and plans from the commits (bump auto, no republish)
    assert RELEASE["jobs"]["gate"]["if"] == "github.event_name != 'workflow_dispatch' || inputs.tag == ''"
    plan = step(RELEASE["jobs"]["version"], "Plan the release")
    assert plan["env"]["BUMP"] == "${{ inputs.bump || 'auto' }}"


def test_the_chart_pins_the_signed_indexes_of_its_release():
    chart = RELEASE["jobs"]["chart"]

    assert chart["needs"] == ["version", "index"]
    assert "needs.index.result == 'success'" in chart["if"]
    for component in COMPONENTS:
        assert chart["env"][f"DIGEST_{component.upper()}"] == f"${{{{ needs.index.outputs.digest-{component} }}}}"
        assert RELEASE["jobs"]["index"]["outputs"][f"digest-{component}"] == f"${{{{ steps.index.outputs.{component} }}}}"
    scripts, released = chart["steps"][0], chart["steps"][1]
    # the script of this workflow's commit, the chart of the released one
    assert scripts == RELEASE["jobs"]["publish"]["steps"][0]
    assert released["with"]["ref"] == "${{ needs.version.outputs.sha }}"
    run = step(chart, "Package the chart")["run"]
    assert f"python3 {scripts['with']['path']}/scripts/release/pin_chart_images.py" in run
    for component in COMPONENTS:
        assert f'--digest "{component}=$DIGEST_{component.upper()}"' in run
    assert run.index("pin_chart_images.py") < run.index("helm package")
    assert 'image="$image@${!digest_var}"' in run


# --- The signer, and the provenance of the release assets (Scorecard: Signed-Releases) ----------

SIGNER = "${{ github.server_url }}/${{ github.repository }}/.github/workflows/release.yml@refs/heads/main"
# the subject that the users (RELEASE.md) and Flux (docs/deploy/kubernetes.md) verify
SIGNER_REGEXP = r"^https://github\.com/lucaam/oilmillsoft/\.github/workflows/release\.yml@refs/heads/main$"
PROVENANCE_SCRIPT = "scripts/release/provenance-asset.sh"


def test_the_signer_is_the_identity_that_the_users_and_flux_verify():
    assert RELEASE["env"]["SIGNER_IDENTITY"] == DRY_RUN["env"]["SIGNER_IDENTITY"] == SIGNER
    assert (WORKFLOWS / "release.yml").is_file()
    assert re.fullmatch(SIGNER_REGEXP, "https://github.com/lucaam/oilmillsoft/.github/workflows/release.yml@refs/heads/main")
    release_md = (ROOT / "RELEASE.md").read_text(encoding="utf-8")
    kubernetes_md = (ROOT / "docs/deploy/kubernetes.md").read_text(encoding="utf-8")
    assert f"--certificate-identity-regexp '{SIGNER_REGEXP}'" in release_md
    assert f"subject: {SIGNER_REGEXP}" in kubernetes_md


def test_only_the_jobs_that_sign_get_an_oidc_token():
    signers = {name for name, job in RELEASE["jobs"].items() if (job.get("permissions") or {}).get("id-token") == "write"}
    attesters = {name for name, job in RELEASE["jobs"].items() if (job.get("permissions") or {}).get("attestations") == "write"}

    # docs: deploy-pages authenticates with it
    assert signers == {"index", "chart", "publish", "docs"}
    assert attesters == {"index", "chart", "publish"}
    assert RELEASE["jobs"]["chart"]["permissions"] == {"contents": "read", "id-token": "write", "attestations": "write"}


def test_the_chart_archive_is_released_with_its_verified_provenance():
    chart = RELEASE["jobs"]["chart"]
    names = [s["name"] for s in chart["steps"]]
    attest = step(chart, "Attest the provenance of the chart archive")
    provenance = step(chart, "The provenance of the chart archive, as a release asset")
    kept = step(chart, "Keep the chart archive for publish")

    assert attest["uses"].startswith("actions/attest@")
    assert attest["with"] == {"subject-path": "${{ steps.package.outputs.tgz }}"}
    # the bundle of that attestation, nothing signed again, verified with the signer identity
    assert provenance["env"] == {"BUNDLE": "${{ steps.attest.outputs.bundle-path }}", "TGZ": "${{ steps.package.outputs.tgz }}"}
    scripts = chart["steps"][0]["with"]["path"]
    assert provenance["run"] == f'{scripts}/{PROVENANCE_SCRIPT} "$BUNDLE" "$TGZ" "$SIGNER_IDENTITY"'
    installer = step(chart, "Install cosign")
    assert installer["uses"] == step(RELEASE["jobs"]["publish"], "Install cosign")["uses"]
    assert names.index(attest["name"]) < names.index(installer["name"]) < names.index(provenance["name"]) < names.index(kept["name"])
    # *.intoto.jsonl: the name Scorecard reads as provenance (a signature alone scores 8 of 10)
    assert kept["with"]["path"].splitlines() == ["${{ steps.package.outputs.tgz }}", "${{ steps.package.outputs.tgz }}.intoto.jsonl"]
    assert kept["with"]["if-no-files-found"] == "error"

    release = step(RELEASE["jobs"]["publish"], "Create the tag and the release")["run"]
    assets = '"$RUNNER_TEMP/chart/$CHART_NAME-$VERSION.tgz" "$RUNNER_TEMP/chart/$CHART_NAME-$VERSION.tgz.intoto.jsonl"'
    assert f"assets=({assets})" in release
    assert 'gh release create "$TAG" "${assets[@]}"' in release
    assert release.index("assets=(") < release.index('if [ ! -s "$asset" ]') < release.index("gh release create")


def test_the_dry_run_rehearses_the_provenance_asset_on_the_latest_release():
    plan = DRY_RUN["jobs"]["plan"]
    names = [s["name"] for s in plan["steps"]]
    rehearsal = step(plan, "The provenance asset of the chart archive (latest release)")
    run = rehearsal["run"]

    # no OIDC token: read-only, the bundle of a published release instead of a new one
    assert plan["permissions"] == {"contents": "read", "attestations": "read"}
    assert step(plan, "Install cosign")["uses"] == step(RELEASE["jobs"]["chart"], "Install cosign")["uses"]
    assert names.index("Install cosign") < names.index(rehearsal["name"])
    assert 'helm pull "oci://ghcr.io/${GITHUB_REPOSITORY_OWNER,,}/charts/$CHART_NAME"' in run
    assert "attestations/sha256:$sha256?predicate_type=provenance" in run
    assert f'{PROVENANCE_SCRIPT} "$latest/bundle.json" "$tgz" "$SIGNER_IDENTITY"' in run


# --- Binaries downloaded from GitHub releases --------------------------------------------------

DOWNLOAD = re.compile(r"releases/download/|\bwget\b|\bgh release download\b")
SHA256 = re.compile(r"[0-9a-f]{64}")


def logical_lines(script):
    return script.replace("\\\n", " ").splitlines()


def workflow_steps():
    for path in sorted(WORKFLOWS.glob("*.y*ml")):
        workflow = yaml.safe_load(path.read_text(encoding="utf-8"))
        for job_id, job in workflow["jobs"].items():
            for number, step_ in enumerate(job.get("steps", [])):
                env = {}
                for level in (workflow, job, step_):
                    env.update(level.get("env") or {})
                yield f"{path.name} {job_id} step {step_.get('name', number)}", step_, env


def downloads(script):
    """The file that each download of a release asset writes (`curl ... -o <file> <url>`)."""
    for line in logical_lines(script):
        if not DOWNLOAD.search(line):
            continue
        output = re.search(r"\bcurl\b.*?\s(?:-o|--output)\s+(\S+)", line)
        yield line, output.group(1).strip("\"'") if output else None


def test_every_release_asset_is_checked_against_a_pinned_sha256():
    checked = 0
    for where, step_, env in workflow_steps():
        script = step_.get("run", "")
        for line, output in downloads(script):
            assert output, f"{where}: download a release asset with curl -o <file>, not: {line.strip()}"
            line_of_the_check = rf'echo "\$\{{?([A-Z0-9_]+_SHA256)\}}?  {re.escape(output)}" \| sha256sum --check --strict -'
            check = re.search(line_of_the_check, script)
            assert check, f"{where}: {output} is not checked with sha256sum against a *_SHA256 variable"
            pinned = str(env.get(check.group(1), ""))
            assert SHA256.fullmatch(pinned), f"{where}: {check.group(1)} is not a sha256 written in the workflow"
            checked += 1
    # kubeconform and helm-unittest in the Helm job of ci.yml: the test sees them
    assert checked >= 2


def test_the_ci_scripts_download_no_release_asset():
    # a download there would escape the test above: pin its sha256 the same way, then extend it
    for folder in ("scripts/ci", "scripts/release"):
        for path in sorted((ROOT / folder).glob("*")):
            if path.is_file() and path.suffix != ".py":
                text = path.read_text(encoding="utf-8")
                assert not DOWNLOAD.search(text), f"{path.relative_to(ROOT)} downloads a release asset"


def renovate_pattern(manager):
    # Renovate's named groups, (?<name>...), are (?P<name>...) in Python
    (match_string,) = manager["matchStrings"]
    return re.compile(match_string.replace("(?<", "(?P<"))


def test_renovate_updates_every_pinned_sha256_with_its_version():
    managers = json.loads((ROOT / "renovate.json").read_text(encoding="utf-8"))["customManagers"]
    workflow_managers = [m for m in managers if m["managerFilePatterns"] == ["/^\\.github/workflows/[^/]+\\.ya?ml$/"]]
    (assets,) = [m for m in workflow_managers if m.get("datasourceTemplate") == "github-release-attachments"]
    pattern = renovate_pattern(assets)
    others = [renovate_pattern(m) for m in workflow_managers if m is not assets]

    for path in sorted(WORKFLOWS.glob("*.y*ml")):
        text = path.read_text(encoding="utf-8")
        pinned = set(re.findall(r"^\s*[A-Z0-9_]+_SHA256: (\S+)", text, re.MULTILINE))
        updated = {m["currentDigest"] for m in pattern.finditer(text)}
        assert updated == pinned, f"{path.name}: every *_SHA256 follows its *_VERSION and its renovate comment"
        # one manager per dependency: the version alone would leave the old sha256 behind
        for match in pattern.finditer(text):
            assert not any(other.search(match.group(0)) for other in others), match.group(0)


# --- The news of the versions ("## Novità": novita.json of the web image, the manual page) -----

DOCS = load("docs-deploy.yml")


def test_the_web_image_gets_the_news_of_its_release():
    version = RELEASE["jobs"]["version"]
    names = [s["name"] for s in version["steps"]]
    news = step(version, "The news of the versions")
    # from the full checkout (every commit and tag), up to the released commit, with its version
    assert step(version, "Checkout (every commit and tag)")["with"]["fetch-depth"] == 0
    assert news["env"] == {"VERSION": "${{ steps.plan.outputs.version }}", "SHA": "${{ steps.plan.outputs.sha }}"}
    assert 'version.py novita --ref "$SHA" --version "$VERSION"' in news["run"]
    assert names.index("Plan the release") < names.index(news["name"]) < names.index("Keep the news for the web image")
    kept = step(version, "Keep the news for the web image")
    assert kept["with"]["name"] == "novita"

    image = RELEASE["jobs"]["image"]
    names = [s["name"] for s in image["steps"]]
    download = step(image, "Download the news of the versions")
    into = step(image, "The news of the versions into the web build")
    checked = step(image, "The web image has the news of its release")
    assert download["with"]["name"] == "novita"
    assert all(s["if"] == "matrix.component == 'web'" for s in (download, into, checked))
    assert "apps/web-ui/public/novita.json" in into["run"]
    assert "docs/manuale/src/content/docs/novita.md" in into["run"]
    assert (
        names.index("Checkout the released commit")
        < names.index(download["name"])
        < names.index(into["name"])
        < names.index("Build (${{ matrix.component }}, ${{ matrix.platform }})")
    )
    assert names.index("Smoke test the pushed image") < names.index(checked["name"])
    assert 'cmp - "$RUNNER_TEMP/novita/novita.json"' in checked["run"]
    # generated, never versioned
    assert "apps/web-ui/public/novita.json" in (ROOT / ".gitignore").read_text(encoding="utf-8").splitlines()


def test_the_manual_follows_every_new_release_with_the_least_permissions():
    docs = RELEASE["jobs"]["docs"]

    assert docs["uses"] == "./.github/workflows/docs-deploy.yml"
    assert docs["needs"] == ["version", "publish"]
    assert "needs.publish.result == 'success'" in docs["if"]
    assert "needs.version.outputs.new == 'true'" in docs["if"]
    # the union of the permissions of the two jobs of docs-deploy.yml, nothing else
    assert docs["permissions"] == {"contents": "read", "pages": "write", "id-token": "write"}
    called = {}
    for job in DOCS["jobs"].values():
        called.update(job["permissions"])
    assert called == docs["permissions"]
    assert "workflow_call" in DOCS[True]


def test_the_docs_site_writes_the_news_page_from_every_tag_before_the_build():
    build = DOCS["jobs"]["build"]
    names = [s["name"] for s in build["steps"]]
    checkout = step(build, "Checkout")
    news = step(build, "The news of the versions (manual page)")

    assert checkout["with"]["fetch-depth"] == 0
    assert "version.py novita --format md" in " ".join(news["run"].split())
    assert "--output docs/manuale/src/content/docs/novita.md" in news["run"]
    assert names.index(news["name"]) < names.index("Build the documentation and the manual")
    # the placeholder the deploy writes over
    assert (ROOT / "docs/manuale/src/content/docs/novita.md").is_file()


def test_nginx_serves_the_news_with_no_cache_and_never_the_app_page():
    conf = (ROOT / "apps/web-ui/nginx/default.conf").read_text(encoding="utf-8")
    block = re.search(r"location = /novita\.json \{(?P<body>[^}]*)\}", conf)

    assert block, "default.conf has no location = /novita.json"
    assert "try_files $uri =404;" in block["body"]
    assert 'add_header Cache-Control "no-cache" always;' in block["body"]
    assert "include /etc/nginx/oilmill/security-headers.conf;" in block["body"]
