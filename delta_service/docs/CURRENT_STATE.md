# Состояние RiscVCourse после DELTA-04

## Управление локальным каталогом

Страница `/delta` предназначена для добавления снимков курсов из общей базы
Contest Service в локальную SQLite и удаления этих снимков. Создание задач
на этой странице убрано. Таблица `delta_courses` хранится в том же постоянном
томе, что и тематическая разметка, и доступна воркеру и внутреннему API.
Операции требуют роли преподавателя и межсервисной авторизации. Поддержка
MySQL не заявляется до появления драйвера, подключения и миграций.

Проверено 3 декабря 2026 года по московскому времени. Внешние refs и файлы
прочитаны по точным SHA через GitHub. Прямой Git-доступ к GitHub из рабочей
среды не установился на порту 443, поэтому объекты main и PR #3 в локальный
Git не загружались. Локальные `main` и `origin/main` указывали на
`94ec508aeb1ee5860d35d27418ed94e651793b5b` при предыдущей проверке.
Рабочая база DELTA-04 — опубликованный `100c62e`. Реализация DELTA-04
проверена в рабочей копии. DELTA-03B ожидает согласования команды.

| Репозиторий | Ветка, PR или этап | Точный SHA | Статус |
| --- | --- | --- | --- |
| Pavel-Mernov/RiscVCourse | DELTA-01 | `3a84da0d711a4e85e82c1b486329b1a003bf6cbd` | Опубликован в истории Delta |
| Pavel-Mernov/RiscVCourse | DELTA-02A | `0767395a4d788a922d814b0230e15a95fa20f070` | Опубликован в истории Delta |
| Pavel-Mernov/RiscVCourse | DELTA-02B | `7f41b87c60830a3c341a7d5dc8748de126415697` | Опубликован в истории Delta |
| Pavel-Mernov/RiscVCourse | DELTA-02C | `d2f24ccb8c072b28e2e7701eec2089c6c12e441c` | Опубликован в истории Delta |
| Pavel-Mernov/RiscVCourse | Актуализация контекста | `7fddf62d10a02505ab37c3634387974bd9ec7cac` | Опубликована в истории Delta |
| Pavel-Mernov/RiscVCourse | `feature/delta-baseline`, DELTA-03A | `100c62e22ccfd4824d715e4873745016a38acb53` | HEAD ветки на GitHub и база рабочей копии |
| Pavel-Mernov/RiscVCourse | `main` | `333f2fe66161096793591aa46a7c4eeb5e2f1317` | HEAD ветки на GitHub |
| Pavel-Mernov/RiscVCourse | `docs/product-vision-rfc`, PR #2 | `6d1221ffdffe4ffe1a8fe9eca47b34718722b0ba` | Открытый черновик RFC |
| worker4556/RiscVCourse | `prep/course-mvp-alpha`, PR #3 в Pavel-Mernov/RiscVCourse | `87deefccdbd09275d7ec65485875ee257bfe2ace` | Открыт, с main не объединён |

