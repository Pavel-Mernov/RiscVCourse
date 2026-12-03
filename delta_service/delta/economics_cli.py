"""Export an offline DELTA-04 economics report to JSON and CSV."""

import argparse
import csv
import json
from pathlib import Path

from .economics import build_economics_report
from .progress_cli import read_document


def write_csv(report, path):
    fields = (
        "set", "scenario_id", "cost_profile_id", "conversion_point_id", "currency", "period_start",
        "period_end", "quote_id", "conversion", "amount", "commission", "unit_cost", "margin_amount",
        "per_opportunity_cost", "opportunity_cost_total", "fixed_cost", "expected_purchases", "expected_revenue",
        "expected_contribution", "financial_result", "delta_profit", "effect", "break_even_status",
        "breakeven_conversion", "breakeven_direction",
    )
    period = report["inputs"]["period"]
    with path.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        groups = (
            ("baseline", [report["baseline"]]), ("alternatives", report["alternatives"]),
            ("sensitivity", report["sensitivity"]),
        )
        for group, rows in groups:
            for row in rows:
                threshold = row.get("break_even", {})
                writer.writerow({
                    **{field: row.get(field) for field in fields},
                    "set": group, "currency": report["currency"],
                    "period_start": period["start"], "period_end": period["end"],
                    "break_even_status": threshold.get("status"),
                    "breakeven_conversion": (threshold.get("equality_conversion") or {}).get("decimal"),
                    "breakeven_direction": threshold.get("direction"),
                })


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--json", type=Path, required=True)
    parser.add_argument("--csv", type=Path, required=True)
    args = parser.parse_args()
    try:
        if len({path.resolve() for path in (args.input, args.json, args.csv)}) != 3:
            raise ValueError("input and output paths must be distinct")
        report = build_economics_report(read_document(args.input))
        args.json.write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")
        write_csv(report, args.csv)
    except (OSError, ValueError) as exc:
        parser.exit(1, f"delta economics: {exc}\n")


if __name__ == "__main__":
    main()
