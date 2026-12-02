# API Bravo для Alpha

**Старт:** [OpenAPI](openapi.json) · [серверный клиент Alpha](../examples/alpha_client.mjs) · [совместный запуск](team-run.md)

В общей Docker-сети сервер Alpha обращается к `http://bravo-api:8000`. Для процессов на одной машине используйте `http://127.0.0.1:8010`. Если Alpha и Bravo запущены на разных компьютерах, используйте HTTPS-адрес общего стенда.

## Как передавать авторизацию

- **Покупатель:** `Authorization: Bearer <Keycloak access token>`. Аудитория токена должна совпадать с `KEYCLOAK_AUDIENCE` у Bravo. На командном стенде используем значение `riscvcourse-agent`. [Настройка Keycloak](team-run.md#alpha-и-keycloak)
- **Сервер Alpha:** `Authorization: Service <INTERNAL_SERVICE_TOKEN>`. Секрет хранится у обеих серверных частей. Alpha сам извлекает `subject` из проверенной идентичности.
- **Оператор:** пользовательский Bearer и локальная роль `is_staff` в Bravo.

Браузер обращается к серверу Alpha, который вызывает внутренние маршруты Bravo. Так сервисный токен остаётся на серверной стороне.

## Продажа курсов

Для витрины используйте публичный `GET /api/courses/`, а для выбора курса — `POST /api/courses/{course_id}/select/` с Bearer. Цена и ID курса приходят с сервера. Запрос персональной цены `POST /api/courses/{course_id}/recommend/` возвращает `goal_id`. Доступ подтверждается через `GET /api/courses/{course_id}/access/` с токеном покупателя. Платный курс проверяется в Contest Service на выдаче программы и каждого урока. Старые маршруты тарифа оставлены для ранее подключённых клиентов.

## 1. Событие → предложение

1. **`POST /api/internal/events/`** с сервисным токеном.

   ```json
   {
     "key": "progress-stable-source-id",
     "kind": "student.progress_updated",
     "subject": "verified-keycloak-sub",
     "payload": {"assigned": 8, "completed": 2, "attempts": 12}
   }
   ```

   Ответ `202` содержит `event_id` и `goal_id`. При повторе события сохраните `key` и то же содержимое. При конфликте содержимого API вернёт `409`. Для преподавателя используйте `teacher.limit_reached` с `payload.contest_id` и необязательным `requested_seats`.

2. **`GET /api/goals/{goal_id}/`** с Bearer показывает состояние и вложенный `offer`. Для общего списка покупателя есть **`GET /api/offers/`**. Для витрины активных тарифов используйте **`GET /api/tariffs/`**.
3. На карточке берите `base_amount`, `amount`, `discount_percent`, `currency`, `days`, `seat_capacity` и `expires_at` из ответа. Срок в часах, описание, возможности и квоты приходят в `catalog_snapshot`. Деньги и скидка приходят строками. Кнопка покупки доступна при `status=awaiting_consent`, действующем сроке предложения и `paused=false`.
4. Для объяснения рекомендации вызывайте **`GET /api/goals/{goal_id}/explanation/`**. Для отказа покупателя используйте **`POST /api/offers/{offer_id}/decline/`**.

### Выбор тарифа из каталога

`POST /api/tariffs/{code}/select/` с Bearer создаёт или возвращает предложение по выбранному активному студенческому тарифу. Цена, валюта и срок берутся из Bravo. В ответе есть `id` предложения, `tariff`, `amount`, `currency`, `days` и `expires_at`, а также снимок условий `product`. После выбора покажите покупателю цену и запросите отдельное согласие через существующий маршрут оплаты.

### Учёт показов

Когда карточка действительно появилась на экране, отправьте `POST /api/commerce/impressions/` с Bearer и телом, например `{"kind":"tariff.viewed","target":"lab-pass"}`. Для `offer.displayed` идентификатор цели — UUID оферты, для `recovery.reminder_displayed` — ключ напоминания. Для успешно принятого события и его повтора сервер вернёт 204.

## 2. Согласие → заказ → оплата

1. **`POST /api/offers/{offer_id}/accept/`** с Bearer после действия покупателя. Подставьте точную сумму из `offer.amount`:

   ```json
   {"accepted": true, "amount": "441.00", "currency": "RUB"}
   ```

   Ответ с `order_id` приходит как `202` для нового заказа или `200` для существующего при повторе согласия.

2. **`GET /api/orders/{order_id}/`** возвращает статус и `checkout_url`. Пока ссылка пуста, покажите обработку. После появления ссылки откройте страницу оплаты. После возврата пользователя получите статус ещё раз. `paid` означает подтверждённую оплату, `canceled` — отмену, `review` — ручную проверку.
3. Для истории покупателя доступны **`GET /api/orders/`** и **`GET /api/payments/`**. API покупателя также предоставляет **`GET /api/v1/reminders/`** для напоминаний.

При `PAYMENTS_ENABLED=false` остаются доступны событие, подбор тарифа и отображение предложения. Подтверждение заказа возвращает `409`. На стенде с тестовой ЮKassa доступность оплаты проверяется отдельно.

## 3. Лицензия и доступ

- **`GET /api/licenses/`** с Bearer показывает лицензии покупателя.
- **`POST /api/internal/licenses/entitlements/`** с сервисным токеном проверяет право доступа для `{"subject":"verified-keycloak-sub","contest_id":"lab"}`. Для командного доступа передайте нужный `contest_id`. В ответе доступны `active` и `segments`. Сервер Alpha использует эти данные для допуска к защищённой функции.
- **`POST /api/internal/licenses/{order_id}/seats/`** управляет местами. Тело содержит `actor` владельца, `subject` участника, `contest_id` и `action` со значением `grant` или `revoke`. Alpha проверяет идентичности и принадлежность участника контесту до вызова.

- Для отдельных функций используйте `POST /api/internal/licenses/features/`. Для списания единицы квоты вызывайте `POST /api/internal/licenses/usage/` на сервере платформы со стабильным `request_key`. Корпоративному преподавателю передавайте `seat_role: "teacher"` при назначении места. [Подробности](pricing.md#контракт-для-платформы)

## 4. Кабинет оператора

- **`GET /api/agents/goals/`**, **`PATCH /api/agents/goals/{id}/`** — очередь целей, приоритет и управление состоянием.
- **`GET /api/agents/tasks/`**, **`GET /api/agents/actions/`** — состояние задач и журнал.
- **`GET /api/agents/pricing/catalog/`**, **`PUT /api/agents/pricing/catalog/{code}/`** — каталог с черновиками и редактирование.
- **`GET|PATCH /api/agents/pricing/policy/`**, **`POST /api/agents/pricing/preview/`** — правила цены и предварительный расчёт.
- **`GET /api/analytics/overview/`**, **`GET /api/analytics/cohorts/`**, **`GET /api/analytics/recovery/`** — метрики, воронка и отчёт эксперимента.

Первый совместный прогон описан в [инструкции стенда](team-run.md#проверка-контрактов-до-подключения-веток-команды). Для подключения интерфейса начните с цепочки **событие → цель → карточка предложения**. Затем добавьте заказ и проверку доступа.
