# Contest Service

Сервис на TypeScript и Express управляет курсами, задачами и тестами задач. Публичный адрес API — `https://contests.riscvcourse.ru/api`. Контракт описан в [swagger.yaml](swagger.yaml).

## Запуск

Из корня репозитория:

```bash
docker compose up -d --build contest-service check-service
```

Compose также запустит `contest-mongo`. Для запуска вне контейнера задайте переменные окружения, затем выполните в каталоге `contest_service`:

```bash
npm ci
npm run build
npm start
```

| Переменная | Назначение |
| --- | --- |
| `PORT` | Порт HTTP-сервера, по умолчанию `3002` |
| `MONGODB_URI` | URI MongoDB. По умолчанию `mongodb://localhost:27017`, в Compose `mongodb://contest-mongo:27017` |
| `AGENT_API_UPSTREAM` | Внутренний адрес agent-service, в Compose `http://bravo-api:8000` |
| `AGENT_INTERNAL_SERVICE_TOKEN` | Тот же секрет доступа к agent-service, что и у frontend. Используется при миграции через DeepSeek |
| `CHECK_SERVICE_URL` | Внутренний адрес сервиса проверки, в Compose `http://check-service:3006` |
| `INTERNAL_SERVICE_TOKEN` | Общий секрет contest-service и check-service |
| `KEYCLOAK_URL` | Адрес Keycloak для загрузки ключей подписи, по умолчанию `http://keycloak:8080` |
| `KEYCLOAK_REALM` | Realm, по умолчанию `riscvcourse` |
| `KEYCLOAK_ISSUER` | Ожидаемый издатель токена, по умолчанию `https://auth.riscvcourse.ru/realms/<realm>` |

## Маршруты

- `/api/contests` и `/api/contests/{contestId}` — курсы.
- `/api/contests/{contestId}/tasks` — список и создание задач курса.
- `GET /api/tasks/{taskId}` проверяет доступ к курсу и показывает студенту только открытые примеры из `previewTests`.
- `GET /api/tasks/{taskId}/teacher` возвращает преподавателю все входные данные и исходники эталонов.
- `POST /api/contests/{contestId}/tasks`, `PUT /api/tasks/{taskId}` и `DELETE /api/tasks/{taskId}` создают, изменяют и удаляют задачу целиком.
- `GET /metrics` — метрики Prometheus.

Для защищённых маршрутов передавайте `Authorization: Bearer <accessToken>` с ролью `teacher` в Keycloak.

## MongoDB

При старте сервис создаёт индексы для коллекций `mongo_db.contest` и `mongo_db.task`. Модели находятся в [contest.ts](src/models/contest.ts) и [task.ts](src/models/task.ts). Тесты хранятся в поле `task_data.tests` документа задачи и удаляются вместе с ней.

Второй сервис в той же сети Compose может подключиться к тому же экземпляру MongoDB по `mongodb://contest-mongo:27017` и открыть базу `mongo_db`. Для операций с курсами и задачами предпочтителен HTTP API `contest-service`, чтобы правила записи оставались в одном месте. Если прямой доступ нужен для чтения, включите аутентификацию MongoDB и выдайте второму сервису отдельную учётную запись с ролью `read` на `mongo_db`.

## Эталонные решения и перенос тестов

Для новых задач с кодом обязателен автоматический расчёт ответов. Передайте в `task_data` входные строки и хотя бы одну программу на разрешённом языке.

```json
{
  "languages": ["python3"],
  "solutions": {"python3": "print(sum(map(int, input().split())))"},
  "tests": ["3 8\n", "-2 0\n"],
  "previewTests": [{"input": "1 2\n", "output": "3"}]
}
```

Пустая строка в массиве задаёт запуск без ввода. Сервер передаёт эталоны в `check-service` и записывает `expected_outputs` вместе с задачей после успешной проверки всех тестов. Несколько программ должны дать одинаковые результаты с учётом удаления пробелов по краям. Изменение только условия, баллов или открытых примеров сохраняет кэш. Студенческая проверка читает готовые ответы.

