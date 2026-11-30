# RiscVCourse Agent Service

[Схемы и графики](docs/diagrams.md) · [Аналитика и выгрузка](docs/analytics-evidence.md) · [Критерии хакатона](docs/judging-matrix.md) · [Цены и скидки](docs/pricing.md) · [Эндпоинты для Alpha](docs/alpha-api.md) · [Контракты Alpha и Delta](docs/team-integration.md) · [Совместный запуск](docs/team-run.md) · [Готовность BRAVO](docs/bravo-freeze.md)

Изолированный подготовительный прототип коммерческого агента для RiscVCourse. Сервис получает агрегаты учебного прогресса, поручает DeepSeek выбор предложения из серверного каталога и после согласия покупателя проводит тестовую оплату через официальный MCP ЮKassa. При подтверждённой оплате он выдаёт локальную тестовую лицензию.

## Запуск

Из каталога `agent_service` выполните:

```sh
cp .env.example .env
chmod 600 .env
```

Для локального демо укажите `AGENT_ENABLED=true` и `DEMO_AUTH_ENABLED=true`. По умолчанию эти флаги выключены. Заполните `DJANGO_SECRET_KEY` и `POSTGRES_PASSWORD` случайными строками. Для отдельных локальных секретов можно выполнить `python3.12 -c 'import secrets; print(secrets.token_hex(32))'` дважды. Ключ DeepSeek передаётся как `DEEPSEEK_API_KEY`. Docker Compose поднимает отдельные PostgreSQL, Redis, API, worker и Beat. Миграции применяются перед стартом API и фоновых процессов.

```sh
docker compose up --build -d --wait
curl -fsS http://127.0.0.1:8010/readyz
docker compose exec api python manage.py seed_demo
docker compose exec api python manage.py shell -c 'from django.contrib.auth import get_user_model; get_user_model().objects.get_or_create(username="student")'
export RISCVC_AGENT_TOKEN="$(docker compose exec -T api python manage.py issue_api_token student)"
```

Для административных метрик заведите отдельного пользователя с `is_staff=True` и получите токен той же командой. Токены действуют один час, подписываются ключом Django и проверяются при каждом запросе. Деактивация локального пользователя отзывает его доступ.

## Подключение тестового магазина

В `.env` задайте `PAYMENTS_ENABLED=true`, `YOOKASSA_MCP_TOKEN`, ID и REST-ключ одного **тестового** магазина. В `YOOKASSA_TEST_PROBE_PAYMENT_ID` укажите ID уже созданного тестового платежа этого магазина, например из официального быстрого старта. Сервис сверит контрольный платёж через MCP и REST и подтвердит `test: true` и ID магазина. Проверка выполняется при включении оплаты и перед каждой попыткой создания. Ссылку и статус конкретного платежа сервис использует после повторной независимой проверки тестового режима через REST.

```sh
docker compose up -d --wait
docker compose exec api python manage.py deepseek_check
docker compose exec api python manage.py yookassa_tools --verify-test-shop
docker compose exec api python manage.py enable_test_checkout
```

`yookassa_tools` возвращает входные схемы трёх инструментов из живого `tools/list`. Операции `create_payment`, `get_payment`, `get_payments_list` идут через официальный MCP и SDK по Streamable HTTP. REST используется только для проверки тестового магазина и платежа. [Подключение MCP](https://yookassa.ru/developers/payment-acceptance/integration-scenarios/mcp-server/configuration) · [Инструменты MCP](https://yookassa.ru/developers/payment-acceptance/integration-scenarios/mcp-server/tools) · [Тестирование ЮKassa](https://yookassa.ru/developers/payment-acceptance/testing-and-going-live/testing)

## Сквозной сценарий

```sh
export RISCVC_AGENT_API=http://127.0.0.1:8010
curl -fsS "$RISCVC_AGENT_API/api/v1/signals/" \
  -H "Authorization: Bearer $RISCVC_AGENT_TOKEN" -H 'Content-Type: application/json' \
  -d '{"key":"first-riscv-lab","assigned":8,"completed":2,"attempts":18}'
```

1. Откройте `GET /api/v1/goals/<goal_id>/` с тем же заголовком. Beat опрашивает очередь с интервалом `AGENT_INTERVAL_SECONDS` (30 секунд по умолчанию). До предложения проходит до семи тактов при доступной модели. Агент может вызвать `no_offer` и завершить сценарий без продажи.
2. При статусе `awaiting_consent` выполните `POST /api/v1/offers/<id>/consent/` с телом `{"accepted":true,"amount":"99.00","currency":"RUB"}`. Подставьте фактические сумму и валюту предложения. Повтор того же запроса возвращает существующий заказ.
3. Получите `checkout_url` через `GET /api/v1/orders/<order_id>/` и откройте страницу тестовой оплаты. Для демонстрации восстановления подождите около минуты после согласия. Если модель выберет напоминание, оно появится в `GET /api/v1/reminders/` и укажет на тот же заказ.
4. После тестовой оплаты дождитесь статуса `paid` и проверьте `GET /api/v1/licenses/`. Сверка выполняется каждые пять минут. Операторы могут открыть `GET /api/v1/reconciliation/` и `GET /api/v1/analytics/`.

После неопределённого ответа создания worker ищет совпавшее описание заказа через список MCP и подтверждает совпадение отдельным запросом. Каждое согласие связывается с одним заказом и одной попыткой отправки. Если процесс завершился после записи попытки и до отправки, автоматическое создание блокируется в пользу проверки. Сумма, валюта, описание, статус и ID проверяются до активации лицензии. Расхождения переводят незавершённый заказ на ручную проверку.

## Проверки

```sh
python3.12 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m pytest
```

Локальный прогон использует SQLite. Для теста блокировок PostgreSQL внутри Compose выполните:

```sh
docker compose run --rm --no-deps --user root -e TEST_POSTGRES=1 \
  -e DJANGO_SETTINGS_MODULE=config.test_settings api \
  sh -c 'pip install -r requirements-dev.txt && python -m pytest'
```

В тестах HTTP-границы подменяются для воспроизведения ошибок. Запуск с действительными ключами, получение живых схем и контрольная тестовая оплата составляют отдельное демонстрационное испытание. План, аудит исходной платформы и материалы для защиты описаны в [документации](docs/implementation.md).

## Интеграция с платформой

Для Keycloak задайте issuer, audience и доверенный HTTPS JWKS URL. Назначьте отдельному оператору `is_staff` локально. Для событий настройте токен сервиса и согласуйте отправку с командой платформы. Команда `course_check` проверяет доступность публичных маршрутов Contest из окружения агента. [Контракт API](docs/api-contract.md) · [OpenAPI](docs/openapi.json) · [Критерии](docs/judging-matrix.md)

```sh
.venv/bin/ruff check .
.venv/bin/python -m evaluation.benchmark
```

## Аналитика для защиты

Отчёты `/api/analytics/cohorts/` и `/api/analytics/recovery/` доступны оператору. Первый показывает созревшие когорты по воронке, задержкам и стоимости. Второй сравнивает группы эксперимента с напоминаниями, если задан `RECOVERY_EXPERIMENT`. Сценарий измерений, сравнение DeepSeek с правилом и данные для защиты описаны в [плане аналитики](docs/analytics-evidence.md).
