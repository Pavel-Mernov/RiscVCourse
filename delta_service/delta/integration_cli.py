"""Run a DELTA-03A loopback pass or the bundled smoke scenario."""

import argparse
import json
import secrets
from pathlib import Path

from .bravo_double import running_double
from .bravo_http import BravoClient, run_pass
from .integration import CONTRACTS, SyntheticContextProvider
from .progress_cli import read_document


FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--smoke", action="store_true", help="Start a temporary loopback double for both contracts")
    parser.add_argument("--fixture", type=Path, default=FIXTURES / "integration.synthetic.json")
    parser.add_argument("--contexts", type=Path, default=FIXTURES / "recommendation.synthetic.json")
    parser.add_argument("--ttl-hours", type=int, default=24)
    args = parser.parse_args()
    try:
        data = read_document(args.fixture)
        if not isinstance(data, dict) or data.get("synthetic") is not True:
            raise ValueError("fixture must be explicitly synthetic")
        known_bindings = data["bindings"]
        bindings = {int(key): student_id for key, student_id in known_bindings.items()}
        if len(known_bindings) != len(bindings):
            raise ValueError("duplicate goal bindings")
        provider = SyntheticContextProvider(read_document(args.contexts), bindings)
        if args.smoke:
            token = secrets.token_hex(24)
            runs = {}
            for contract in CONTRACTS:
                with running_double(token, contract, data["goals"][contract]) as server:
                    client = BravoClient(server.url, token, contract, allow_local_http=True)
                    runs[contract] = run_pass(client, provider, ttl_hours=args.ttl_hours)
            report = {"synthetic": True, "runs": runs}
        else:
            report = run_pass(BravoClient.from_env(), provider, ttl_hours=args.ttl_hours)
            runs = {report["contract"]: report}
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        parser.exit(1, "delta integration: invalid local configuration or fixture\n")
    print(json.dumps(report, indent=2, allow_nan=False))
    if any("queue_error" in run or any(row["delivery"] in ("failed", "unconfirmed") for row in run["items"])
           for run in runs.values()):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