Только ранее созданные задачи с готовыми ответами могут сохранять пары в `tests` без `solutions`. После перевода на эталонный код возврат к готовым ответам недоступен. Поле `input` можно не указывать. Примеры в `previewTests` не участвуют в проверке. Если примеров нет, студенту не показывается ни один тест.

```json
{
  "tests": [{"input": "3 8\n", "output": "11"}, {"input": "-2 0\n", "output": "-2"}],
  "previewTests": [{"input": "1 2\n", "output": "3"}]
}
```

Перед первым запуском новой версии сохраните копию коллекции задач. Пример команды для Bash на сервере с работающей MongoDB

```bash
docker compose exec -T contest-mongo mongodump --db mongo_db --collection task --archive --gzip > "tasks-$(date +%Y%m%d-%H%M%S).archive.gz"
```

При запуске `contest-service` преобразует прежние `expected_output` в `output` и переносит открытые примеры в `previewTests` по старому `tests_shown` (по умолчанию три). Готовые пары работают без эталона. Для подбора эталонов после обновления обоих сервисов выполните

```bash
docker compose exec -T contest-service npm run migrate:references
docker compose exec -T contest-service npm run migrate:references -- --apply
```

Первая команда только проверяет. Вторая сохраняет один эталон на доступном языке, только если код успешно отработал на всех входах и все ответы совпали. Подбор охватывает встроенные упражнения и известные названия в [selectReference.ts](src/selectReference.ts). Команда не изменяет уже заполненные решения и пропускает задачи, отредактированные во время проверки. Код выхода 2 означает, что есть пропуски. Код 1 означает прерывание миграции.

Для других задач можно указать эталон в редакторе или передать файл с одним решением на задачу. Пример формата файла `references.json`

```json
{"task-id": {"python3": "print(int(input()) ** 2)"}}
```

```bash
docker compose exec -T contest-service node dist/migrateReferences.js --file=- --apply < references.json
```

## Последовательное обновление через DeepSeek

Запускайте из корня проекта после резервного копирования коллекции и обновления `contest-service`, `check-service`, `agent-service`. Потребуются настроенные `AGENT_INTERNAL_SERVICE_TOKEN`, `INTERNAL_SERVICE_TOKEN` и ключ DeepSeek у agent-service.

Проверить одну задачу без записи в MongoDB можно командой

```bash
docker compose exec -T contest-service npm run migrate:deepseek -- --limit=1
```

Применить изменения ко всем оставшимся задачам можно командой

```bash
docker compose exec -T contest-service npm run migrate:deepseek -- --apply
```

Фильтры `--contest=ID` и `--task=ID` ограничивают выборку. Лимит учитывает только задачи без эталонов. Например, `--apply --contest=ID --limit=5` обработает до пяти задач одного курса. Без `--apply` запись отключена, но обращения к DeepSeek выполняются и оплачиваются. Если нужно проверить первые результаты без повторных затрат, начните с `--apply --limit=1` после резервного копирования.

Для каждой задачи сервис делает запрос `kind=task`, `mode=edit` в тот же обработчик, которым пользуется страница редактирования. В DeepSeek отправляются условие, параметры, открытые примеры и исходные тесты с ответами. Работы студентов не используются. Из результата берётся только один эталон на разрешённом языке. Входные строки, параметры и примеры берутся из исходного документа. Перед записью программа запускается на всех прежних тестах. При ошибке черновика или несовпадении ответов возможен один дополнительный запрос на исправление.

Скрипт идёт по задачам последовательно в порядке MongoDB `_id`. Задачи с эталонами, без проверяемых ответов или с неустранёнными ошибками остаются без изменений. При недоступности сервисов, проблемах с авторизацией или исчерпании баланса скрипт останавливается. После устранения причины повторите ту же команду. Уже записанные решения будут пропущены.

В отчёте `existing` означает задачи с эталоном, `verified` — успешно проверенные программы, `migrated` — сохранённые задачи, `skipped` — задачи, требующие внимания. Проверка гарантирует совпадение на имеющихся тестах, но не доказывает правильность программы на произвольных данных.

## Проверки

```bash
npm test -- --runInBand
```

Тесты маршрутов подменяют слой хранения и запускаются без MongoDB.
