FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76
COPY server.py /server.py
EXPOSE 9999
# nobody: the sink keeps the pushes in memory
USER 65534:65534
CMD ["python", "/server.py"]