Main на один коммит опережает ранее проверенный `358b1cf`. Последний
коммит обновляет Check Service до JunoScript 0.1.3 и Node 26. Проверенные
маршруты Delta и учебного прогресса сохраняют legacy-схему.
При будущей стыковке особенно проверить
общие файлы Next.js и Compose. Ранний отчёт про push 403 и локальный
`5835140` относится к исторической попытке публикации.
[Сравнение main и Delta](https://github.com/Pavel-Mernov/RiscVCourse/compare/main...feature/delta-baseline) ·
[Изменения main после 358b1cf](https://github.com/Pavel-Mernov/RiscVCourse/compare/358b1cf5c64f8b3483ce893d41b60fd014cfc46f...333f2fe66161096793591aa46a7c4eeb5e2f1317) ·
[PR #2](https://github.com/Pavel-Mernov/RiscVCourse/pull/2) ·
[PR #3](https://github.com/Pavel-Mernov/RiscVCourse/pull/3)

## Delta

| Этап | Реализация | Тесты в общем прогоне |
| --- | --- | ---: |
| DELTA-01 | `validate_goal` и `derive_features` проверяют агрегаты, `build_hint` выдаёт когорту для `sales`, `teacher_sales`, `team_sales`. CLI прогоняет 10 синтетических целей. [features.py](../delta/features.py) · [baseline.py](../delta/baseline.py) · [cli.py](../delta/cli.py) | 15 |
| DELTA-02A | `build_progress_report` проверяет синтетический каталог и историю, строит тематические счётчики, векторы и активность. [progress.py](../delta/progress.py) · [спецификация](DELTA_02A_PROGRESS.md) | 12 |
| DELTA-02B | `build_recommendation_report` фильтрует и ранжирует, отделяет предварительные варианты. `build_bravo_payload` — чистая проекция ID для course path. Добавлены подтверждённые завершения, доля успешных посылок и отдельное окно активности. [recommendation.py](../delta/recommendation.py) · [спецификация](DELTA_02B_RECOMMENDATION.md) | 17 |
| DELTA-02C | `build_evaluation_report` сравнивает A и B, принимает записанные решения C и проверяет их общим фильтром, строит сводку и эксперимент чувствительности. [evaluation.py](../delta/evaluation.py) · [метрики](../delta/evaluation_metrics.py) · [CLI](../delta/evaluation_cli.py) | 8 |
| DELTA-03A | Локальные адаптер, синтетический поставщик, транспорт и HTTP-двойник. [Адаптер](../delta/integration.py) · [клиент](../delta/bravo_http.py) · [двойник](../delta/bravo_double.py) · [спецификация](DELTA_03A_INTEGRATION.md) | 28 |
| DELTA-04 | Сценарное сравнение стратегий по готовым котировкам, пороги конверсии и сетка чувствительности. [Модуль](../delta/economics.py) · [формулы](DELTA_04_ECONOMICS.md) · [математический каталог](MATHEMATICAL_FOUNDATIONS.md) | 10 |

Повторный локальный прогон `python -B -m unittest discover -s tests -v`
из `delta_service` на Python 3.15.0 прошёл **90/90**, включая прежние 80.
CLI DELTA-01 обработал все 10 целей. Smoke DELTA-03A обработал семь
синтетических целей и отправил шесть подсказок только в HTTP-двойники.
Bravo, фронтенд и общий стенд в рамках этого прогона не запускались.

## Alpha и Bravo

**Main.** За общей базой добавлены gRPC-подключения NASM, C/C++, C# и
Java/Kotlin. RISC-V, Python и NASM проверяются на тестах. Java/Kotlin,
C/C++, C# и PHP поддерживают проверку на тестах при настройке
соответствующих изолированных исполнителей. JavaScript, TypeScript и
JunoScript поддерживают компиляцию с диагностикой. Изменены
интерфейсы задач и конфигурация Check Service. Отдельный Vue `login_app/`
обслуживает вход и регистрацию, старый маршрут перенаправляет с `returnTo`.
С этим связаны изменения Auth CORS, клиентской навигации и Compose.
Обработка прогресса Alpha остаётся на агрегатах, endpoint Bravo для Delta
остаётся в прежней схеме `recommended_tariff`. Наличие кода в main само
по себе не подтверждает выкладку на стенд.
[README main](https://github.com/Pavel-Mernov/RiscVCourse/blob/333f2fe66161096793591aa46a7c4eeb5e2f1317/README.md) ·
[Маршрут Alpha в main](https://github.com/Pavel-Mernov/RiscVCourse/blob/333f2fe66161096793591aa46a7c4eeb5e2f1317/client_app/src/app/api/agent/progress/route.ts)

**PR #3, Alpha.** Contest используется как курс. Next.js поддерживает
витрину, ввод бюджета и запрос продолжения с проверкой сессии и расчётом
агрегатов на сервере. Contest Service проверяет доступ к платным заданиям
через Bravo и закрывает доступ при недоступности проверки. В кабинете
оператора предусмотрен просмотр истории операций по UUID.
[Маршрут прогресса](https://github.com/worker4556/RiscVCourse/blob/87deefccdbd09275d7ec65485875ee257bfe2ace/client_app/src/app/api/agent/progress/route.ts) ·
[Проверка доступа к заданиям](https://github.com/worker4556/RiscVCourse/blob/87deefccdbd09275d7ec65485875ee257bfe2ace/contest_service/src/routes/contests/tasks.ts) ·
[Передача Alpha](https://github.com/worker4556/RiscVCourse/blob/87deefccdbd09275d7ec65485875ee257bfe2ace/agent_service/docs/alpha-release-handoff.md)

**PR #3, Bravo.** Каталог связывает товар с ID курса и одной предпосылкой.
Сервер рассчитывает допустимые предложения по Pricing Engine, проверяет
бюджет на этапе подбора и повторно при согласии и перед отправкой платежа.
Реализованы обработка оплаты и выдача права на купленный курс, контракт
`ranked_courses`, финансовые показатели и воронка по наблюдаемым событиям
`displayed → accepted → checkout_opened → paid`. Просмотренный код
подтверждает реализацию этих путей, а описание PR сообщает о **60 тестах
Django на PostgreSQL и 18 тестах фронтенда** и покупке с имитацией провайдера.
Это результаты авторов PR. Внешняя Delta ещё не подключена, живая
сквозная покупка на общем стенде не подтверждена.
[Описание PR #3](https://github.com/Pavel-Mernov/RiscVCourse/pull/3) ·
[Pricing Engine](https://github.com/worker4556/RiscVCourse/blob/87deefccdbd09275d7ec65485875ee257bfe2ace/agent_service/apps/commerce/pricing.py) ·
[Оплата](https://github.com/worker4556/RiscVCourse/blob/87deefccdbd09275d7ec65485875ee257bfe2ace/agent_service/apps/payments/services.py) ·
[Воронка и показатели](https://github.com/worker4556/RiscVCourse/blob/87deefccdbd09275d7ec65485875ee257bfe2ace/agent_service/apps/analytics/services.py)

В инструкции передачи Alpha на SHA PR #3 ещё предлагается запросить
исходный патч DELTA-01. Этот шаг устарел после публикации `3a84da0`:
для сверки использовать опубликованную историю Delta и повторённые тесты.
[Инструкция передачи Alpha](https://github.com/worker4556/RiscVCourse/blob/87deefccdbd09275d7ec65485875ee257bfe2ace/agent_service/docs/alpha-release-handoff.md)

## Зафиксированная оценка DELTA-02C

38 сценариев, отдельный синтетический каталог, фиксированная разметка.
A выбирает первый допустимый курс в фиксированном порядке и представляет
базу сравнения, а коммерческая логика Bravo шире. Разметку подготовил один
автор, знакомый с моделью. Она отделена от алгоритма, её независимость
не доказана. Оценка измеряет согласованность с разметкой.

| Метрика | A | B, α = 0,75 |
| --- | ---: | ---: |
| Top-1 Accuracy | 23/38 | 32/38 |
| Hit Rate@3 | 18/23 | 23/23 |
| MRR | 0,783 | 1 |
| Ошибочные рекомендации | 13/31 | 0/23 |
| Нерешённые результаты | 2/38 | 6/38 |
| Финансовые нарушения, нарушения доступа и предпосылок | 0 | 0 |

Delta лучше в 9 сценариях, хуже в 0. DeepSeek + Delta имеет статус
`not_run`, стоимость не измерена. Top-1 одинаков при α ∈ {0, 0,25, 0,5,
0,75, 1}. Строгий Top-1 учитывает `unable_to_assess` отдельно от правильного
отказа. Если понадобится метрика корректности воздержания, добавить её в
новой версии протокола и подготовить независимо размеченный набор.
Опубликованные эксперимент, разметка и результаты сохранены.
Реальная конверсия и качество обучения не измерены.
[Протокол и ограничения](DELTA_02C_EVALUATION.md) ·
[JSON](../evaluation_results/report.json) · [CSV](../evaluation_results/metrics.csv)

## Зависимости и ближайшие этапы

| Этап | Минимальный результат и зависимость |
| --- | --- |
| DELTA-03A | Локально завершён. Разбор обеих форм, повторное чтение перед PUT, TTL, три исхода и ошибки проверены на HTTP-двойнике. Нерешённый исход остаётся локальным без PUT. |
| DELTA-03B | Команда согласует общий ref, соответствие ID, источники тематических признаков, доступов и завершений, политику fallback и объём данных. Затем выполнить общий прогон с отключёнными платежами. |
| DELTA-04 | Локально завершён. Три гипотетических сценария и 45 комбинаций с предоставленными котировками. Использование наблюдаемых данных требует согласованных источников. [Результаты](DELTA_04_ECONOMICS.md) |
| DELTA-05 | Реальный контролируемый прогон DeepSeek, импорт наблюдений и сравнение на общем наборе. Дополнительная аналитика опирается на события Bravo. |
| DELTA-06 | Общий E2E и отказы. Тестовый платёж, открытие только купленного курса, трассировка и повторные запросы после разрешения владельца стенда. |
| DELTA-07 | Графики, количественные результаты и защита с раздельными свидетельствами синтетического прогона и стенда. |

До общей интеграции остаются открытыми разметка задач и тем курса, полнота
истории, соответствие ID и доступов, поведение Bravo при нерешённом исходе,
проверка стыковки PR #3 с текущим main и готовность стенда. Для защиты
зафиксировать границу подготовительных и конкурсных SHA без изменения
истории. Правила различают Pre-check и финал 5–6 декабря по Москве и
учитывают время конкурсных коммитов как критерий оценки. Порядок показа
предварительно созданной основы подтвердить у организаторов.
[Контракт и несовместимости](INTEGRATION_CONTRACT.md) ·
[Решения](DECISIONS.md) ·
[Правила ЮMoney, пункты 3.1.2 и 5.5.2](https://yoomoney.ru/document/xakaton-agentizaciya-platejeie-s-mcp-yookassa)

## Обновление DELTA-03B

В интеграционной ветке добавлен воркер подбора продолжений по теме, выбранной
в Alpha. Он использует разметку реальных ID из локальной SQLite и коммерчески допустимые
котировки Bravo, без синтетических снимков. [Поток, запуск и приёмка](DELTA_03B_CONTINUATION.md)
