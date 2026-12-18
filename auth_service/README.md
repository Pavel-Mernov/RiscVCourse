# Auth Service

Сервис аутентификации RiscVCourse на TypeScript и Express. Keycloak хранит учётные записи, назначает роли `student` и `teacher` и выдаёт токены. Auth Service предоставляет API для регистрации, входа и добавления студентов преподавателями.

## Настройка и запуск

Создайте `auth_service/.env` по образцу [.env.example](.env.example).

| Переменная | Назначение |
| --- | --- |
| `PORT` | Порт HTTP-сервера, по умолчанию `3005` |
| `KEYCLOAK_URL` | Адрес Keycloak, доступный сервису. В Compose используется `http://keycloak:8080` |
| `KEYCLOAK_REALM` | Realm, по умолчанию в Compose `riscvcourse` |
| `KEYCLOAK_CLIENT_ID` | Идентификатор клиента, в Compose `riscvcourse-auth-service` |
| `CONFIRM_APP_URL` | Публичный адрес микрофронта подтверждения, по умолчанию `https://confirm.riscvcourse.ru` |
| `CLIENT_SECRET` | Секрет клиента. Compose передаёт его из `AUTH_CLIENT_SECRET` |

При запуске через Compose задайте `AUTH_CLIENT_SECRET` в окружении Compose или в корневом `.env`. Из корня репозитория выполните:

```bash
docker compose up -d --build auth-service
```

Для запуска без контейнера укажите в `KEYCLOAK_URL` адрес уже запущенного Keycloak, доступный с вашей машины. Выполните из каталога `auth_service`:

```bash
npm ci
npm run build
node dist/server.js
```

Локально API доступен по адресу `http://localhost:3005/api`. Настройки realm, прав сервисного аккаунта и SMTP описаны в [корневом README](../README.md#авторизация-через-keycloak).

## API

| Метод и путь | Назначение |
| --- | --- |
| `POST /api/register` | Зарегистрировать студента или преподавателя и отправить письмо для подтверждения email |
| `POST /api/forgot-password` | Отправить письмо со ссылкой для восстановления пароля |
| `POST /api/login` | Принять `login` и `password`, вернуть `accessToken` и установить HttpOnly-cookie `refreshToken` |
| `POST /api/refresh` | Обновить токены по cookie `refreshToken` |
| `POST /api/logout` | Завершить сессию и удалить cookie |
| `GET /api/students` | Получить список студентов. Требуется роль `teacher` |
| `POST /api/students` | Создать студента с временным паролем. Требуется роль `teacher` |
| `GET /api/users/:email` | Получить профиль по email. Преподаватель может запрашивать чужие профили, остальные пользователи могут запрашивать свой |

Для защищённых маршрутов передавайте `Authorization: Bearer <accessToken>`. При добавлении студента сервис берёт email текущего преподавателя из Keycloak и сохраняет его в пользовательском атрибуте `added_by`. API возвращает этот атрибут как опциональную строку. У студентов, зарегистрировавшихся самостоятельно, поле отсутствует.

Схемы запросов и ответов описаны в [swagger.yaml](swagger.yaml).

## Проверки

Выполните из каталога `auth_service`:

```bash
npm test -- --runInBand
npm run test:coverage
```

Интеграционные тесты включаются переменной `RUN_INTEGRATION_TESTS=true` и используют доступный Keycloak с тестовыми учётными записями. Jest загружает настройки из `.env.test`.
