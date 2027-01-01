FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_CONFIG_FILE=/dev/null

# Optional mirror (e.g. corporate proxy). Packages are still verified against
# the hashes recorded in uv.lock, so a mirror cannot alter them.
ARG PIP_INDEX_URL=https://pypi.org/simple
ENV PIP_INDEX_URL=${PIP_INDEX_URL}

# INSTALL_DEV=true also installs the [dev] extra (pytest, ruff, factory-boy…).
ARG INSTALL_DEV=false

COPY --from=ghcr.io/astral-sh/uv:0.9.30@sha256:538e0b39736e7feae937a65983e49d2ab75e1559d35041f9878b7b7e51de91e4 /uv /usr/local/bin/uv

# Unicode TTF fonts for the PDF documents (reportlab: delivery receipts, later DDT):
# /usr/share/fonts/truetype/dejavu/DejaVuSans.ttf and DejaVuSans-Bold.ttf.
RUN apt-get update \
    && apt-get install -y --no-install-recommends fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY pyproject.toml uv.lock /app/

# Pinned, hash-checked install from uv.lock (--locked fails if the lock is stale). The dev extra
# goes in the positional parameters, which "$@" expands without word splitting.
RUN if [ "$INSTALL_DEV" = "true" ]; then set -- --extra dev; fi \
    && uv export --locked --format requirements-txt --no-emit-project "$@" -o /tmp/requirements.txt \
    && pip install --require-hashes -r /tmp/requirements.txt \
    && rm /tmp/requirements.txt

COPY . /app

# Non-root runtime user (used by the production compose and the worker; the dev compose
# bind-mounts the source tree and runs as root so host file permissions keep working).
# Source files keep the build-context modes (may be 660/770), so make them world-readable
# (not writable) or the non-root user cannot import them.
RUN chmod -R a+rX /app \
    && useradd --uid 1000 --create-home --shell /usr/sbin/nologin app \
    && mkdir -p /app/media /app/staticfiles /var/lib/oilmill \
    && chown -R app:app /app/media /app/staticfiles /var/lib/oilmill

# The release (build-args of .github/workflows/release.yml), after the last RUN so that it
# changes no other layer: the settings read it, /auth/state/ tells the signed-in people.
ARG OILMILL_VERSION=sviluppo
ARG OILMILL_COMMIT=
ENV OILMILL_VERSION=${OILMILL_VERSION} \
    OILMILL_COMMIT=${OILMILL_COMMIT}
LABEL org.opencontainers.image.version=${OILMILL_VERSION} \
      org.opencontainers.image.revision=${OILMILL_COMMIT}
# by its uid ("app"), which Kubernetes' runAsNonRoot can check
USER 1000

EXPOSE 8010

# no access log of daphne: it writes the query strings, the tokens of the links among them (nginx logs them masked)
CMD ["daphne", "--access-log", "/dev/null", "-b", "0.0.0.0", "-p", "8010", "config.asgi:application"]
