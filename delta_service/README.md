# RiscVCourse Delta — DELTA-01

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

[Контракт команд](../agent_service/docs/team-integration.md#delta--bravo) ·
[OpenAPI](../agent_service/docs/openapi.json) ·
[Сериализатор Bravo](../agent_service/apps/agents/insights.py)
