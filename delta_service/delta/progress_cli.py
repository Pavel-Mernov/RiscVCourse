"""Generate a local report from a DELTA-02A synthetic dataset."""

import argparse
import json
from pathlib import Path

from .progress import build_progress_report


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate JSON key {key!r}")
        result[key] = value
    return result


def read_document(path):
    return json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=_unique_object)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True, help="Synthetic dataset JSON file")
    args = parser.parse_args()
    try:
        data = read_document(args.input)
        report = build_progress_report(data)
    except (OSError, ValueError) as exc:
        parser.exit(1, f"delta progress: {args.input}: {exc}\n")
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
