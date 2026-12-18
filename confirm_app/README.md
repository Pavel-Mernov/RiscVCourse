# RiscVCourse Confirm

Отдельный React/JavaScript-микрофронт на Webpack для ссылок подтверждения регистрации. Письмо Keycloak ведёт на
`https://confirm.riscvcourse.ru/?action=...`; приложение проверяет, что вложенная одноразовая
ссылка принадлежит `auth.riscvcourse.ru` и нужному realm, и только после этого позволяет перейти
к подтверждению. После успешного действия Keycloak возвращает пользователя на
`/?status=success`.

Ссылка восстановления пароля ведёт на `/set-password?action=...`. Форма отображается в
confirm app, а защищённая одноразовая форма Keycloak открывается внутри этой страницы.
После успешного сохранения пользователь автоматически возвращается на страницу входа.

## Локальный запуск

```bash
npm ci
npm run dev
```

Для проверки экрана без настоящего токена откройте `http://localhost:5173`. Production-сборка:

```bash
npm run build
```

В Docker Compose приложение публикуется через Traefik на `confirm.riscvcourse.ru`. Сервис
`keycloak-config` применяет email-тему и разрешённый redirect URI также к уже существующему realm.
