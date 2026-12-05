"""Poll Bravo using real catalog IDs and anonymous continuation goals."""

import argparse
import json
import os
from collections import Counter
from time import sleep

from .bravo_http import BravoClient, run_pass
from .continuation import course_topics, decide_continuation


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--once", action="store_true", help="Run one pass and exit")
    args = parser.parse_args()
    try:
        token = os.getenv("DELTA_SERVICE_TOKEN", "")
        if len(token) < 32:
            raise ValueError("DELTA_SERVICE_TOKEN must have at least 32 characters")
        topics_by_course = course_topics(os.getenv("DELTA_COURSE_TOPICS", ""))
        client = BravoClient(
            os.getenv("DELTA_BRAVO_URL", "http://agent-service:8000"), token, "pr3",
            allow_local_http=os.getenv("DELTA_ALLOW_LOCAL_HTTP") == "1",
            allow_compose_http=os.getenv("DELTA_ALLOW_COMPOSE_HTTP") == "1", continuation_only=True,
        )
    except ValueError as error:
        parser.error(str(error))

    while True:
        report = run_pass(client, topics_by_course, decision_fn=decide_continuation)
        items = report["items"]
        if items or report.get("queue_error") or args.once:
            counts = Counter(row.get("delivery_reason", row["delivery"]) for row in items)
            print(json.dumps({"items": dict(counts), "error": report.get("queue_error")}, ensure_ascii=False), flush=True)
        if report.get("stopped_reason") or report.get("queue_error", {}).get("http_status") in (401, 403):
            return 1
        if args.once:
            return 1 if report.get("queue_error") else 0
        sleep(10 if report.get("queue_error") else 3)


if __name__ == "__main__":
    raise SystemExit(main())
