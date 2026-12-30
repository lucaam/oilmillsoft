# Dex for the development and E2E stacks only (dev/sso/README.md): the pinned image with the
# configuration baked in. A bind mount would not do: Dex runs as a non-root user and the
# checkout's files may not be world-readable.
FROM ghcr.io/dexidp/dex:v2.46.1@sha256:65b72ca0f4b0bf6d4ada84ec21da8851782563404ac7b8f926923d27ceced9ab

COPY --chmod=0444 dex.yaml /etc/dex/oilmill.yaml

# the image's entrypoint renders the config with gomplate (DEX_ISSUER, DEX_WEB_HTTP); the user is
# the base image's (dex), not root
# nosemgrep: dockerfile.security.missing-user.missing-user
CMD ["dex", "serve", "/etc/dex/oilmill.yaml"]
