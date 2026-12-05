FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv/delta
COPY delta/ delta/
USER 10001
CMD ["python", "-m", "delta.continuation_worker"]
