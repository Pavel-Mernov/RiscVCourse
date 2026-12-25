# Offers Operator

Кабинет оператора на `https://operator.offers.riscvcourse.ru/`.
Экран и состояние выбранного раздела используют Juno React. Панели, кнопки
и формы собраны из компонентов Juno MUI, общих с экраном покупок.
Кабинет использует существующую сессию RiscVCourse и серверные проверки прав оператора.

Точка входа `src/main.jn` и переключатель разделов `src/OperatorNavigation.jn`
написаны на JunoScript и компилируются браузерным компилятором.
Страница и отчёты написаны на JunoScript в `src/OperatorPage.jn` и `src/evidence.jn`.
Запросы и типы данных остаются в TypeScript.

Для локальной разработки запустите основной фронтенд на порту 5173.
В этом каталоге выполните `npm ci` и `npm run dev -- --port 5175`.

Для сборки контейнера из корня репозитория выполните
`docker compose build operator-offers-frontend`.
При первой выкладке для обоих поддоменов нужны обновлённые
`frontend`, `login-frontend` и `auth-service`.
