"""Read and optionally annotate one page of Bravo goals using only the Python standard library."""
import argparse
import json
import os
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


class RejectRedirects(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def request_json(url, token, payload=None):
    headers = {"Authorization": f"Delta {token}", "Accept": "application/json"}
    if payload is not None:
        headers["Content-Type"] = "application/json"
    request = Request(
        url, headers=headers, method="GET" if payload is None else "PUT",
        data=json.dumps(payload).encode() if payload is not None else None,
    )
    with build_opener(RejectRedirects()).open(request, timeout=5) as response:
        return json.load(response)


def example_hint(goal):
    if goal["mode"] == "team_sales":
        return {"cohort": "institution"}
    if goal["mode"] == "teacher_sales":
        return {"cohort": "educator"}
    return {"cohort": "active" if goal["features"].get("attempts", 0) else "new"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--submit", action="store_true", help="Publish the example hints")
    args = parser.parse_args()
    token = os.getenv("DELTA_SERVICE_TOKEN", "")
    base = os.getenv("BRAVO_BASE_URL", "http://127.0.0.1:8010").rstrip("/")
    parsed = urlsplit(base)
    if len(token) < 32:
        parser.error("Set the shared DELTA_SERVICE_TOKEN")
    local = parsed.hostname in {"localhost", "127.0.0.1", "::1"}
    team = (
        os.getenv("BRAVO_ALLOW_INTERNAL_HTTP") == "true"
        and parsed.hostname == "bravo-api" and parsed.port == 8000
    )
    if parsed.username or parsed.password or (parsed.scheme != "https" and not (parsed.scheme == "http" and (local or team))):
        parser.error("Use HTTPS, loopback, or the explicitly enabled Bravo Docker endpoint")
    queue = base + "/api/internal/analytics/goals/"
    try:
        goals = request_json(f"{queue}?limit=25", token)["items"]
        for goal in goals:
            payload = example_hint(goal)
            if args.submit:
                try:
                    request_json(f"{queue}{goal['goal_id']}/", token, payload)
                except HTTPError as exc:
                    if exc.code != 409:
                        raise
                    print(json.dumps({"goal_id": goal["goal_id"], "status": "already_planning"}))
                    continue
            print(json.dumps({"goal_id": goal["goal_id"], "hint": payload, "submitted": args.submit}))
    except HTTPError as exc:
        parser.exit(1, f"Bravo API returned HTTP {exc.code}\n")


if __name__ == "__main__":
    main()
