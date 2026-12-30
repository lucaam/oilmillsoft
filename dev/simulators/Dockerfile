# Development simulators (dev/simulators/README.md). Never part of a production image.
FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_CONFIG_FILE=/dev/null

ARG PIP_INDEX_URL=https://pypi.org/simple
ENV PIP_INDEX_URL=${PIP_INDEX_URL}

WORKDIR /app

# The runtime dependencies (stdlib + requests), pinned and hash-checked as in services/ingestion.
# requirements.lock: `uv pip compile pyproject.toml --generate-hashes --python-version=3.12
# --output-file=requirements.lock` after a change of the dependencies in pyproject.toml.
COPY requirements.lock /app/
RUN pip install --require-hashes --no-deps -r /app/requirements.lock

COPY oilmill_sim /app/oilmill_sim

# Source files keep the build-context modes (may be 660): readable by the non-root user.
# The forklift simulator runs as root in compose: it appends to the log the daemon tails,
# in a folder the containers created as root.
RUN chmod -R a+rX /app && useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin sim
USER 10001

ENTRYPOINT ["python", "-m", "oilmill_sim"]
CMD ["--help"]
