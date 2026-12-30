FROM python:3.15-slim@sha256:0f67aa500f18586fe4e9bb124c4431661e28e5254fddab76027fc8b8fc751b8a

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

COPY --from=ghcr.io/astral-sh/uv:0.9.30 /uv /usr/local/bin/uv

# Unicode TTF fonts for the PDF documents (reportlab: delivery receipts, later DDT):
# /usr/share/fonts/truetype/dejavu/DejaVuSans.ttf and DejaVuSans-Bold.ttf.
RUN apt-get update \
    && apt-get install -y --no-install-recommends fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY pyproject.toml uv.lock /app/

# Pinned, hash-checked install from uv.lock (--locked fails if the lock is stale).
RUN if [ "$INSTALL_DEV" = "true" ]; then extra="--extra dev"; else extra=""; fi \
    && uv export --locked --format requirements-txt --no-emit-project $extra -o /tmp/requirements.txt \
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
USER app

EXPOSE 8010

# no access log of daphne: it writes the query strings, the tokens of the links among them (nginx logs them masked)
CMD ["daphne", "--access-log", "/dev/null", "-b", "0.0.0.0", "-p", "8010", "config.asgi:application"]
