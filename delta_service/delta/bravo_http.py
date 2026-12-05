"""Loopback transport and one-pass dispatch for the DELTA-03A test contour."""

import http.client
import ipaddress
import json
import math
import os
import re
from dataclasses import asdict
from datetime import datetime, timezone
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from .integration import CONTRACTS, IncompatibleContract, decide, integer, parse_goal, project_payload
from .progress import _time
from .progress_cli import _unique_object


GOALS_PATH = "/api/internal/analytics/goals/"
RESPONSE_LIMIT = 1024 * 1024


class BravoError(Exception):
    def __init__(self, code, *, status=None, retryable=False, write_uncertain=False):
        super().__init__(code)
        self.code = code
        self.status = status
        self.retryable = retryable
        self.write_uncertain = write_uncertain


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _origin(url, allow_local_http, allow_compose_http):
    if allow_compose_http and url in {"http://agent-service:8000", "http://agent-service:8000/"}:
        return "http://agent-service:8000"
    try:
        parts = urlsplit(url)
        address = ipaddress.ip_address(parts.hostname or "")
        port = parts.port
    except ValueError:
        raise ValueError("DELTA_BRAVO_URL must be a loopback origin") from None
    if (not address.is_loopback or "%" in (parts.hostname or "") or parts.scheme not in ("http", "https")
            or parts.username is not None or parts.password is not None or parts.path not in ("", "/")
            or "?" in url or "#" in url or port == 0):
        raise ValueError("DELTA_BRAVO_URL must be a loopback origin without credentials or URL parameters")
    if parts.scheme == "http" and allow_local_http is not True:
        raise ValueError("loopback HTTP requires DELTA_ALLOW_LOCAL_HTTP=1")
    host = f"[{address}]" if address.version == 6 else str(address)
    return f"{parts.scheme}://{host}" + (f":{port}" if port is not None else "")


def _remaining(deadline):
    return math.inf if deadline is None else (deadline - datetime.now(timezone.utc)).total_seconds()


class BravoClient:
    def __init__(self, url, token, contract, *, allow_local_http=False, allow_compose_http=False,
                 timeout=1.0, get_attempts=2, continuation_only=False):
        self._origin = _origin(url, allow_local_http, allow_compose_http)
        if not isinstance(token, str) or re.fullmatch(r"[!-~]+", token) is None:
            raise ValueError("DELTA_SERVICE_TOKEN must be a non-empty header token")
        if contract not in CONTRACTS:
            raise ValueError("DELTA_BRAVO_CONTRACT must be legacy or pr3")
        if type(timeout) not in (int, float) or not 0 < timeout <= 5:
            raise ValueError("timeout must be in (0, 5] seconds")
        self._get_attempts = integer(get_attempts, 1, 3, "get_attempts")
        self._timeout = timeout
        self._token = token
        self.contract = contract
        self._continuation_only = continuation_only
        self._opener = build_opener(ProxyHandler({}), _NoRedirect())

    @classmethod
    def from_env(cls):
        return cls(
            os.getenv("DELTA_BRAVO_URL", ""), os.getenv("DELTA_SERVICE_TOKEN", ""),
            os.getenv("DELTA_BRAVO_CONTRACT", ""), allow_local_http=os.getenv("DELTA_ALLOW_LOCAL_HTTP") == "1",
        )

    def list_goals(self, limit=25):
        integer(limit, 1, 100, "limit")
        scope = "&scope=continuation" if self._continuation_only else ""
        result = self._request("GET", f"{GOALS_PATH}?limit={limit}{scope}")
        if not isinstance(result, dict) or not isinstance(result.get("items"), list):
            raise BravoError("invalid_queue_response")
        return result["items"]

    def get_goal(self, goal_id, *, deadline=None):
        integer(goal_id, 1, 2**63 - 1, "goal_id")
        return self._request("GET", f"{GOALS_PATH}{goal_id}/", deadline=deadline)

    def put_insight(self, goal_id, payload, *, deadline=None):
        integer(goal_id, 1, 2**63 - 1, "goal_id")
        result = self._request("PUT", f"{GOALS_PATH}{goal_id}/", payload, deadline=deadline)
        try:
            if not isinstance(result, dict) or type(result.get("goal_id")) is not int or result["goal_id"] != goal_id:
                raise ValueError
            _time(result.get("expires_at"), "expires_at")
        except ValueError:
            raise BravoError("invalid_put_receipt", write_uncertain=True) from None
        return {"goal_id": goal_id, "expires_at": result["expires_at"]}

    def _request(self, method, path, payload=None, *, deadline=None):
        write = method == "PUT"
        attempts = 1 if write else self._get_attempts
        headers = {"Authorization": f"Delta {self._token}", "Accept": "application/json"}
        body = None
        if write:
            headers["Content-Type"] = "application/json"
            body = json.dumps(payload, allow_nan=False).encode("utf-8")
        for attempt in range(attempts):
            remaining = _remaining(deadline)
            if remaining <= 0:
                raise BravoError("planning_deadline_passed")
            request = Request(self._origin + path, data=body, headers=headers, method=method)
            try:
                return self._send(request, min(self._timeout, remaining), write)
            except BravoError as error:
                if not error.retryable or attempt + 1 == attempts:
                    raise

    def _send(self, request, timeout, write):
        try:
            with self._opener.open(request, timeout=timeout) as response:
                body = response.read(RESPONSE_LIMIT + 1)
        except HTTPError as exc:
            status = exc.code
            exc.close()
            transient = 500 <= status <= 599
            code = {
                400: "invalid_insight", 401: "authorization_failed", 403: "authorization_failed",
                404: "goal_not_found", 409: "planning_window_closed",
            }.get(status, "unexpected_redirect" if 300 <= status <= 399 else "http_error")
            raise BravoError(code, status=status, retryable=transient and not write,
                             write_uncertain=transient and write) from None
        except (URLError, OSError, http.client.HTTPException) as exc:
            cause = exc.reason if isinstance(exc, URLError) else exc
            raise BravoError("timeout" if isinstance(cause, TimeoutError) else "network_error",
                             retryable=not write, write_uncertain=write) from None
        try:
            if len(body) > RESPONSE_LIMIT:
                raise ValueError
            return json.loads(body.decode("utf-8"), object_pairs_hook=_unique_object)
        except ValueError:
            raise BravoError("invalid_json_response", write_uncertain=write) from None


