#!/usr/bin/env bash
# The provenance of a release asset, attached next to it on the GitHub release:
#
#   scripts/release/provenance-asset.sh <bundle> <asset> <identity>
#
# <bundle> is the Sigstore bundle of the asset's SLSA build provenance: the bundle-path of
# actions/attest in release.yml, or the bundle of a published release from the attestations API
# in release-dry-run.yml. It writes <asset>.intoto.jsonl, the bundle on one line: the name that
# OpenSSF Scorecard reads as the provenance of a release (Signed-Releases). Before that it checks
# that the bundle is the provenance of this very file (its name and sha256), and it verifies it
# with cosign as RELEASE.md tells the users to: signed keyless from the issuer of GitHub Actions
# by <identity>, the exact subject of the certificate (the release workflow on main). It prints
# the path of the file. Fails closed: any check that fails leaves no file behind.
set -euo pipefail

if [ "$#" -ne 3 ]; then
  echo "::error::usage: $0 <bundle> <asset> <identity>"
  exit 2
fi
bundle="$1" asset="$2" identity="$3"
issuer=https://token.actions.githubusercontent.com
provenance="$asset.intoto.jsonl"
rm -f "$provenance"

name="$(basename "$asset")"
sha256="$(sha256sum "$asset" | cut -d ' ' -f 1)"
partial="$(mktemp "$provenance.XXXXXX")"
trap 'rm -f "$partial"' EXIT
chmod 0644 "$partial"

if ! jq -c . "$bundle" > "$partial" || [ "$(wc -l < "$partial")" -ne 1 ]; then
  echo "::error::$bundle is not one JSON document (one Sigstore bundle)"
  exit 1
fi
if ! jq -e '(.mediaType | startswith("application/vnd.dev.sigstore.bundle"))
    and .dsseEnvelope.payloadType == "application/vnd.in-toto+json"' "$partial" > /dev/null; then
  echo "::error::$bundle is not a Sigstore bundle of an in-toto statement"
  exit 1
fi
if ! jq -e --arg name "$name" --arg sha256 "$sha256" '.dsseEnvelope.payload | @base64d | fromjson
    | .predicateType == "https://slsa.dev/provenance/v1"
      and any(.subject[]; .name == $name and .digest.sha256 == $sha256)' "$partial" > /dev/null; then
  echo "::error::$bundle is not the SLSA provenance of $name (sha256 $sha256)"
  exit 1
fi
cosign verify-blob-attestation --bundle "$partial" --type slsaprovenance1 \
  --certificate-oidc-issuer "$issuer" --certificate-identity "$identity" "$asset"

mv "$partial" "$provenance"
echo "$provenance"
