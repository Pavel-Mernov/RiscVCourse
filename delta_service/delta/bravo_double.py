"""Loopback HTTP contract double for Bravo. No commerce or model calls."""

import hmac
import json
import re
from contextlib import contextmanager
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import RLock, Thread
from urllib.parse import parse_qs, urlsplit

from .bravo_http import GOALS_PATH, RESPONSE_LIMIT
from .integration import CONTRACTS, course_slug, integer, parse_goal
from .progress_cli import _unique_object


COHORTS = ("new", "active", "returning", "educator", "institution")
LEGACY_FIELDS = {
    "cohort", "ttl_hours", "conversion_band", "purchase_probability", "churn_probability", "recommended_tariff",
}


class BravoDouble(ThreadingHTTPServer):
    def __init__(self, token, contract, goals, *, active_courses=(), tariffs=None, handler_class=None):
        if contract not in CONTRACTS or not isinstance(token, str) or re.fullmatch(r"[!-~]+", token) is None:
            raise ValueError("invalid double configuration")
        self.authorization = f"Delta {token}".encode("ascii")
        self.contract = contract
        self.goals = {row["goal_id"]: deepcopy(row) for row in goals}
        self.active_courses = set(active_courses)
        self.tariffs = dict(tariffs or {})
        self.saved = {}
        self.requests = []
        self.lock = RLock()
        super().__init__(("127.0.0.1", 0), handler_class or BravoHandler)

    @property
    def url(self):
        return f"http://127.0.0.1:{self.server_port}"

    def accepts(self, row, now):
        raw_due = row["planning_due_at"]
        due = datetime.fromisoformat(raw_due) if raw_due is not None else None
        return row["accepting_insight"] and (due is None or now < due)

    def validate_insight(self, payload, goal):
        fields = LEGACY_FIELDS if self.contract == "legacy" else LEGACY_FIELDS | {"recommended_course", "ranked_courses"}
        if not isinstance(payload, dict) or set(payload) - fields or payload.get("cohort") not in COHORTS:
            raise ValueError("invalid insight fields")
        ttl = integer(payload.get("ttl_hours", 24), 1, 168, "ttl_hours")
        if "conversion_band" in payload and payload["conversion_band"] not in ("low", "medium", "high", "unknown"):
            raise ValueError("invalid conversion band")
        for field in ("purchase_probability", "churn_probability"):
            if field in payload and (type(payload[field]) not in (int, float) or not 0 <= payload[field] <= 1):
                raise ValueError("invalid probability")
        if "ranked_courses" in payload:
            if (goal.kind != "course_path" or goal.budget_minor is None or goal.candidates is None
                    or {"recommended_course", "recommended_tariff"} & payload.keys()):
                raise ValueError("ranking requires a budget-scoped course path")
            ranked = payload["ranked_courses"]
            if not isinstance(ranked, list) or len(ranked) > 10:
                raise ValueError("invalid ranked_courses")
            ids = {course_slug(item) for item in ranked}
            if len(ids) != len(ranked) or ids - {candidate.course_id for candidate in goal.candidates}:
                raise ValueError("duplicate or ineligible course ID")
        if "recommended_course" in payload:
            course = course_slug(payload["recommended_course"])
            if goal.kind != "specific_course" or course != goal.course_id or course not in self.active_courses:
                raise ValueError("invalid specific course")
        if "recommended_tariff" in payload:
            tariff = payload["recommended_tariff"]
            if not isinstance(tariff, str) or re.fullmatch(r"[a-zA-Z0-9_-]{1,40}", tariff) is None:
                raise ValueError("invalid tariff ID")
            mode, course_id = self.tariffs.get(tariff, (None, None))
            if mode != goal.mode or (self.contract == "pr3" and goal.mode == "sales"
                                     and course_id != (goal.course_id or goal.prerequisite_course_id)):
                raise ValueError("ineligible tariff")
        return ttl


class BravoHandler(BaseHTTPRequestHandler):
    timeout = 1.0

    def log_message(self, format, *args):
        # Test requests and headers stay out of stderr.
        return

    def do_GET(self):
        self._handle("GET")

    def do_PUT(self):
        self._handle("PUT")

    def _handle(self, method):
        path = urlsplit(self.path)
        server = self.server
        with server.lock:
            server.requests.append((method, path.path))
        headers = self.headers.get_all("Authorization", [])
        if len(headers) != 1 or not hmac.compare_digest(headers[0].encode("latin-1"), server.authorization):
            self.respond(401, {"detail": "Delta authorization required"})
            return
        self.dispatch(method, path)

    def dispatch(self, method, path):
        server = self.server
        now = datetime.now(timezone.utc)
        try:
            if method == "GET" and path.path == GOALS_PATH:
                self.respond(200, self._queue(now, path.query))
                return
            match = re.fullmatch(re.escape(GOALS_PATH) + r"([1-9][0-9]{0,18})/", path.path)
            if match is None or path.query:
                self.respond(404, {"detail": "Unknown endpoint"})
                return
            goal_id = int(match[1])
            body = self._read_body() if method == "PUT" else None
            with server.lock:
                row = server.goals.get(goal_id)
                if row is None:
                    self.respond(404, {"detail": "Unknown goal"})
                elif method == "GET":
                    self.respond(200, {**row, "accepting_insight": server.accepts(row, now)})
                elif not server.accepts(row, now):
                    self.respond(409, {"detail": "Planning window closed"})
                else:
                    payload = json.loads(body.decode("utf-8"), object_pairs_hook=_unique_object)
                    ttl = server.validate_insight(payload, parse_goal(row, server.contract))
                    expires_at = now + timedelta(hours=ttl)
                    server.saved[goal_id] = (deepcopy(payload), expires_at)
                    self.respond(200, {"goal_id": goal_id, "expires_at": expires_at.isoformat()})
        except ValueError:
            self.respond(400, {"detail": "Invalid request"})

    def _queue(self, now, query):
        parsed = parse_qs(query, keep_blank_values=True, strict_parsing=True)
        limits = parsed.get("limit", ["25"])
        if set(parsed) - {"limit"} or len(limits) != 1 or re.fullmatch(r"[0-9]{1,3}", limits[0]) is None:
            raise ValueError("invalid queue query")
        limit = integer(int(limits[0]), 1, 100, "limit")
        server = self.server
        with server.lock:
            rows = [
                deepcopy(row) for key, row in server.goals.items()
                if server.accepts(row, now) and (key not in server.saved or server.saved[key][1] <= now)
            ]
        rows.sort(key=lambda row: (
            datetime.fromisoformat(row["planning_due_at"]) if row["planning_due_at"] is not None else now,
            row["goal_id"],
        ))
        return {"items": rows[:limit]}

    def _read_body(self):
        size = int(self.headers.get("Content-Length", "0"))
        if not 0 < size <= RESPONSE_LIMIT or self.headers.get_content_type() != "application/json":
            raise ValueError("expected bounded JSON body")
        return self.rfile.read(size)

    def respond(self, status, value, *, headers=None):
        data = json.dumps(value, ensure_ascii=False).encode("utf-8")
        try:
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            for name, value in (headers or {}).items():
                self.send_header(name, value)
            self.end_headers()
            self.wfile.write(data)
        except ConnectionError:
            self.close_connection = True


@contextmanager
def running_double(token, contract, goals, **options):
    with BravoDouble(token, contract, goals, **options) as server:
        thread = Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
        thread.start()
        try:
            yield server
        finally:
            server.shutdown()
            thread.join()