def _failure(row, error):
    return {
        **row, "delivery": "unconfirmed" if error.write_uncertain else "failed",
        "delivery_reason": error.code, "http_status": error.status,
    }


def _dispatch_goal(client, goal, provider, ttl_hours, decision_fn):
    row = {
        "goal_id": goal.goal_id, "kind": goal.kind, "accepting_insight": goal.accepting_insight,
        "planning_due_at": goal.planning_due_at.isoformat() if goal.planning_due_at is not None else None,
    }
    if not goal.accepting_insight or _remaining(goal.planning_due_at) <= 0:
        return {**row, "delivery": "skipped", "delivery_reason": "planning_window_closed"}
    decision = decision_fn(goal, provider)
    row["decision"] = asdict(decision)
    payload = project_payload(goal, decision, ttl_hours)
    if payload is None:
        reason = decision.reason if decision.outcome == "unable_to_assess" else "empty_projection"
        return {**row, "delivery": "skipped", "delivery_reason": reason}
    try:
        current = parse_goal(client.get_goal(goal.goal_id, deadline=goal.planning_due_at), client.contract)
        if not current.accepting_insight or _remaining(current.planning_due_at) <= 0:
            return {**row, "delivery": "skipped", "delivery_reason": "planning_window_closed"}
        if current != goal:
            return {**row, "delivery": "skipped", "delivery_reason": "goal_changed"}
        receipt = client.put_insight(goal.goal_id, payload, deadline=current.planning_due_at)
    except BravoError as error:
        return _failure(row, error)
    except ValueError:
        return {**row, "delivery": "skipped", "delivery_reason": "invalid_refreshed_goal"}
    return {**row, "delivery": "sent", "payload": payload, "expires_at": receipt["expires_at"]}


def run_pass(client, provider, *, limit=25, ttl_hours=24, decision_fn=decide):
    """Run one queue pass. Authorization errors stop subsequent deliveries."""
    integer(ttl_hours, 1, 168, "ttl_hours")
    report = {"contract": client.contract, "local_test": decision_fn is decide, "items": []}
    try:
        queue = client.list_goals(limit)
    except BravoError as error:
        return {**report, "queue_error": _failure({}, error)}
    seen = set()
    for raw in queue:
        try:
            goal = parse_goal(raw, client.contract)
        except ValueError as error:
            raw_id = raw.get("goal_id") if isinstance(raw, dict) else None
            goal_id = raw_id if type(raw_id) is int else None
            reason = "incompatible_contract" if isinstance(error, IncompatibleContract) else "invalid_goal"
            report["items"].append({"goal_id": goal_id, "delivery": "skipped", "delivery_reason": reason})
            continue
        if goal.goal_id in seen:
            continue
        seen.add(goal.goal_id)
        row = _dispatch_goal(client, goal, provider, ttl_hours, decision_fn)
        report["items"].append(row)
        if row.get("http_status") in (401, 403):
            report["stopped_reason"] = "authorization_failed"
            break
    return report
