# Запуск Alpha, Bravo и Delta на одном стенде

Bravo предоставляет один HTTP API. Alpha отправляет доверенные события и вызывает покупательские маршруты через свой сервер. Delta читает очередь целей и публикует прогнозы. PostgreSQL и Redis находятся внутри проекта Bravo.

## Поднять общий стенд

Из каталога `agent_service` создайте общую Docker-сеть один раз, затем запустите Bravo:

```bash
docker network create riscvcourse-team
docker compose -f compose.yaml -f compose.team.yaml up --build -d --wait
```

В Compose Alpha и Delta объявите существующую внешнюю сеть `riscvcourse-team` и добавьте к ней их серверные контейнеры. Адрес Bravo внутри сети — `http://bravo-api:8000`. С хоста для локального стенда используется `http://127.0.0.1:8010`. Если на одной машине запущено несколько независимых стендов, задайте отдельную сеть в `RISCVC_TEAM_NETWORK` и порт в `CHIPLAB_PORT`.

Параметры Bravo:

- **Для Alpha:** `INTERNAL_SERVICE_TOKEN` и настройки проверенного Keycloak. Общий секрет хранится в окружении серверной части Alpha и Bravo.
- **Для Delta:** отдельный `DELTA_SERVICE_TOKEN` у обеих сторон и `BRAVO_BASE_URL`. Для внутреннего Docker-адреса пример клиента требует явное `BRAVO_ALLOW_INTERNAL_HTTP=true`.
- **Для обработки учебных событий:** `AGENT_ENABLED=true`, ключ модели и правила каталога. Для пустого локального стенда запустите `docker compose exec api python manage.py seed_demo`.
- **Для интеграции без оплаты:** `PAYMENTS_ENABLED=false`. В таком режиме можно получить предложение и объяснение. Запрос согласия на оплату будет отклонён финансовой политикой.

### Если витрина сообщает, что Agent Service недоступен

Выполните из корня проекта на сервере, где запущен фронтенд. Проверка выводит только HTTP-статус или код сетевой ошибки.

```bash
docker compose exec -T frontend node -e '
  const upstream = process.env.AGENT_API_UPSTREAM;
  if (!upstream) { console.error("AGENT_API_UPSTREAM missing"); process.exit(1); }
  const url = new URL("readyz", upstream.endsWith("/") ? upstream : upstream + "/");
  fetch(url, { signal: AbortSignal.timeout(5000) })
    .then(response => {
      console.log("Agent Service readiness HTTP", response.status);
      if (!response.ok) process.exitCode = 1;
    })
    .catch(error => { console.error(error.cause?.code ?? error.name); process.exitCode = 1; });
'
```

- При `AGENT_API_UPSTREAM missing` добавьте адрес Bravo в окружение Compose фронтенда и пересоздайте контейнер.
- При `ENOTFOUND` проверьте, что фронтенд и API Bravo подключены к одной внешней сети и у API есть псевдоним `bravo-api` из `compose.team.yaml`.
- При `ECONNREFUSED` или таймауте проверьте состояние API и миграций в проекте Bravo. Из каталога `agent_service` доступны `docker compose -f compose.yaml -f compose.team.yaml ps -a` и `docker compose -f compose.yaml -f compose.team.yaml logs --tail=50 api migrate`.
- Когда проверка готовности вернёт HTTP 200, откройте витрину заново. Если витрина вернёт 401 для вошедшего пользователя, проверьте параметры Keycloak ниже.

### Alpha и Keycloak

[Серверный клиент Alpha](../examples/alpha_client.mjs) принимает подтверждённый `subject` для доверенных событий и обычный пользовательский access token для покупательских маршрутов. В Docker передайте `allowInternalHttp: true` для адреса `http://bravo-api:8000`. Подключайте его из серверного слоя Alpha. Для учебного события используйте один и тот же `key` при повторной доставке.

В `KEYCLOAK_ISSUER` передайте точное значение `iss` из токена развёрнутого RiscVCourse. Настройте Audience mapper на клиенте, выдающем пользовательские токены, чтобы access token содержал `aud=riscvcourse-agent`. То же значение укажите в `KEYCLOAK_AUDIENCE`. Конфигурация основного realm уже использует клиент `riscvcourse-auth-service`. [Настройка Audience в Keycloak](https://www.keycloak.org/docs/latest/server_admin/#_audience)

По умолчанию Bravo загружает ключи только через HTTPS. Если доверенный Keycloak находится в общей закрытой Docker-сети и доступен как `keycloak:8080`, можно задать `KEYCLOAK_INTERNAL_HTTP=true` и постоянный `KEYCLOAK_JWKS_URL=http://keycloak:8080/realms/riscvcourse/protocol/openid-connect/certs`. Проверьте доступность DNS-имени из контейнера API. Проверки подписи, issuer, audience, срока и типа access token действуют в обоих режимах.

### Delta

[Пример клиента Delta](../examples/delta_poll.py) читает очередь и умеет публиковать подсказку. Заполните функцию `example_hint` вызовом своей модели. Настройте период опроса короче окна `DELTA_WAIT_SECONDS`. По окончании окна или при занятости цели API может вернуть 409, и клиент переходит к следующей цели.

## Проверка контрактов до подключения веток команды

```bash
python3 examples/team_smoke.py
```

Понадобятся запущенный Docker Desktop, Python 3.12 и Node.js 18+. Команда создаёт временные Docker-контейнеры и отдельную базу. В тестовом контуре генерируются свои токены, Keycloak JWKS и модель заменены локальными HTTP-двойниками. Сценарий создаёт событие через клиент Alpha, проверяет повторную доставку, отправляет прогноз клиентом Delta, ждёт решение Celery и читает предложение под проверенным JWT. Он также проверяет отказ для чужого владельца, неправильной аудитории и попытки оплаты с выключенными платежами. Созданный стенд очищается после прогона.

Этот прогон подтверждает сетевые и прикладные контракты. После появления веток Alpha и Delta запустите те же шаги с их сервисами и настоящим Keycloak.

[Полный контракт команд](team-integration.md) · [OpenAPI](openapi.json)
