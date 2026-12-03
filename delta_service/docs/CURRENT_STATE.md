# Состояние RiscVCourse перед DELTA-03

Проверено 3 декабря 2026 года по московскому времени. Внешние refs и файлы
прочитаны по точным SHA через GitHub. Прямой Git-доступ к GitHub из рабочей
среды не установился на порту 443, поэтому объекты main и PR #3 в локальный
Git не загружались. Локальные `main` и `origin/main` указывали на
`94ec508aeb1ee5860d35d27418ed94e651793b5b`. Локальная ветка Delta осталась
на опубликованном `d2f24cc`.

| Репозиторий | Ветка, PR или этап | Точный SHA | Статус |
| --- | --- | --- | --- |
| Pavel-Mernov/RiscVCourse | DELTA-01 | `3a84da0d711a4e85e82c1b486329b1a003bf6cbd` | Опубликован в истории Delta |
| Pavel-Mernov/RiscVCourse | DELTA-02A | `0767395a4d788a922d814b0230e15a95fa20f070` | Опубликован в истории Delta |
| Pavel-Mernov/RiscVCourse | DELTA-02B | `7f41b87c60830a3c341a7d5dc8748de126415697` | Опубликован в истории Delta |
| Pavel-Mernov/RiscVCourse | `feature/delta-baseline`, DELTA-02C | `d2f24ccb8c072b28e2e7701eec2089c6c12e441c` | HEAD ветки на GitHub и локально |
| Pavel-Mernov/RiscVCourse | `main` | `4d5a7260268391b4928191dac3315cec8a7477b2` | HEAD ветки на GitHub |
| Pavel-Mernov/RiscVCourse | `docs/product-vision-rfc`, PR #2 | `6d1221ffdffe4ffe1a8fe9eca47b34718722b0ba` | Открытый черновик RFC |
| worker4556/RiscVCourse | `prep/course-mvp-alpha`, PR #3 в Pavel-Mernov/RiscVCourse | `87deefccdbd09275d7ec65485875ee257bfe2ace` | Открыт, с main не объединён |

У main два изменения после общей базы `94ec508`. У Delta четыре
собственных коммита, у PR #3 пять. При будущей стыковке особенно проверить
общие файлы Next.js и Compose. Ранний отчёт про push 403 и локальный
`5835140` относится к исторической попытке публикации.
[Сравнение main и Delta](https://github.com/Pavel-Mernov/RiscVCourse/compare/main...feature/delta-baseline) ·
[Изменения main от общей базы](https://github.com/Pavel-Mernov/RiscVCourse/compare/94ec508aeb1ee5860d35d27418ed94e651793b5b...4d5a7260268391b4928191dac3315cec8a7477b2) ·
[PR #2](https://github.com/Pavel-Mernov/RiscVCourse/pull/2) ·
[PR #3](https://github.com/Pavel-Mernov/RiscVCourse/pull/3)

## Delta

| Этап | Реализация на опубликованной ветке | Тесты в общем прогоне |
| --- | --- | ---: |
| DELTA-01 | `validate_goal` и `derive_features` проверяют агрегаты, `build_hint` выдаёт когорту для `sales`, `teacher_sales`, `team_sales`. CLI прогоняет 10 синтетических целей. [features.py](../delta/features.py) · [baseline.py](../delta/baseline.py) · [cli.py](../delta/cli.py) | 15 |
| DELTA-02A | `build_progress_report` проверяет синтетический каталог и историю, строит тематические счётчики, векторы и активность. [progress.py](../delta/progress.py) · [спецификация](DELTA_02A_PROGRESS.md) | 12 |
| DELTA-02B | `build_recommendation_report` фильтрует и ранжирует, отделяет предварительные варианты. `build_bravo_payload` — чистая проекция ID для course path. Добавлены подтверждённые завершения, доля успешных посылок и отдельное окно активности. [recommendation.py](../delta/recommendation.py) · [спецификация](DELTA_02B_RECOMMENDATION.md) | 17 |
| DELTA-02C | `build_evaluation_report` сравнивает A и B, принимает записанные решения C и проверяет их общим фильтром, строит сводку и эксперимент чувствительности. [evaluation.py](../delta/evaluation.py) · [метрики](../delta/evaluation_metrics.py) · [CLI](../delta/evaluation_cli.py) | 8 |

Повторный локальный прогон `python -B -m unittest discover -s tests -v`
из `delta_service` на Python 3.15.0 прошёл **52/52**. Проверка охватывает
локальные CLI и синтетические данные. Bravo, фронтенд и общий стенд в рамках
этой проверки не запускались.

## Alpha и Bravo

**Main.** За общей базой добавлены gRPC-подключения NASM, C/C++, C# и
Java/Kotlin. В описанной конфигурации RISC-V, Python и NASM проверяются на
тестах, для C/C++, C# и Java/Kotlin результат ограничен компиляцией и
диагностикой без сохранения посылки или начисления баллов. Изменены
интерфейсы задач и конфигурация Check Service. Отдельный Vue `login_app/`
обслуживает вход и регистрацию, старый маршрут перенаправляет с `returnTo`.
С этим связаны изменения Auth CORS, клиентской навигации и Compose.
Обработка прогресса Alpha остаётся на агрегатах, endpoint Bravo для Delta
остаётся в прежней схеме `recommended_tariff`. Наличие кода в main само
по себе не подтверждает выкладку на стенд.
[README main](https://github.com/Pavel-Mernov/RiscVCourse/blob/4d5a7260268391b4928191dac3315cec8a7477b2/README.md) ·
[Маршрут Alpha в main](https://github.com/Pavel-Mernov/RiscVCourse/blob/4d5a7260268391b4928191dac3315cec8a7477b2/client_app/src/app/api/agent/progress/route.ts)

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
| DELTA-03A | Локальный адаптер двух контрактов и HTTP-двойник. Проверить формы, точные деньги, серверное множество ID, три исхода, TTL, окно планирования и 409. Нерешённый исход записывать локально до согласования внешней семантики. |
| DELTA-03B | Команда согласует общий ref, соответствие ID, источники тематических признаков, доступов и завершений, политику fallback и объём данных. Затем выполнить общий прогон с отключёнными платежами. |
| DELTA-04 | Сценарная экономика поверх Pricing Engine Bravo с согласованными затратами и периодом. |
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
