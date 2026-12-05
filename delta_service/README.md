# RiscVCourse Delta

Опубликованы локальные DELTA-01–03A. DELTA-04 добавляет сценарную экономику
на зафиксированных котировках. Перед работой
с интеграцией сверяйте [текущее состояние](docs/CURRENT_STATE.md),
[решения](docs/DECISIONS.md) и [контракты main и PR #3](docs/INTEGRATION_CONTRACT.md).
DELTA-03B ожидает согласования данных, ID, fallback и общего стенда.
[Математический каталог DELTA-01–04](docs/MATHEMATICAL_FOUNDATIONS.md)

## DELTA-01. Базовые признаки и когорта

Локальный прототип превращает снимок очереди целей Bravo в проверенный отчёт
с учебными признаками и стартовой подсказкой для каждой цели. В комплекте
10 искусственных целей. Запуску нужен Python 3.11+ со стандартной библиотекой.
Пакеты, БД, сеть, Docker, токены и запущенный Bravo не требуются.

## Запуск

Из корня репозитория:

```bash
cd delta_service
python3 -m delta.cli --input fixtures/goals.synthetic.json
python3 -m unittest discover -s tests -v
```

Первая команда читает UTF-8 JSON и пишет отчёт в stdout. Чтобы сохранить его
локально, добавьте `> /tmp/delta-report.json`. Ошибка чтения или проверки
пишется в stderr и завершает команду с кодом 1 до вывода отчёта. Нумерация
`items[...]` в сообщении об ошибке начинается с нуля.

## Как читать код и отчёт

1. **`delta/cli.py`**. `main()` читает JSON с помощью `argparse`, `pathlib` и
   `json`. `build_report()` проверяет контейнер `{"items": [...]}` и собирает
   строки отчёта в исходном порядке. На верхнем уровне стоят `synthetic: true`
   и `dry_run: true`. `accepting_insight` и `planning_due_at` сохраняются
   для контекста. Даже цель со снятым флагом можно разобрать локально.
2. **`delta/features.py`**. `validate_goal()` проверяет форму снимка и копирует
   в новый словарь агрегаты, относящиеся к его режиму. Студенческие счётчики
   должны быть целыми числами в допустимых диапазонах. Значения `true` и
   `false` отклоняются явно, поскольку в Python `bool` — подтип `int`.
   Дополнительно требуется `completed ≤ assigned` и `attempts ≥ completed`.
   `derive_features()` работает на уже проверенном снимке.
3. **`delta/baseline.py`**. `build_hint()` применяет фиксированные правила
   из примера Bravo. Для `sales` ноль попыток даёт `new`, любое положительное
   число даёт `active`. `teacher_sales` даёт `educator`, `team_sales` —
   `institution`. Режим приходит от Bravo. Без истории повторного участия
   `returning` не назначается. В `hint` единственное поле — `cohort`.
   Bravo задаёт TTL по умолчанию в 24 часа.
4. **`delta/__init__.py`** обозначает пакет для запуска `python3 -m delta.cli`.
   **`fixtures/goals.synthetic.json`** имитирует GET очереди Bravo. Все ID,
   сроки и счётчики искусственные. **`docs/DATA_INVENTORY.md`** связывает поля
   с исходниками и описывает условия для будущих измерений. **`tests/`**
   содержит проверки признаков, подсказок и запуска CLI отдельным процессом.

| Признак | Расчёт | Пример для `20 / 12 / 35` |
| --- | --- | --- |
| `completion_rate` | `completed / assigned` | 0.6 |
| `attempts_per_assigned_task` | `attempts / assigned` | 1.75 |
| `unsolved_count` | `assigned - completed` | 8 |

`attempts_per_assigned_task` может превышать единицу, поскольку одну задачу
можно отправлять несколько раз. Для преподавателя и команды локальные признаки
содержат только `requested_seats` (от 1 до 500), если поле пришло от Bravo.
Снимок без него даёт пустой объект признаков.

`hint` подходит по форме для PUT Bravo. Вывод CLI остаётся локальным.
Тарифы и вероятности не рассчитываются. Синтетические сценарии проверяют
поведение кода и не измеряют конверсию, отток или полезность рекомендаций.

[Legacy-контракт и отличия PR #3](docs/INTEGRATION_CONTRACT.md)

## DELTA-02A. Учебный прогресс по темам

Локальный отчёт строит учебные снимки двух синтетических студентов, считает
выполнение контрольных заданий по темам, признаки активности и векторы
наблюдаемого прогресса. В каталоге один бесплатный вводный курс и два платных
продолжения по памяти, стеку и функциям. Достаточно стандартной библиотеки
Python 3.11+.

Из корня репозитория выполните:

```powershell
cd delta_service
python -B -m delta.progress_cli --input fixtures/progress.synthetic.json
python -B -m unittest discover -s tests -v
```

`delta/progress.py` проверяет внутреннюю схему и рассчитывает признаки,
`delta/progress_cli.py` читает JSON и выводит отчёт, а
`tests/test_progress.py` проверяет вычисления, валидацию и запуск.
Описание полей, формул и полный пример входных данных приведены в
[документе DELTA-02A](docs/DELTA_02A_PROGRESS.md).

## DELTA-02B. Рекомендации курсов

Ранжирование работает локально на синтетических данных. Для каждого студента
отчёт содержит окончательные и предварительные рекомендации, вклады тем
и причины исключения.

Из корня репозитория выполните:

```powershell
cd delta_service
python -B -m delta.recommendation_cli --input fixtures/recommendation.synthetic.json
python -B -m unittest discover -s tests -v
```

Параметр `--need-weight` задаёт вес учебной потребности от 0 до 1,
по умолчанию 0.75. Формулы, фильтры, демонстрационный расчёт и схема
будущего payload описаны в [документе DELTA-02B](docs/DELTA_02B_RECOMMENDATION.md).

## DELTA-02C. Оценка рекомендаций

Оценщик сравнивает фиксированный baseline и DELTA-02B на 38 вручную
размеченных синтетических сценариях. Он формирует JSON по сценариям и
CSV с агрегатами, включая эксперимент с пятью весами скоринга.
Импорт DeepSeek принимает результаты отдельного фактического прогона.

Из каталога `delta_service` выполните:

```powershell
python -B -m delta.evaluation_cli --input fixtures/evaluation.synthetic.json --json evaluation_results/report.json --csv evaluation_results/metrics.csv
python -B -m unittest discover -s tests -v
```

[Протокол, формулы и результаты DELTA-02C](docs/DELTA_02C_EVALUATION.md)

## DELTA-03A. Локальная интеграция

Из каталога `delta_service` выполните:

```powershell
python -B -m delta.integration_cli --smoke
python -B -m unittest discover -s tests -v
```

Smoke поднимает временные HTTP-двойники legacy и PR #3 на loopback и
показывает служебные подсказки, рейтинг, отказ и нерешённый исход без PUT.
[Конфигурация, команды и примеры payload](docs/DELTA_03A_INTEGRATION.md)

## DELTA-04. Сценарная экономика курсов

Расчёт сравнивает стратегии при одинаковом объёме возможностей,
используя цены и маржу предоставленных котировок. Из `delta_service`:

```powershell
python -B -m delta.economics_cli --input fixtures/economics.synthetic.json --json economics_results/report.json --csv economics_results/scenarios.csv
```

[Формулы и сценарный прогон](docs/DELTA_04_ECONOMICS.md)
