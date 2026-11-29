import json
from math import ceil

from django.core.management.base import BaseCommand, CommandError

from apps.analytics import cohorts, recovery
from apps.analytics.views import CohortParams, RecoveryParams

STAGES = {
    "signals": "Сигнал",
    "offers": "Предложение",
    "consents": "Согласие",
    "dispatch_reserved": "Маркер отправки",
    "verified_payments": "Оплата",
    "licenses": "Лицензия",
}

LATENCY = {
    "signal_to_offer": "Сигнал → предложение",
    "offer_to_consent": "Предложение → согласие",
    "consent_to_verified_payment": "Согласие → оплата",
    "verified_payment_to_license": "Оплата → лицензия",
    "signal_to_license": "Сигнал → лицензия",
}


def bar_chart(title, labels, unit, maximum, *series):
    def values(data):
        return json.dumps(data, ensure_ascii=False)

    return [
        "```mermaid",
        "xychart-beta",
        f'    title "{title}"',
        f"    x-axis {values(labels)}",
        f'    y-axis "{unit}" 0 --> {maximum}',
        *(f"    bar {values(data)}" for data in series),
        "```",
    ]


def fraction(value):
    return f"{value:.1%}" if value is not None else "—"


def period_description(period):
    return (f"Когорта с {period['start'].isoformat()} до {period['end_exclusive'].isoformat()} "
            f"(конец исключён). Окно наблюдения — {period['followup_hours']} ч. "
            f"Срез на {period['as_of'].isoformat()}.")


def render_sales(data):
    stages = data["funnel"]
    counts = [stage["count"] for stage in stages]
    labels = [STAGES[stage["stage"]] for stage in stages]
    sources = {None: "все", "chiplab": "локальный сигнал", "riscvcourse": "интеграция RiscVCourse"}
    lines = [
        "# Отчёт агента RiscVCourse",
        "",
        period_description(data["period"]),
        f"Источник сигнала — {sources[data['source']]}. "
        f"Сигналов без полного окна — {data['awaiting_full_followup']}.",
        "Оплаты и лицензии относятся к тестовому контуру.",
        "",
        "## Воронка",
        "",
    ]
    if counts[0]:
        lines += bar_chart("Воронка учебных сигналов", labels, "Наблюдения", max(counts), counts)
    lines += [
        "",
        "| Этап | Количество | Доля от предыдущего | Доля от сигналов |",
        "| --- | ---: | ---: | ---: |",
        *(f"| {label} | {stage['count']} | {fraction(stage['from_previous'])} | {fraction(stage['from_signal'])} |"
          for label, stage in zip(labels, stages)),
        "",
        "## Задержки",
        "",
    ]
    measured = [(LATENCY[key], row) for key, row in data["latency"].items() if row["sample_count"]]
    if measured:
        medians = [row["p50_seconds"] for _, row in measured]
        tails = [row["p95_seconds"] for _, row in measured]
        lines += [
            "Порядок столбцов на этапе — p50, затем p95. Значения и размеры выборок приведены ниже.",
            "",
            *bar_chart("Время между этапами", [label for label, _ in measured], "Секунды",
                       max(1, ceil(max(tails))), medians, tails),
            "",
            "| Переход | Наблюдения | p50, с | p95, с |",
            "| --- | ---: | ---: | ---: |",
            *(f"| {label} | {row['sample_count']} | {row['p50_seconds']} | {row['p95_seconds']} |"
              for label, row in measured),
        ]
    else:
        lines.append("Завершённых переходов в этом окне пока нет.")
    cost, operations = data["cost"], data["operations"]
    return lines + [
        "",
        "## Стоимость и ручные проверки",
        "",
        f"- DeepSeek по записям использования, USD — {cost['estimated_deepseek_usd'] or '—'}.",
        f"- DeepSeek на подтверждённую оплату, USD — {cost['estimated_usd_per_verified_payment'] or '—'}.",
        f"- Ответы с данными о токенах — {cost['requests_with_usage']} из {cost['requests_reserved']} резервирований.",
        f"- Ручных проверок — {operations['orders_escalated']} из {operations['consented_orders']} согласий.",
    ]


def render_recovery(data):
    labels = ["Контроль", "Политика напоминаний"]
    groups = [data["groups"][key] for key in ("holdout", "reminder_policy")]
    difference = data["observed_difference_pp"]
    lines = [
        "",
        "## Эксперимент с напоминаниями",
        "",
        period_description(data["period"]),
        f"Эксперимент — `{data['experiment']}`. Выборка включает первый подходящий заказ каждого покупателя.",
        "",
    ]
    if all(group["buyers"] for group in groups):
        conversion = [round(group["conversion"] * 100, 2) for group in groups]
        lines += bar_chart("Конверсия по назначенным группам", labels, "Проценты", 100, conversion)
    lines += [
        "",
        "| Группа | Покупателей | Оплат | Создано напоминаний | Конверсия |",
        "| --- | ---: | ---: | ---: | ---: |",
        *(f"| {label} | {group['buyers']} | {group['verified_payments']} | {group['reminders_created']} |"
          f" {fraction(group['conversion'])} |" for label, group in zip(labels, groups)),
        "",
        f"Наблюдаемая разница, п. п. — {difference if difference is not None else '—'}. "
        f"Покупателей без полного окна — {data['awaiting_full_followup']}.",
    ]
    return lines


def validated(serializer_class, options, keys):
    values = {name: options[name] for name in keys if options[name] is not None}
    serializer = serializer_class(data=values)
    if not serializer.is_valid():
        raise CommandError(str(serializer.errors))
    return serializer.validated_data


class Command(BaseCommand):
    help = "Export a read-only Markdown report with Mermaid charts from local analytics data."

    def add_arguments(self, parser):
        parser.add_argument("--start", required=True)
        parser.add_argument("--end", required=True)
        parser.add_argument("--followup-hours", type=int, default=48)
        parser.add_argument("--source", choices=["chiplab", "riscvcourse"])
        parser.add_argument("--experiment")

    def handle(self, *args, **options):
        period = ("start", "end", "followup_hours")
        sales_params = validated(CohortParams, options, (*period, "source"))
        recovery_params = validated(RecoveryParams, options, (*period, "experiment")) if options["experiment"] else None
        try:
            lines = render_sales(cohorts.report(**sales_params))
            if recovery_params is not None:
                lines += render_recovery(recovery.report(**recovery_params))
        except cohorts.CohortTooLarge as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write("\n".join(lines))
