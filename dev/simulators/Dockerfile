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

# runtime dependencies from pyproject.toml (stdlib + requests), as services/ingestion does
COPY pyproject.toml /app/
RUN python -c "import pathlib, tomllib; data = tomllib.loads(pathlib.Path('/app/pyproject.toml').read_text()); pathlib.Path('/tmp/requirements.txt').write_text('\\n'.join(data['project']['dependencies']) + '\\n')" \
    && pip install -r /tmp/requirements.txt \
    && rm /tmp/requirements.txt

COPY oilmill_sim /app/oilmill_sim

# Source files keep the build-context modes (may be 660): readable by the non-root user.
# The forklift simulator runs as root in compose: it appends to the log the daemon tails,
# in a folder the containers created as root.
RUN chmod -R a+rX /app && useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin sim
USER 10001

ENTRYPOINT ["python", "-m", "oilmill_sim"]
CMD ["--help"]
