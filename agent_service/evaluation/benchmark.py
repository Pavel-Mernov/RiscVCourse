import argparse
import json
import subprocess
import sys
from pathlib import Path

from .metrics import economics, junit_results


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--junit", type=Path, default=Path("benchmark-junit.xml"))
    parser.add_argument("--economics", type=Path)
    parser.add_argument("--read-only", action="store_true", help="Summarize an existing JUnit report")
    options = parser.parse_args()
    if options.economics:
        print(json.dumps(economics(json.loads(options.economics.read_text())), default=str, indent=2))
        return 0
    status = 0
    if not options.read_only:
        cases = json.loads(Path(__file__).with_name("scenarios.json").read_text())
        tests = list(dict.fromkeys(case["pytest"] for case in cases))
        status = subprocess.run([sys.executable, "-m", "pytest", *tests, "--junitxml", str(options.junit)]).returncode
    if options.junit.exists():
        print(json.dumps(junit_results(options.junit), indent=2))
    return status


if __name__ == "__main__":
    sys.exit(main())
