# Offers

Отдельный микрофронтенд RiscVCourse на `https://offers.riscvcourse.ru/`.
Juno React запускает приложение и определяет экран покупок. Juno MUI используется
для оболочки, панелей, кнопок, полей и списков выбора. Juno Error Boundary
обрабатывает ошибки рендера. Экран покупок находится в `offers_app/src`,
общая верхняя панель и восстановление сессии используют код платформы из `client_app/src`.
Кабинет оператора собирается отдельно из `operator_offers_app`.

Точка входа `src/main.jn`, оболочка `src/OffersShell.jn` и форма подбора курса
`src/RecommendationForm.jn` написаны на JunoScript. Vite компилирует их через
`@junoscript/juno-dom/compiler`. Остальные части интерфейса также находятся в
`src/*.jn`, включая страницу, навигацию и общие элементы управления.
Запросы и типы данных находятся в `src/api.ts` и `src/types.ts`.

В production Traefik направляет страницу и её ресурсы в `offers-frontend`.
Запросы к `/api/agent` и `/contest-api` остаются на основном фронтенде.
Ссылки на покупки открывают страницу полной навигацией, чтобы запрос прошёл
через Traefik. Checkout и проверки доступа продолжают работать через действующие API.

Для локальной разработки запустите основной фронтенд на порту 5173 и выполните
в `offers_app` команды `npm ci` и `npm run dev -- --port 5174`.
Откройте `http://localhost:5174/offers`. Vite проксирует API в основной фронтенд.
Для авторизованного сценария используйте окружение с настроенной сессией.

Для сборки и запуска из корня репозитория:

```sh
docker compose build offers-frontend
docker compose up -d --no-deps offers-frontend
```

При первом переходе пересоберите `frontend`, `delta-frontend`, `students-frontend`,
`playground-frontend`, `login-frontend` и `confirm-frontend`, чтобы обновить ссылки на покупки,
и `auth-service`, чтобы разрешить восстановление сессии с поддомена Offers.
