# Contest Service

Сервис на TypeScript и Express управляет контестами, задачами и тестами задач. Публичный адрес API — `https://contests.riscvcourse.ru/api`. Контракт описан в [swagger.yaml](swagger.yaml).

## Запуск

Из корня репозитория:

```bash
docker compose up -d --build contest-service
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
| `KEYCLOAK_URL` | Адрес Keycloak для загрузки ключей подписи, по умолчанию `http://keycloak:8080` |
| `KEYCLOAK_REALM` | Realm, по умолчанию `riscvcourse` |
| `KEYCLOAK_ISSUER` | Ожидаемый издатель токена, по умолчанию `https://auth.riscvcourse.ru/realms/<realm>` |

## Маршруты

- `/api/contests` и `/api/contests/{contestId}` — контести.
- `/api/contests/{contestId}/tasks` — список и создание задач контеста.
- `/api/tasks/{taskId}` — получение, обновление и удаление задачи. Требуется роль `teacher`.
- `GET /api/tasks/{taskId}/teacher` — публичный маршрут получения задачи. Текущая проекция MongoDB исключает вложенные тесты из ответа.
- `POST /api/tasks/{taskId}/tests` и `/api/tests/{idTest}` — создание, чтение, обновление и удаление отдельного вложенного теста. Требуется роль `teacher`.
- `GET /metrics` — метрики Prometheus.

Для защищённых маршрутов передавайте `Authorization: Bearer <accessToken>` с ролью `teacher` в Keycloak.

## MongoDB

При старте сервис создаёт индексы для коллекций `mongo_db.contest` и `mongo_db.task`. Модели находятся в [contest.ts](src/models/contest.ts) и [task.ts](src/models/task.ts). Тесты хранятся в поле `task_data.tests` документа задачи и удаляются вместе с ней.

Второй сервис в той же сети Compose может подключиться к тому же экземпляру MongoDB по `mongodb://contest-mongo:27017` и открыть базу `mongo_db`. Для операций с контестами и задачами предпочтителен HTTP API `contest-service`, чтобы правила записи оставались в одном месте. Если прямой доступ нужен для чтения, включите аутентификацию MongoDB и выдайте второму сервису отдельную учётную запись с ролью `read` на `mongo_db`.

## Проверки

```bash
npm test -- --runInBand
```

Тесты маршрутов подменяют слой хранения и запускаются без MongoDB.
