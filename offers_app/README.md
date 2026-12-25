# Offers

Отдельный микрофронтенд RiscVCourse для страницы `/offers`.
Juno React запускает приложение, Juno MUI оформляет оболочку, Juno Error Boundary
обрабатывает ошибки рендера. Экран покупок, верхняя панель и восстановление сессии
используют общий код из `client_app/src`.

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
`playground-frontend`, `login-frontend` и `confirm-frontend`, чтобы обновить ссылки на покупки.
