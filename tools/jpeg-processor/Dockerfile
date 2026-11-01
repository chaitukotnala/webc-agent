# Inputs verified against Docker registry/PyPI; image execution remains unverified.
FROM python:3.12.14-slim-bookworm@sha256:392307d22300de8b5986851a12d9176dfc0fc073e65bf6523ebd7dcbeb23564e
WORKDIR /opt/processor
# Offline, reviewed platform wheel with externally verified hashes required; no network at build.
COPY wheelhouse/ /wheels/
COPY requirements.lock /wheels/requirements.lock
RUN python -m pip install --no-index --find-links=/wheels --require-hashes -r /wheels/requirements.lock
COPY processor.py service.py worker.py runtime.py health.py ./
USER 65532:65532
ENV PYTHONDONTWRITEBYTECODE=1
HEALTHCHECK --interval=60s --timeout=5s CMD ["python", "-B", "health.py"]
ENTRYPOINT ["python", "-B", "service.py"]
