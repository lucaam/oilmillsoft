# Extrim K54 forklift log daemon (docker-compose.prod.yml, --profile forklift) and the legacy import
# (python -m ingestion.main once). Non-root, with the runtime dependencies pinned and hash-checked.
FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_CONFIG_FILE=/dev/null \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# Optional mirror (e.g. corporate proxy): the packages are still checked against the hashes of
# requirements.lock, so a mirror cannot alter them.
ARG PIP_INDEX_URL=https://pypi.org/simple
ENV PIP_INDEX_URL=${PIP_INDEX_URL}

WORKDIR /app

# requirements.lock: `uv pip compile pyproject.toml --generate-hashes --python-version=3.12
# --output-file=requirements.lock` after a change of the dependencies in pyproject.toml.
COPY requirements.lock /app/
RUN pip install --require-hashes --no-deps -r /app/requirements.lock

# The package runs from /app (python -m adds the working directory to the path): no install step,
# no build tools in the image.
COPY pyproject.toml /app/
COPY ingestion /app/ingestion

# The state (read offset of the log, dead letter) lives in /data/state, a volume in production; the
# log folder is mounted read only.
RUN chmod -R a+rX /app \
    && useradd --uid 1000 --create-home --shell /usr/sbin/nologin app \
    && mkdir -p /data/state /data/forklift \
    && chown app:app /data/state

# The release (build-args of .github/workflows/release.yml), after the last RUN so that it
# changes no other layer.
ARG OILMILL_VERSION=sviluppo
ARG OILMILL_COMMIT=
ENV OILMILL_VERSION=${OILMILL_VERSION} \
    OILMILL_COMMIT=${OILMILL_COMMIT}
LABEL org.opencontainers.image.version=${OILMILL_VERSION} \
      org.opencontainers.image.revision=${OILMILL_COMMIT}
# by its uid ("app"), which Kubernetes' runAsNonRoot can check
USER 1000

ENV FORKLIFT_LOG_PATH=/data/forklift/extrim.log \
    INGEST_STATE_FILE=/data/state/forklift_offset.json \
    BACKEND_URL=http://backend:8010

CMD ["python", "-m", "ingestion.main", "daemon"]
# The daemon's loop touches /tmp/ingestion-daemon.alive at every round (ingestion.health), the
# failed ones too: older than 5 minutes means stuck. A one-off import (`once`) writes no such file,
# so its container turns unhealthy after the start period: nothing waits for it. The Helm chart
# runs the same check as an exec probe (Kubernetes ignores HEALTHCHECK).
HEALTHCHECK --interval=60s --timeout=10s --start-period=60s --retries=3 \
    CMD ["python", "-m", "ingestion.health"]
