# Contest service observability

## HTTPS routes on contest.riscvcourse.ru

`compose.monitoring.public.yml` adds `/grafana/`, `/prometheus/`,
`/alertmanager/` and `/zabbix/` to Traefik. Set the DNS record for
`contest.riscvcourse.ru` to the Traefik host and allow inbound ports 80 and 443
for TLS issuance and HTTPS. All four routes require HTTP Basic authentication.
Grafana and Zabbix also retain their own logins.

On the deployment host, copy `.env.passwords.example` to `.env.passwords` in
the repository root and restrict access to the file (for example, `chmod 600
.env.passwords`). Run `htpasswd -nB operator` and paste the full
`username:hash` line into `MONITORING_BASIC_AUTH_USERS`, keeping the single
quotes so Compose preserves the dollar signs in the bcrypt hash. Fill in
`GRAFANA_ADMIN_PASSWORD` and `ZABBIX_DB_PASSWORD` in the same file.

`ZABBIX_DB_PASSWORD` is the PostgreSQL password. Change the Zabbix UI
administrator password in Zabbix itself. On existing data volumes, change
the database role password and the Grafana administrator password in their
respective applications when rotating credentials.

```sh
docker compose --env-file .env --env-file .env.passwords -f docker-compose.yml -f compose.monitoring.yml -f compose.monitoring.public.yml up -d --build traefik contest-service prometheus alertmanager grafana zabbix-web zabbix-agent
```

For a local-only setup, use the two Compose files in the Start section below.

The stack provides Prometheus collection and rules, Alertmanager routing, a
provisioned Grafana dashboard, and a Zabbix template for the same health and
Prometheus endpoints.

## Start

From the repository root:

```powershell
docker compose -f docker-compose.yml -f compose.monitoring.yml up -d --build contest-mongo contest-service prometheus alertmanager grafana zabbix-db zabbix-server zabbix-web zabbix-agent
```

Local UIs:

- Prometheus: <http://localhost:9090>
- Alertmanager: <http://localhost:9093>
- Grafana: <http://localhost:3000> (`admin` / `admin` by default; override
  `GRAFANA_ADMIN_PASSWORD`)
- Zabbix: <http://localhost:8088> (`Admin` / `zabbix` on a fresh database;
  change it immediately)

Grafana automatically loads the Prometheus datasource and **Services / Contest
Service Overview** dashboard. Prometheus automatically loads all four alert
rules. `local-observability` is deliberately a local Alertmanager receiver;
add the production email, Slack, Telegram-compatible webhook, or PagerDuty
receiver to `monitoring/alertmanager/alertmanager.yml` before deployment.

## Zabbix

Import `monitoring/zabbix/contest-service-template.yaml` in **Data collection →
Templates → Import**, create a host named `contest-service`, and link the
**Contest service HTTP** template. The Zabbix server shares the monitoring
network with the service, so its HTTP-agent items resolve
`http://contest-service:3002`. The included Agent 2 container also exposes
`contest.health` and `contest.metric[metric_name]` user parameters for passive
checks if agent-based collection is preferred.

## Controlled incident and recovery

```powershell
# Healthy baseline
Invoke-RestMethod http://localhost:9090/api/v1/query?query=up%7Bjob%3D%22contest-service%22%7D

# Inject failure without touching data
docker compose -f docker-compose.yml -f compose.monitoring.yml stop contest-service

# After about 20 seconds ContestServiceDown becomes firing
Invoke-RestMethod http://localhost:9090/api/v1/alerts

# Recover
docker compose -f docker-compose.yml -f compose.monitoring.yml start contest-service
```

The root cause is visible as a failed Prometheus scrape and failed Zabbix HTTP
check while MongoDB remains running. After restart, Docker health, Prometheus
`up`, Alertmanager resolution, the Grafana availability panel, and the Zabbix
trigger all recover without data repair.
