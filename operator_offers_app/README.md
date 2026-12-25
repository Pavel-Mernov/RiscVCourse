# Offers Operator

Кабинет оператора на `https://operator.offers.riscvcourse.ru/`.
Интерфейс использует общую оболочку Juno, существующую сессию RiscVCourse
и серверные проверки прав оператора.

Для локальной разработки запустите основной фронтенд на порту 5173.
В этом каталоге выполните `npm ci` и `npm run dev -- --port 5175`.

Для сборки контейнера из корня репозитория выполните
`docker compose build operator-offers-frontend`.
При первой выкладке для обоих поддоменов нужны обновлённые
`frontend`, `login-frontend` и `auth-service`.
