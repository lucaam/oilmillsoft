FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV PIP_NO_CACHE_DIR=1
ENV PIP_CONFIG_FILE=/dev/null
ENV PIP_DISABLE_PIP_VERSION_CHECK=1

ARG PIP_INDEX_URL=https://pypi.org/simple
ENV PIP_INDEX_URL=${PIP_INDEX_URL}

WORKDIR /app

COPY pyproject.toml /app/

RUN python -c "import pathlib, tomllib; data = tomllib.loads(pathlib.Path('/app/pyproject.toml').read_text()); pathlib.Path('/tmp/requirements.txt').write_text('\\n'.join(data['project']['dependencies']) + '\\n')" && \
    pip install setuptools wheel && \
    pip install -r /tmp/requirements.txt

COPY . /app

RUN pip install --no-build-isolation --no-deps -e .

CMD ["python", "-m", "ingestion.main", "daemon", "--forklift-log", "/data/forklift/extrim.log", "--backend-url", "http://backend:8010", "--state-file", "/data/forklift/state.json", "--poll-seconds", "2"]