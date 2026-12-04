import json
from collections import Counter
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from apps.agents.models import AgentAction
from evaluation.metrics import ratio


class Command(BaseCommand):
    help = "Compare audited model choices with the fixed tariff heuristic on paired, pre-labelled cases."

    def add_arguments(self, parser):
        parser.add_argument("labels", type=Path)
        parser.add_argument("--fixed-product", help="One preselected catalog code for all comparable goals.")

    def handle(self, *args, **options):
        try:
            labels = json.loads(options["labels"].read_text())
            if not isinstance(labels, list) or len(labels) > 1000:
                raise ValueError("Expected an array of up to 1000 cases")
            cases = {}
            for row in labels:
                goal_id, acceptable = row["goal_id"], row["acceptable_tariffs"]
                if (
                    type(goal_id) is not int or goal_id <= 0 or goal_id in cases
                    or not isinstance(acceptable, list) or not acceptable
                    or any(value is not None and not isinstance(value, str) for value in acceptable)
                ):
                    raise ValueError("Each goal requires a unique integer ID and an array of acceptable tariffs")
                cases[goal_id] = set(acceptable)
        except (OSError, KeyError, TypeError, ValueError) as exc:
            raise CommandError("Invalid labels file") from exc

        choices = AgentAction.objects.filter(goal_id__in=cases, action="tool_selected").order_by("goal_id", "-pk")
        latest = {}
        for goal_id, decision in choices.values_list("goal_id", "details").iterator():
            latest.setdefault(goal_id, decision)
        fixed_product = options["fixed_product"]
        counts = Counter()
        skipped, models = Counter(), Counter()
        for goal_id, accepted in cases.items():
            decision = latest.get(goal_id, {})
            if not decision.get("model_called"):
                skipped["no_comparable_model_call"] += 1
                continue
            if not accepted.issubset({None, *decision["eligible_tariffs"]}):
                skipped["label_outside_catalog"] += 1
                continue
            counts["pairs"] += 1
            models[decision.get("model") or "unrecorded"] += 1
            model_ok = decision["tariff"] in accepted
            baseline_ok = decision["baseline_tariff"] in accepted
            counts["model_accepted"] += model_ok
            counts["baseline_accepted"] += baseline_ok
            if fixed_product is not None:
                fixed_choice = fixed_product if fixed_product in decision["eligible_tariffs"] else None
                counts["fixed_accepted"] += fixed_choice in accepted
            counts["only_model_accepted"] += model_ok and not baseline_ok
            counts["only_baseline_accepted"] += baseline_ok and not model_ok
        self.stdout.write(json.dumps({
            "labelled_cases": len(cases), "comparable_pairs": counts["pairs"], "excluded": dict(skipped),
            "model_cases": dict(models),
            "model_agreement": ratio(counts["model_accepted"], counts["pairs"]),
            "baseline_agreement": ratio(counts["baseline_accepted"], counts["pairs"]),
            "only_model_accepted": counts["only_model_accepted"],
            "only_baseline_accepted": counts["only_baseline_accepted"],
            **({"fixed_product": fixed_product, "fixed_agreement": ratio(counts["fixed_accepted"], counts["pairs"])}
               if fixed_product is not None else {}),
        }, indent=2))
