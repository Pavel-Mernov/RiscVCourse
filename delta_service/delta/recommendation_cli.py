"""Generate DELTA-02B recommendations from a local synthetic dataset."""

import argparse
import json
from pathlib import Path

from .progress_cli import read_document
from .recommendation import build_recommendation_report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True, help="Synthetic dataset JSON file")
    parser.add_argument("--need-weight", default="0.75", help="Weight of learning need, between 0 and 1")
    args = parser.parse_args()
    try:
        report = build_recommendation_report(read_document(args.input), need_weight=args.need_weight)
    except (OSError, ValueError) as exc:
        parser.exit(1, f"delta recommendation: {args.input}: {exc}\n")
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
