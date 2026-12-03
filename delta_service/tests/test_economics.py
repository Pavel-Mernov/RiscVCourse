import csv
import json
import subprocess
import sys
import unittest
from copy import deepcopy
from decimal import Decimal
from pathlib import Path
from tempfile import TemporaryDirectory

from delta.economics import build_economics_report
from delta.progress_cli import read_document


ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "fixtures" / "economics.synthetic.json"
UNKNOWN = {"value": None, "kind": "unknown", "source": "not measured"}


class EconomicsTests(unittest.TestCase):
    def setUp(self):
        self.data = read_document(FIXTURE)
        self.alt = self.data["alternatives"][1]

    def report(self):
        return build_economics_report(self.data)

    def test_planned_scenarios_and_supplied_quotes_in_grid(self):
        report = self.report()
        base = report["baseline"]
        self.assertEqual(Decimal(base["expected_purchases"]), 80)
        self.assertEqual(Decimal(base["expected_revenue"]), 120000)
        self.assertEqual(Decimal(base["expected_contribution"]), 68400)
        self.assertEqual(Decimal(base["financial_result"]), 63400)
        self.assertEqual([Decimal(row["delta_profit"]) for row in report["alternatives"]], [-21520, 5400, 21560])
        self.assertEqual(len(report["sensitivity"]), 45)
        lookup = {quote["id"]: quote["margin_amount"] for quote in self.data["quotes"]}
        self.assertTrue(all(row["margin_amount"] == lookup[row["quote_id"]] for row in report["sensitivity"]))
        self.assertEqual(report["inputs"], self.data)

    def test_threshold_uses_exact_ratio_and_inequality(self):
        row = self.report()["alternatives"][1]["break_even"]
        self.assertEqual(row["status"], "reachable")
        self.assertEqual(row["direction"], "minimum_conversion")
        ratio = row["equality_conversion"]
        self.assertEqual((ratio["numerator"], ratio["denominator"]), ("176", "1895"))
        self.assertEqual(row["non_worse"]["lower"], ratio)
        self.assertTrue(row["non_worse"]["lower_inclusive"])
        self.assertFalse(row["strictly_profitable"]["lower_inclusive"])
        change = row["absolute_conversion_change"]
        self.assertEqual((change["numerator"], change["denominator"]), ("122", "9475"))
        relative = row["relative_conversion_change"]
        self.assertEqual((relative["numerator"], relative["denominator"]), ("61", "379"))

    def test_zero_volume_leaves_only_fixed_difference(self):
        self.data["opportunities"]["value"] = 0
        self.alt["conversion"] = UNKNOWN
        self.alt["per_opportunity_costs"][0]["amount"] = UNKNOWN
        row = self.report()["alternatives"][1]
        self.assertEqual(Decimal(row["expected_purchases"]), 0)
        self.assertEqual(Decimal(row["delta_profit"]), -1000)
        self.assertEqual(row["break_even"]["status"], "zero_volume")
        self.assertEqual(row["break_even"]["non_worse"]["kind"], "none")

    def test_unknown_cost_or_margin_propagates_without_filling_zero(self):
        self.alt["fixed_costs"][0]["amount"] = UNKNOWN
        row = self.report()["alternatives"][1]
        self.assertIsNone(row["delta_profit"])
        self.assertEqual(row["unknown_result_inputs"], ["fixed_cost"])
        self.assertEqual(row["break_even"]["status"], "unknown_inputs")
        self.alt["fixed_costs"] = []
        self.data["quotes"][1]["unit_cost"] = None
        self.data["quotes"][1]["margin_amount"] = None
        row = self.report()["alternatives"][1]
        self.assertIsNone(row["expected_contribution"])
        self.assertEqual(Decimal(row["expected_revenue"]), 140000)
        self.alt["conversion"]["value"] = "0"
        row = self.report()["alternatives"][1]
        self.assertEqual(Decimal(row["expected_contribution"]), 0)
        self.assertEqual(row["break_even"]["status"], "unknown_inputs")

    def test_zero_margin_has_constant_effect(self):
        self.data["quotes"][1].update(unit_cost="1358", margin_amount="0")
        self.data["baseline"]["conversion"]["value"] = "0"
        self.data["baseline"]["fixed_costs"][0]["amount"]["value"] = "5000"
        row = self.report()["alternatives"][1]["break_even"]
        self.assertEqual(row["status"], "zero_alternative_margin")
        self.assertEqual(Decimal(row["constant_effect"]), 0)
        self.assertEqual(row["strictly_profitable"]["kind"], "none")
        self.assertEqual(row["non_worse"]["kind"], "all")

    def test_negative_margin_gives_upper_bound_with_zero_base_conversion(self):
        self.data["quotes"][1].update(unit_cost="1458", margin_amount="-100")
        self.data["baseline"]["conversion"]["value"] = "0"
        self.data["baseline"]["fixed_costs"][0]["amount"]["value"] = "15000"
        threshold = self.report()["alternatives"][1]["break_even"]
        self.assertEqual(threshold["direction"], "maximum_conversion")
        self.assertEqual(threshold["equality_conversion"]["decimal"], "0.1")
        self.assertEqual(threshold["strictly_profitable"]["upper"]["decimal"], "0.1")
        self.assertFalse(threshold["strictly_profitable"]["upper_inclusive"])
        self.assertIsNone(threshold["relative_conversion_change"])
        self.assertEqual(threshold["relative_change_reason"], "zero_base_conversion")

    def test_unreachable_and_boundary_thresholds(self):
        self.alt["fixed_costs"][0]["amount"]["value"] = "999999"
        threshold = self.report()["alternatives"][1]["break_even"]
        self.assertEqual(threshold["status"], "outside_domain")
        self.assertEqual(threshold["non_worse"]["kind"], "none")
        self.alt["fixed_costs"][0]["amount"]["value"] = "691600"
        threshold = self.report()["alternatives"][1]["break_even"]
        self.assertEqual(threshold["equality_conversion"]["decimal"], "1")
        self.assertEqual(threshold["strictly_profitable"]["kind"], "none")
        self.assertEqual(threshold["non_worse"]["lower"]["decimal"], "1")
        self.data["baseline"]["conversion"]["value"] = "0"
        self.data["baseline"]["fixed_costs"][0]["amount"]["value"] = "990000"
        threshold = self.report()["alternatives"][1]["break_even"]
        self.assertEqual(threshold["status"], "outside_domain")
        self.assertEqual(threshold["strictly_profitable"]["kind"], "all")

    def test_no_intermediate_rounding_for_large_precise_values(self):
        self.data["opportunities"]["value"] = 10**30
        self.alt["conversion"]["value"] = "0.000000000000000000000000000001"
        self.data["quotes"][1].update(
            amount="123456789012345678901234567890.00000000001234567890",
            commission="0.00000000000000000001", unit_cost="0.00000000000000000001",
            margin_amount="123456789012345678901234567890.00000000001234567888",
        )
        self.alt["per_opportunity_costs"] = []
        self.alt["fixed_costs"] = []
        row = self.report()["alternatives"][1]
        self.assertEqual(Decimal(row["expected_revenue"]), Decimal(self.data["quotes"][1]["amount"]))
        self.assertEqual(Decimal(row["financial_result"]), Decimal(self.data["quotes"][1]["margin_amount"]))

    def test_validates_money_counts_rates_dates_and_cost_overlap(self):
        for path, invalid, reason in (
            (("opportunities", "value"), True, "non-negative integer"),
            (("period", "end"), "2026-10-01", "start before end"),
            (("quotes", 0, "currency"), "USD", "currency mismatch"),
            (("quotes", 0, "margin_amount"), "999", "inconsistent"),
            (("quotes", 0, "commission"), 45.0, "decimal string"),
            (("alternatives", 1, "conversion", "value"), "1.01", "conversion"),
            (("sensitivity", "quote_ids"), ["not-supplied"], "unknown IDs"),
            (("baseline", "fixed_costs", 0, "id"), "strategy_ops", "both cost groups"),
            (("baseline", "fixed_costs", 0, "id"), "acquiring", "already included"),
            (("baseline", "fixed_costs", 0, "currency"), "USD", "currency mismatch"),
            (("baseline", "conversion", "source"), "", "source"),
        ):
            with self.subTest(path=path):
                data = deepcopy(self.data)
                target = data
                for key in path[:-1]:
                    target = target[key]
                target[path[-1]] = invalid
                with self.assertRaisesRegex(ValueError, reason):
                    build_economics_report(data)

    def test_cli_writes_both_exports(self):
        with TemporaryDirectory(dir=ROOT) as folder:
            output, grid = Path(folder) / "report.json", Path(folder) / "metrics.csv"
            command = [sys.executable, "-B", "-m", "delta.economics_cli", "--input", str(FIXTURE),
                       "--json", str(output), "--csv", str(grid)]
            run = subprocess.run(command, cwd=ROOT, capture_output=True, encoding="utf-8")
            self.assertEqual(run.returncode, 0, run.stderr)
            self.assertEqual(json.loads(output.read_text(encoding="utf-8")), self.report())
            with grid.open(encoding="utf-8", newline="") as stream:
                rows = list(csv.DictReader(stream))
            self.assertEqual(len(rows), 49)
            self.assertEqual(Decimal(rows[2]["delta_profit"]), 5400)
