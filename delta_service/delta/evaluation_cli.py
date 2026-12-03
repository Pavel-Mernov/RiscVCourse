"""Run the DELTA-02C local recommendation evaluation and export JSON and CSV."""

import argparse
import csv
import json
from pathlib import Path

from .evaluation import build_evaluation_report
from .progress_cli import read_document


def write_metrics_csv(report, path):
    columns = ("experiment", "approach", "alpha", "metric", "value", "n", "numerator", "unit", "reason", "hit_k")
    with path.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=columns)
        writer.writeheader()
        experiments = [
            ("comparison", key, run.get("parameters", {}).get("alpha") if key == "B" else None, run)
            for key, run in report["approaches"].items()
        ]
        experiments.extend(
            ("sensitivity", "B", alpha, run) for alpha, run in report["sensitivity"]["runs"].items()
        )
        for experiment, approach, alpha, run in experiments:
            for name, metric in run["metrics"].items():
                writer.writerow({
                    "experiment": experiment, "approach": approach, "alpha": alpha,
                    "metric": name, "hit_k": report["hit_k"], **metric,
                })


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True, help="Labelled synthetic evaluation dataset")
    parser.add_argument("--deepseek", type=Path, help="Optional results from a separately recorded DeepSeek run")
    parser.add_argument("--hit-k", type=int, default=3, help="Cutoff for Hit Rate@K")
    parser.add_argument("--json", type=Path, required=True, help="Path for the detailed JSON report")
    parser.add_argument("--csv", type=Path, required=True, help="Path for the aggregate CSV")
    args = parser.parse_args()
    try:
        inputs = {args.input.resolve()}
        if args.deepseek:
            inputs.add(args.deepseek.resolve())
        outputs = {args.json.resolve(), args.csv.resolve()}
        if len(outputs) != 2 or inputs.intersection(outputs):
            raise ValueError("JSON and CSV outputs must be distinct and must not overwrite inputs")
        dataset = read_document(args.input)
        deepseek = read_document(args.deepseek) if args.deepseek is not None else None
        if args.deepseek is not None and deepseek is None:
            raise ValueError("DeepSeek import: expected an object")
        report = build_evaluation_report(dataset, hit_k=args.hit_k, deepseek=deepseek)
        args.json.write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")
        write_metrics_csv(report, args.csv)
    except (OSError, ValueError) as exc:
        parser.exit(1, f"delta evaluation: {exc}\n")


if __name__ == "__main__":
    main()
