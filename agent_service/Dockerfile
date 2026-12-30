FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv/chiplab
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt \
    && useradd --system --create-home --uid 10001 chiplab
COPY --chown=chiplab:chiplab . .
USER chiplab
# Keep readiness checks and short requests responsive during course generation.
CMD ["gunicorn", "config.wsgi:application", "--bind", "0.0.0.0:8000", "--threads", "4", "--timeout", "180", "--access-logfile", "-"]
