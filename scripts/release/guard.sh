#!/usr/bin/env bash
# The guard that opens every job of release.yml that pushes (image, index, publish). It fails
# closed: it reads the release tags from GitHub and stops when the planned tag, or a higher
# release tag, is in the way. With no tag list there is no publishing.
#
# Environment (from the Version job's plan):
#   TAG     the planned release tag, vX.Y.Z
#   NEW     "true" for a new release, anything else for a republished one
#   LATEST  "true" when the release moves `latest`, `X.Y` and `X`
#   GITHUB_REPOSITORY, and GH_TOKEN for `gh api` (contents: read).
set -euo pipefail

: "${TAG:=}" "${NEW:=}" "${LATEST:=}"

if [[ ! "$TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "::error::no release tag in the plan ('$TAG')"
  exit 1
fi
if ! refs="$(gh api --paginate "repos/$GITHUB_REPOSITORY/git/matching-refs/tags/v" --jq '.[].ref')"; then
  echo "::error::cannot read the tags of $GITHUB_REPOSITORY: refusing to publish"
  exit 1
fi
releases="$(sed -En 's#^refs/tags/(v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*))$#\1#p' <<< "$refs")"
highest="$(printf '%s\n' "$TAG" "$releases" | sed '/^$/d' | sort -V | tail -n 1)"
if [ "$NEW" = true ] && grep -qxF "$TAG" <<< "$releases"; then
  echo "::error::$TAG exists already (released by another run): nothing to publish"
  exit 1
fi
if [ "$NEW" != true ] && ! grep -qxF "$TAG" <<< "$releases"; then
  echo "::error::$TAG is no longer a release tag: nothing to publish again"
  exit 1
fi
# A new release must be the highest; a republished one only when it moves `latest`.
if [ "$highest" != "$TAG" ] && { [ "$NEW" = true ] || [ "$LATEST" = true ]; }; then
  echo "::error::$highest is a higher release than $TAG (cut after this run was planned): nothing to publish"
  exit 1
fi
echo "No release tag in the way of $TAG (highest release: $highest)"
