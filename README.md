# RiscVCourse

**Онлайн-платформа для изучения архитектуры и ассемблера RISC-V.**

RiscVCourse объединяет учебные материалы, задания и автоматическую проверку программ. Преподаватели создают задания и объединяют их в курсы. Студенты изучают теорию, решают задачи на ассемблере RISC-V и отслеживают результаты. Автоматическая компиляция и запуск тестов сокращают объём ручной проверки.

**Сайт проекта** — [riscvcourse.ru](https://riscvcourse.ru).

## Зачем нужен RiscVCourse

Многие образовательные платформы и системы проведения олимпиад не поддерживают ассемблер RISC-V. Из-за этого студентам сложнее практиковаться, а преподавателям приходится проверять программы вручную. RiscVCourse объединяет обучение в курсах с автоматической проверкой решений на RISC-V.

## Возможности

- Просматривать открытые курсы. После входа доступны курсы с учётом прав пользователя и поиск по названию.
- Создавать и настраивать курсы с описанием, правилами доступа, сроком сдачи и порядком заданий.
- Добавлять теорию, задания с выбором ответа, задания с коротким ответом и задачи по программированию.
- Задавать варианты и правильные ответы, баллы, ограничения числа попыток, тесты и лимиты выполнения в зависимости от типа задания.
- Отправлять ответы и программы на ассемблере RISC-V, смотреть вердикты проверки и историю посылок.
- Пробовать ассемблерный код в песочнице вне курса.
- Следить за результатами студентов и курсов в отчётах преподавателя.
- Смотреть [карту учебного пути](agent_service/docs/learning-journey.md), возвращаться к сложным темам и разбирать задачи с ИИ-наставником.

## Как устроено обучение

Преподаватель готовит материалы и задания и организует их в курсы. Студенты изучают материалы и отправляют ответы через платформу. Решения задач по программированию поступают в сервис компиляции и проверяются на тестах преподавателя. Сервис выполнения запускает ассемблерную программу через RARS в изолированном контейнере и возвращает результат для истории посылок и начисления баллов.

## Архитектура и технологии

Проект состоит из веб-клиента на Next.js и отдельных серверных сервисов на Node.js и TypeScript. MongoDB хранит курсы и задачи, PostgreSQL хранит посылки, а Redis используется в сервисе тестовой аутентификации. Traefik направляет запросы к сервисам. Компиляция и выполнение программ вынесены в отдельные сервисы.

| Каталог или файл | Назначение | Основные технологии |
| --- | --- | --- |
| `client_app/` | Веб-интерфейс, страницы курсов, редакторы заданий, песочница и отчёты | Next.js, React, TypeScript, Material UI |
| `contest_service/` | Курсы, задания и вложенные тесты | Node.js, TypeScript, Express, MongoDB |
| `submission_service/` | Посылки, результаты и начисление баллов | Node.js, TypeScript, Express, PostgreSQL |
| `check_service/` | Проверка ответов и оркестрация записи вердиктов | JunoScript, Node.js |
| `RiscVCourse-Compile-Services` (отдельный репозиторий) | API компиляции для RARS | Spring Boot, Kotlin, RARS |
| `mock_auth_service/` | Тестовая аутентификация в текущей конфигурации Compose | Node.js, TypeScript, Express, Redis |
| `auth_service/`, `keycloak/` | Отдельная реализация аутентификации и конфигурация Keycloak | Node.js, Keycloak |
| `agent_service/` | Прототип коммерческого агента: предложения по учебным сигналам, тестовая оплата и лицензии | Django, Celery, PostgreSQL, Redis, DeepSeek, MCP ЮKassa |
| `docker-compose.yml`, `traefik.yml` | Запуск сервисов и маршрутизация HTTP-запросов | Docker Compose, Traefik |
| `k8s/` | Манифесты Kubernetes для отдельных сервисов | Kubernetes |

Контракты API описаны в корневом файле `swagger.yaml` и в спецификациях отдельных сервисов.

## Требования

- Node.js 22 и npm для разработки фронтенда.
- Docker с плагином Docker Compose для запуска сервисов в контейнерах.
- Настройки баз данных, аутентификации, адресов API и маршрутизации для вашего окружения.

## Локальный запуск фронтенда

```bash
cd client_app
npm ci
npm run dev
```

Сервер разработки Next.js запускается по адресу [localhost:5173](http://localhost:5173). Фронтенду нужны доступные серверные сервисы с настройками для выбранного окружения.

Если npm работает в автономном режиме и пакетов нет в кеше, выполните `npm ci --offline=false --prefer-offline` из каталога `client_app/` при доступе к интернету. Эту же команду можно повторить после обрыва загрузки, чтобы использовать пакеты, которые npm уже сохранил.

Для сборки и запуска production-версии выполните из каталога `client_app/`:

```bash
npm run build
npm start
```

## Запуск сервисов через Docker Compose

Перед запуском проверьте `docker-compose.yml` и настройки сервисов. Текущие правила маршрутизации рассчитаны на домены проекта, включая `check.riscvcourse.ru` и `submission.riscvcourse.ru`. Для локального окружения адаптируйте правила хостов, адреса API во фронтенде и TLS. Обязательно задайте одинаковый секрет `INTERNAL_SERVICE_TOKEN` для внутренних вызовов между сервисами.

```bash
docker compose up --build
```

В состав Compose входят Traefik, фронтенд, сервисы курсов, проверки и посылок с базами данных, Redis и сервис аутентификации. `check_service` читает задания через внутренний API `contest_service` и записывает посылки и вердикты через внутренний API `submission_service`; прямой доступ к MongoDB ему не требуется. Сервисы компиляции развёрнуты отдельно по адресам `riscv.riscvcourse.ru` и `python.riscvcourse.ru`.

### Приватный адрес Python-компилятора

Для проверки Python-решений на сервере укажите `PYTHON_COMPILER_URL` в корневом `.env` проекта `RiscVCourse`. Адрес должен быть доступен из контейнера `check-service` по приватной сети. Например, если WireGuard-адрес VM компиляторов — `10.50.0.2`:

```dotenv
PYTHON_COMPILER_URL=http://10.50.0.2:8000/riscvcourse.compiler.v1.Compiler/Compile
```

Для локального запуска Compose переменную можно оставить пустой. Проверка Python требует доступного RPC. После изменения адреса примените настройки командой `docker compose up -d --no-deps check-service`.

Для NASM, C/C++, C# и Java/Kotlin можно переопределить адреса нативного gRPC через `ASM_COMPILER_URL`, `CCPP_COMPILER_URL`, `CSHARP_COMPILER_URL` и `JVM_COMPILER_URL` в том же `.env`. Если переменные пусты, используются публичные поддомены. RISC-V, Python и NASM поддерживают проверку на тестах. Для C#, C/C++ и Java/Kotlin без настроенного исполнителя доступен результат компиляции с диагностикой.

Чтобы включить проверку Java/Kotlin на тестах, настройте [изолированный исполнитель на VM компиляторов](https://github.com/Pavel-Mernov/RiscVCourse-Compile-Services/tree/main/jvm/runner) и задайте в основном `.env` значение `JVM_RUNNER_URL=https://java.riscvcourse.ru`. Traefik принимает вызовы Run только с разрешённого IP сервера проверки. Проверяющий сервис собирает JAR один раз и запускает его отдельно на каждом тесте.

Для C и C++ разверните [изолированный исполнитель на VM компиляторов](https://github.com/Pavel-Mernov/RiscVCourse-Compile-Services/tree/main/ccpp), задайте `CCPP_RUNNER_URL=https://ccpp.riscvcourse.ru` в основном `.env` и пересоберите `check-service`. Сервис компонует исполняемый файл один раз и запускает его отдельно для каждого теста.

Для C# разверните [изолированный .NET-исполнитель на VM компиляторов](https://github.com/Pavel-Mernov/RiscVCourse-Compile-Services/tree/main/csharp), задайте `CSHARP_RUNNER_URL=https://cs.riscvcourse.ru` в основном `.env` и пересоберите `check-service`. Сервис компилирует сборку один раз и запускает её отдельно для каждого теста.

Для JavaScript, TypeScript и JunoScript разверните [компилятор и изолированный исполнитель](https://github.com/Pavel-Mernov/RiscVCourse-Compile-Services/tree/main/js), задайте `JS_RUNNER_URL=https://js.riscvcourse.ru` в основном `.env` и пересоберите `check-service`. Сервис компилирует решение один раз и запускает его отдельно для каждого теста. При пустом `JS_RUNNER_URL` доступна проверка синтаксиса через `JS_COMPILER_URL` или стандартный адрес `js.riscvcourse.ru`.

Для Go разверните [Go-компилятор и исполнитель](https://github.com/Pavel-Mernov/RiscVCourse-Compile-Services/tree/main/go), задайте `GO_RUNNER_URL=https://go.riscvcourse.ru` в основном `.env` и пересоберите `check-service`. Решение из одного файла `package main` компилируется один раз и запускается отдельно на каждом тесте. Без `GO_RUNNER_URL` доступна компиляция с диагностикой. Публичный адрес компиляции можно переопределить через `GO_COMPILER_URL`.

Для Rust разверните [Rust-компилятор и исполнитель](https://github.com/Pavel-Mernov/RiscVCourse-Compile-Services/tree/main/rust), задайте `RUST_RUNNER_URL=https://rust.riscvcourse.ru` в основном `.env` и пересоберите `check-service`. Сервис компилирует один файл Rust со стандартной библиотекой и запускает бинарник отдельно на каждом тесте. Без `RUST_RUNNER_URL` доступна компиляция с диагностикой. Публичный адрес компиляции можно переопределить через `RUST_COMPILER_URL`.

Для PHP разверните [изолированный исполнитель на VM компиляторов](https://github.com/Pavel-Mernov/RiscVCourse-Compile-Services/tree/main/php), задайте `PHP_RUNNER_URL=https://php.riscvcourse.ru` в основном `.env` и пересоберите `check-service`. Проверка синтаксиса выполняется один раз, затем PHP-решение запускается для каждого теста. При пустом `PHP_RUNNER_URL` доступна проверка синтаксиса через `PHP_COMPILER_URL` или стандартный адрес `php.riscvcourse.ru`.

### Микрофронтенд входа

`login_app/` обслуживает вход и регистрацию на `login.riscvcourse.ru`. Направьте DNS-запись на основную VM с Traefik и обновите сервисы командой `docker compose up -d --build --no-deps auth-service login-frontend frontend`. Старые ссылки вида `/login` перенаправляются на микрофронтенд. Параметр `returnTo` сохраняет путь к задаче после входа.

### Сертификат TLS на VM

Для `riscvcourse.ru` Traefik загружает сертификат REG.RU через файловый провайдер. Роутеры поддоменов, включая `check.riscvcourse.ru` и `submission.riscvcourse.ru`, получают сертификаты через Let’s Encrypt.

На VM подготовьте каталог `/etc/riscvcourse/tls/`. Положите туда `fullchain.pem` с сертификатом сайта и промежуточной цепочкой и соответствующий `privkey.pem` с правами `600`. Храните приватный ключ вне репозитория. Создайте в том же каталоге файл `tls.yml`:

```yaml
tls:
  certificates:
    - certFile: /etc/traefik/tls/fullchain.pem
      keyFile: /etc/traefik/tls/privkey.pem
```

Если образ фронтенда уже собран, примените настройки из каталога проекта:

```bash
docker compose config -q &&
  docker compose up -d --no-build --no-deps traefik frontend
docker compose logs --tail=50 traefik
```

## Agent Service

Agent Service получает агрегаты учебного прогресса и подбирает предложение из серверного каталога с помощью DeepSeek. После согласия пользователя сервис проводит тестовую оплату через MCP ЮKassa и при подтверждении оплаты выдаёт локальную тестовую лицензию. Функции агента и оплаты по умолчанию выключены.

Сервис запускается отдельным проектом Docker Compose из каталога `agent_service/`. В него входят API, миграции, Celery Worker, Celery Beat, PostgreSQL и Redis. Подготовьте `.env` по примеру из этого каталога и заполните параметры по инструкции. После запуска готовность API можно проверить на `http://127.0.0.1:8010/readyz`.

### Интеграция с личным кабинетом

- В [личном кабинете](https://riscvcourse.ru/account) откройте **Мои покупки**. Из каталога курсов можно открыть карточку платного курса и отдельно подтвердить цену разовой покупки. Там же доступны персональные предложения, их объяснения, история заказов и платежей, лицензии и напоминания.
- Студент может выбрать курс и запросить рекомендацию. Сервер фронтенда проверяет сессию, получает реальные посылки и отправляет агенту только сводку: число заданий, решённых задач и попыток. Повтор с тем же прогрессом использует тот же ключ события.
- Для оформления покупатель явно подтверждает сумму и валюту предложения. Статус заказа обновляется автоматически. Когда Bravo возвращает проверенную ссылку ЮKassa, её можно открыть для тестовой оплаты. Оплата требует настроенного тестового магазина и включённого `PAYMENTS_ENABLED`.
- В **Кабинете оператора** доступны очередь целей, приоритет, пауза, возобновление и отмена, журнал, каталог, правила цены, расчёт скидки и отчёты. Права проверяет Bravo по локальному флагу `is_staff`.

Для общего Docker-стенда настройте Keycloak audience `riscvcourse-agent` по [инструкции команды](agent_service/docs/team-run.md#alpha-и-keycloak). В `agent_service/.env` установите доверенный issuer и JWKS URL, `KEYCLOAK_AUDIENCE=riscvcourse-agent` и отдельный `INTERNAL_SERVICE_TOKEN`. В корневом `.env` задайте `AGENT_API_UPSTREAM=http://bravo-api:8000` и `AGENT_INTERNAL_SERVICE_TOKEN` с тем же значением, что у агента. Этот секрет используется только между серверами и не передаётся браузеру.

```bash
docker network inspect riscvcourse-team >/dev/null 2>&1 || docker network create riscvcourse-team
(cd agent_service && docker compose -f compose.yaml -f compose.team.yaml up -d --build --wait)
docker compose -f docker-compose.yml -f compose.agent-network.yml up -d --build --no-deps frontend contest-service
```

Для платных курсов Contest Service также подключается к сети агента и использует `AGENT_API_UPSTREAM` для проверки прав перед выдачей уроков. [Как открыть продажи курса](agent_service/docs/pricing.md#публикация-курса)

Для вынесенного стенда в `AGENT_API_UPSTREAM` можно указать HTTPS-адрес Bravo. Сигнал о достижении лимита преподавателем, выдача командных мест и применение коммерческих лицензий к учебным правам описаны в [контракте Alpha и Bravo](agent_service/docs/team-integration.md). Эти сценарии требуют правил лимитов и защищённых функций на стороне платформы и пока не подключены.

Для нового realm Audience mapper уже есть в шаблоне Keycloak. Для существующего realm добавьте его вручную и войдите заново, чтобы получить токен с новой аудиторией. При первом обновлении пересоздайте контейнер Keycloak через Compose, чтобы Traefik применил маршруты JWKS и UserInfo. Для публичного JWKS используйте `https://auth.riscvcourse.ru/realms/riscvcourse/protocol/openid-connect/certs`.

- [README Agent Service: запуск, настройка и тестовый сценарий](agent_service/README.md)
- [Архитектура](agent_service/docs/architecture.md) и [контракт API](agent_service/docs/api-contract.md)
- [OpenAPI](agent_service/docs/openapi.json), [интеграция с MCP](agent_service/docs/mcp-integration.md) и [совместный запуск](agent_service/docs/team-run.md)
- [Концепция фронтенда (PDF)](output/pdf/RiscVCourse-Frontend-Concept.pdf)

## Документация API

- [Общая спецификация API](swagger.yaml)
- Спецификации сервисов: `contest_service/swagger.yaml`, `submission_service/swagger.yaml`, `check_service/swagger.yaml` и `auth_service/swagger.yaml`

## О проекте

- **Проект** — онлайн-платформа для изучения архитектуры и ассемблера RISC-V.
- **Автор** — Павел Мернов.
- **Сайт** — [riscvcourse.ru](https://riscvcourse.ru).
- **Репозиторий** — [Pavel-Mernov/RiscVCourse](https://github.com/Pavel-Mernov/RiscVCourse).
# Авторизация через Keycloak

Auth API доступен по `https://auth.riscvcourse.ru/api`. При первом запуске Keycloak импортирует realm `riscvcourse`, роли `student` и `teacher` и service account для `auth-service`.

Перед production-запуском задайте одинаковый секрет клиента для Keycloak и auth-service:

```env
AUTH_CLIENT_SECRET=<strong-random-secret>
KC_BOOTSTRAP_ADMIN_USERNAME=<keycloak-admin-username>
KC_BOOTSTRAP_ADMIN_PASSWORD=<keycloak-admin-password>
```

Запуск:

```bash
docker compose up -d --build
```

Пока SMTP не настроен, Compose по умолчанию создаёт аккаунты без подтверждения email. После настройки
`KC_SMTP_HOST`, `KC_SMTP_FROM` и остальных SMTP-параметров задайте `EMAIL_VERIFICATION_ENABLED=true`,
чтобы регистрация отправляла письмо подтверждения. Если включить проверку email без рабочего SMTP,
Keycloak отклонит отправку action email и регистрация завершится ошибкой.

Realm import выполняется только при отсутствии realm с таким именем. Если `riscvcourse` уже создан вручную, роли и права service account (`manage-users`, `view-users`, `query-users`, `view-realm`) нужно сверить в Keycloak Admin Console.

Для писем подтверждения и восстановления пароля задайте в окружении Compose `KC_SMTP_HOST`, `KC_SMTP_USER` и `KC_SMTP_PASSWORD`. Если `KC_SMTP_FROM` не задан, используется `KC_SMTP_USER`. По умолчанию используется порт 587, SMTP-аутентификация и STARTTLS. При необходимости измените `KC_SMTP_PORT`, `KC_SMTP_AUTH`, `KC_SMTP_STARTTLS` и `KC_SMTP_SSL`.

Для уже существующего realm настройте SMTP вручную в Keycloak (Realm settings → Email). Чтобы требовать подтверждения и у существующих аккаунтов с неподтверждённым адресом, включите Verify email в Realm settings → Login. Ссылка из письма действует 24 часа.

В существующем realm добавьте `https://riscvcourse.ru/registration-confirmed` в Valid redirect URIs клиента `riscvcourse-auth-service`. Keycloak использует этот адрес для возврата на сайт после подтверждения.
