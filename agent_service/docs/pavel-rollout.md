# Павел · слияние, выкладка и приёмка MVP курсов

Порядок для владельца стенда на 4 декабря. Пакет поставки — [PR №3](https://github.com/Pavel-Mernov/RiscVCourse/pull/3). Для выкладки используются текущие доступы Павла к GitHub, серверу, Keycloak, DeepSeek и тестовому магазину. Секреты в PR и в инструкции отсутствуют.

## 1. Перед слиянием

- Откройте PR №3 с базой `main`, проверьте статус последнего коммита, CI и отсутствие конфликтов. Зафиксируйте SHA текущей рабочей версии на сервере и исходные параметры запуска Compose. Влейте PR через GitHub в выбранное командой время.
- Сначала примите изменение на тестовом стенде. Для конкурсной сдачи учитывайте отдельные правила о времени коммитов и явно укажите базовую ревизию платформы. [Критерии](judging-matrix.md)

## 2. Проверка окружения и выкладка

Выполняйте из корня существующего checkout на сервере. Используйте общий Compose платформы, который уже запускает Agent Service. Имя проекта определяется по работающему фронтенду. Если агент всё ещё запущен отдельным проектом, сначала выполните перенос по [инструкции агента](../README.md#запуск-вместе-с-riscvcourse). Сохраните действующие файлы окружения.

```bash
platform_project="$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' riscvcourse-frontend)"
test -n "$platform_project" && test "$platform_project" != '<no value>'

platform() {
  docker compose -p "$platform_project" -f docker-compose.yml "$@"
}

git status --short
git rev-parse HEAD
```

Сделайте резервные копии по принятой на сервере процедуре. Если Bravo уже запущен в стандартной конфигурации, снимок его PostgreSQL можно сохранить так. MongoDB курсов остаётся на прежнем томе. Если checkout содержит незакоммиченные правки, сначала выясните их происхождение.

```bash
umask 077
mkdir -p "$HOME/riscvcourse-rollbacks"
previous_sha="$(git rev-parse HEAD)"
printf '%s\n' "$previous_sha" > "$HOME/riscvcourse-rollbacks/course-mvp.previous"
platform exec -T agent-db sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  > "$HOME/riscvcourse-rollbacks/bravo-before-$previous_sha.dump"
```

Пропустите только команду `pg_dump`, если PostgreSQL для Bravo на этом стенде ещё не развёрнут. При непустой базе проверяйте читаемость резервной копии штатным `pg_restore --list`. После слияния обновите рабочую копию.

```bash
git switch main
git pull --ff-only origin main
git log -1 --oneline
```

Настройте оба файла окружения, сохранив существующие секреты.

- В корневом `.env` задайте `AGENT_API_UPSTREAM=http://bravo-api:8000`. Значение `AGENT_INTERNAL_SERVICE_TOKEN` должно совпадать с `INTERNAL_SERVICE_TOKEN` в `agent_service/.env`.
- В `agent_service/.env` проверьте `KEYCLOAK_ISSUER`, `KEYCLOAK_JWKS_URL` и `KEYCLOAK_AUDIENCE=riscvcourse-agent`. В клиенте Keycloak должен быть настроен Audience mapper. После изменения mapper участники входят повторно. Укажите `CONTEST_SERVICE_URL=http://contest-service:3002` и `AGENT_ENABLED=true` для рекомендаций.
- На этапе проверки связности оставьте `PAYMENTS_MODE=test` и `PAYMENTS_ENABLED=false`. Для рекомендаций понадобится доступный ключ DeepSeek.

```bash
platform config -q &&
  platform up --build -d --wait agent-service agent-worker agent-beat frontend contest-service &&
  platform exec -T agent-service python manage.py migrate --check &&
  platform exec -T agent-service python manage.py course_check &&
  bash scripts/verify-course-mvp.sh "$platform_project"
```

Успешная проверка покажет `Bravo ready` из обоих контейнеров и количество опубликованных платных курсов через frontend. Пустой список допустим до публикации первого курса. Если Traefik обслуживает публичный сайт на том же сервере, проверьте также маршрут снаружи.

```bash
curl -fsS https://riscvcourse.ru/api/agent/courses
```

При 502 снимите вывод проверочной команды и посмотрите `platform logs --tail=60 frontend contest-service` и `platform logs --tail=60 agent-service agent-migrate`. Если браузер вошедшего пользователя получает 401, проверьте issuer и audience токена. [Диагностика связности](team-run.md#если-витрина-сообщает-что-agent-service-недоступен)

## 3. Подготовка демо

1. Зайдите под преподавателем. Создайте либо выберите один бесплатный вводный курс и два платных продолжения на этом стенде. Каждый курс должен содержать хотя бы одно проверяемое задание. Для двух продолжений включите `Доступ после покупки курса`.
2. Зайдите под оператором. Ему нужна локальная роль `is_staff` для существующей учётной записи Keycloak в Bravo. После первого входа в покупки уполномоченный администратор выдаёт роль по проверенному `sub` пользователя. [Авторизация](alpha-api.md#как-передавать-авторизацию)
   Подтвердите личность в Keycloak и скопируйте ID нужного пользователя из панели администратора. Оператор предварительно один раз открывает покупки со своей учётной записью. Затем администратор запускает в том же сеансе Bash:

   ```bash
   read -r -p 'Подтверждённый Keycloak sub оператора: ' operator_subject
   platform exec -T -e "MVP_OPERATOR_SUB=$operator_subject" agent-service python manage.py shell -c '
   import os
   from integrations.riscvcourse.auth import existing_course_user
   operator = existing_course_user(os.environ["MVP_OPERATOR_SUB"])
   if operator is None:
       raise SystemExit("Сначала оператор должен войти в покупки")
   operator.is_staff = True
   operator.save(update_fields=["is_staff"])
   print("Роль оператора назначена")
   '
   unset operator_subject
   ```

   После назначения откройте «Кабинет оператора» под этой учётной записью.

3. Импортируйте платные курсы в черновики. Указывайте предел тестового платежа в пределах согласованного бюджета стенда. Команда создаёт только недостающие записи и сохраняет ранее настроенную политику.

```bash
platform exec -T agent-service python manage.py seed_product_catalog --initialize-policy 1200
platform exec -T agent-service python manage.py deepseek_check
```

4. В кабинете оператора откройте «Курсы и цены». Поставьте цены, себестоимость, срок и правила скидки, затем опубликуйте две позиции. Свяжите курс по памяти с вводным курсом, а курс по стеку — с курсом по памяти через ID предпосылки.
5. Подготовьте две учебные истории. У первого студента решены все проверяемые задачи вводного курса. У второго уже есть разрешённый тестовый доступ к курсу по памяти и он решил там все проверяемые задачи. Обоим задайте одинаковый бюджет, допускающий соответствующее продолжение. Встроенное правило работает при отсутствии внешней Delta.

## 4. Один живой тестовый заказ

Используйте только тестовый магазин ЮKassa. Павел указывает в окружении Bravo токен MCP, ID тестового магазина и тестовый API-ключ этой же учётной записи. Команда подготовки сверяет два канала и при первом запуске может создать неоплаченный контрольный платёж.

```bash
platform up -d --wait agent-service agent-worker agent-beat
platform exec -T agent-service python manage.py prepare_test_shop
platform exec -T agent-service python manage.py yookassa_tools --verify-test-shop
```

После подтверждения тестового магазина включите `PAYMENTS_ENABLED=true` в окружении данного стенда. Затем:

```bash
platform up -d --wait agent-service agent-worker agent-beat
platform exec -T agent-service python manage.py enable_test_checkout
```

Войдите покупателем в «Покупки», запросите рекомендацию, подтвердите цену, выполните тестовую оплату и дождитесь открытия купленного урока. Проверьте повтор подтверждения и отсутствие доступа к другому платному курсу. По UUID найдите сделку в «Разборе заказа» и сохраните скриншоты покупки, финансовой трассы и воронки с SHA, датой и режимом прогона. [Чек-лист экранов](demo-checklist.md)

## 5. Если выпуск нужно остановить

Остановите новые оплаты на стенде через `PAYMENTS_ENABLED=false` и обновление контейнеров Bravo. Оставьте данные, свяжите незавершённые заказы с их UUID и проверьте неопределённые результаты перед любым повтором. Для отката интерфейса используйте прежние параметры Compose и сохранённый SHA. Команда переключения после проверки чистоты checkout:

```bash
git switch --detach "$(cat "$HOME/riscvcourse-rollbacks/course-mvp.previous")"
```

Пересоберите затронутые сервисы в тех же Compose-проектах, которые были до выкладки. Миграции MVP добавляют поля и таблицы. Сохраняйте тома и существующие платежи. Возврат базы из снимка требует отдельного анализа событий, появившихся после резервного копирования.


## Витрина и помощник по выбору курса

[Тексты карточек и пример программы](storefront-content.md) подготовлены для редактора курса.

В редакторе курса включите активность и платный доступ. В кабинете оператора
откройте «Курсы и цены», выберите опубликованный курс по названию, задайте цену
и отметьте «Открыть продажи». Проверьте карточку в каталоге и переход к покупке
с отдельной страницы курса.

Помощник использует `POST /api/course-advisor/` с токеном пользователя.
Тело содержит `question` (до 320 символов) и необязательное `budget_rub`.
Ответ содержит `message` и `course` с ID, названием, описанием и ценой из каталога
либо `null`, если нужен уточняющий запрос. Платный курс попадает в выборку
после публикации учебного курса и активации коммерческой позиции.

### Покупки и наставник возвращают 401

При обновлении существующего realm повторно выполните настройку клиента Keycloak.
В файле окружения Bravo для основного Compose проверьте значения

```dotenv
KEYCLOAK_ISSUER=https://auth.riscvcourse.ru/realms/riscvcourse
KEYCLOAK_AUDIENCE=riscvcourse-agent
KEYCLOAK_JWKS_URL=http://keycloak:8080/realms/riscvcourse/protocol/openid-connect/certs
KEYCLOAK_INTERNAL_HTTP=true
```

Из корня обновлённого проекта при работающем Keycloak выполните

```sh
docker compose run --rm --no-deps keycloak-config
docker compose up -d --build agent-service
```

Настройка добавляет или обновляет mapper клиента riscvcourse-auth-service.
Выйдите из аккаунта и войдите заново для получения свежего access token.
Проверьте в Network пять запросов покупок и отправьте вопрос наставнику.
При повторном отказе проверьте `docker compose logs --since 5m agent-service | grep 'Platform authentication'`.
InvalidAudienceError указывает на aud, InvalidIssuerError на iss, ExpiredSignatureError на истечение срока.
При 503 с JWKS connection failed проверьте доступность адреса ключей из agent-service.
