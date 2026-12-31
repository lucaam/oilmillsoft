#!/usr/bin/env bash
# Builds the GitHub Pages site into a folder (default: site/):
# - at the root, the project documentation: mkdocs.yml over docs/, with `mkdocs build --strict`;
# - under manuale/, the user manual (docs/manuale, Astro Starlight), with the base path of
#   the site (the path of site_url in mkdocs.yml, plus /manuale).
# Used by .github/workflows/docs-deploy.yml and by the CI as a check.
#
# Usage: scripts/build-docs-site.sh [OUTPUT_DIR]
# OUTPUT_DIR is emptied first: it must be missing, empty or a previous build of the site.
# Needs python3 (or uv), node with npm, and perl. The tools go into a virtualenv, DOCS_VENV
# (default .cache/docs-venv), from requirements-docs.lock with its hashes; the packages of the
# manual into a copy of docs/manuale with npm ci. The manual's own folder is not touched.
# requirements-docs.txt names the tools; after changing it, compile the lock again with the
# command in its header.
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
site_dir=${1:-$root/site}
[[ $site_dir == /* ]] || site_dir=$PWD/$site_dir
venv=${DOCS_VENV:-$root/.cache/docs-venv}
requirements=$root/requirements-docs.txt
lock=$root/requirements-docs.lock

if [[ -d $site_dir && -n $(ls -A "$site_dir") && ! -f $site_dir/sitemap.xml ]]; then
  echo "error: $site_dir is not empty and is not a build of the site" >&2
  exit 1
fi

# Every tool of requirements-docs.txt at the same version in the lock: a stale lock fails here.
while read -r pin; do
  name=${pin%%==*}
  name=${name//_/-}
  version=${pin#*==}
  grep -qiE "^${name//./[.]}==${version//./[.]}( |$)" "$lock" ||
    { echo "error: $pin of requirements-docs.txt is not in requirements-docs.lock: compile it again" >&2; exit 1; }
done < <(sed -nE 's/^[[:space:]]*([A-Za-z0-9._-]+==[^[:space:];#]+).*/\1/p' "$requirements")

if ! cmp -s "$lock" "$venv/requirements-docs.lock"; then
  echo "==> Python tools in $venv"
  rm -rf "$venv"
  if command -v uv >/dev/null; then
    # the Python the lock is compiled for (--python-version of its header)
    python_version=$(sed -nE 's/.*--python-version[= ]([0-9.]+).*/\1/p' "$lock" | head -n 1)
    uv venv --quiet --python "${python_version:-3}" "$venv"
    uv pip install --quiet --python "$venv/bin/python" --require-hashes -r "$lock"
  else
    python3 -m venv "$venv"
    "$venv/bin/pip" install --quiet --disable-pip-version-check --require-hashes -r "$lock"
  fi
  cp "$lock" "$venv/requirements-docs.lock"
fi

echo "==> Tests of the mkdocs hooks"
"$venv/bin/python" -m unittest discover --start-directory "$root/scripts" \
  --pattern 'test_mkdocs_hooks.py'

echo "==> Project documentation (mkdocs --strict) in $site_dir"
# Material for MkDocs prints a banner about its end of life (May 2027) on every build.
NO_MKDOCS_2_WARNING=1 "$venv/bin/mkdocs" build --strict \
  --config-file "$root/mkdocs.yml" --site-dir "$site_dir"

base_path=$("$venv/bin/python" -c '
import sys, urllib.parse, yaml
print(urllib.parse.urlsplit(yaml.safe_load(open(sys.argv[1]))["site_url"]).path.rstrip("/"))
' "$root/mkdocs.yml")
manual_base=$base_path/manuale

echo "==> User manual (Astro Starlight) with base $manual_base"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
tar -C "$root/docs/manuale" --exclude=./node_modules --exclude=./dist --exclude=./.astro -cf - . \
  | tar -C "$work" -xf -
if [[ $manual_base != /manuale ]]; then
  # The pages link each other with the app's base: [text](/manuale/...), href="/manuale/..."
  # of the components, link: /manuale/... of the front matter. The prose stays as it is.
  # shellcheck disable=SC2016 # $1 and $ENV{...} belong to perl
  find "$work/src/content" -type f \( -name '*.md' -o -name '*.mdx' \) -exec \
    env MANUAL_BASE="$manual_base" perl -pi -e \
    's#(\]\(|href=")/manuale/#$1$ENV{MANUAL_BASE}/#g; s#^(\s*link: )/manuale/#$1$ENV{MANUAL_BASE}/#' \
    {} +
fi
(
  cd "$work"
  npm ci --no-audit --no-fund
  MANUALE_BASE=$manual_base npm run build
)
rm -rf "$site_dir/manuale"
cp -R "$work/dist" "$site_dir/manuale"

echo "==> Site ready in $site_dir"
