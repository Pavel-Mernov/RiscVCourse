FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
ENV DELTA_TOPICS_DB=/var/lib/delta/course-topics.sqlite3
WORKDIR /srv/delta
COPY delta/ delta/
RUN mkdir -p /var/lib/delta && chown 10001:10001 /var/lib/delta
USER 10001
CMD ["python", "-m", "delta.continuation_worker"]
