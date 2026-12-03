import io
import json
import os
import socket
import subprocess
import sys
import time
import unittest
from contextlib import redirect_stderr, redirect_stdout
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from delta.bravo_double import BravoHandler, running_double
from delta.bravo_http import GOALS_PATH, BravoClient, BravoError, run_pass
from delta.integration import SyntheticContextProvider
from delta.progress_cli import read_document


ROOT = Path(__file__).resolve().parents[1]
TOKEN = "loopback-test-only-test-secret"


def client_for(server, contract=None, **options):
    return BravoClient(server.url, TOKEN, contract or server.contract, allow_local_http=True, **options)


def puts(server):
    return [path for method, path in server.requests if method == "PUT"]


class HttpTests(unittest.TestCase):
    def setUp(self):
        data = read_document(ROOT / "fixtures" / "integration.synthetic.json")
        self.legacy = data["goals"]["legacy"]
        self.pr3 = data["goals"]["pr3"]
        context = read_document(ROOT / "fixtures" / "recommendation.synthetic.json")
        self.provider = SyntheticContextProvider(context, {int(key): name for key, name in data["bindings"].items()})

    def test_round_trip_for_legacy_and_pr3_including_distinct_empty_outcomes(self):
        with running_double(TOKEN, "legacy", self.legacy) as server:
            client = client_for(server)
            report = run_pass(client, self.provider, ttl_hours=1)
            self.assertEqual([row["payload"]["cohort"] for row in report["items"]], ["new", "educator", "institution"])
            self.assertEqual(client.list_goals(), [])
            self.assertEqual(server.saved[1][0], {"cohort": "new", "ttl_hours": 1})
            self.assertEqual(client.get_goal(1)["goal_id"], 1)
        with running_double(TOKEN, "pr3", self.pr3) as server:
            report = run_pass(client_for(server), self.provider)
            self.assertEqual(set(server.saved), {11, 12, 14})
            self.assertNotIn("recommended_course", server.saved[11][0])
            self.assertEqual(server.saved[12][0]["ranked_courses"], ["memory", "stack-functions"])
            self.assertEqual(server.saved[14][0]["ranked_courses"], [])
            self.assertEqual(report["items"][2]["decision"]["outcome"], "unable_to_assess")
            self.assertNotIn(f"{GOALS_PATH}13/", puts(server))

    def test_wrong_version_and_missing_aggregates_do_not_send(self):
        incomplete = {**self.legacy[0], "features": {"attempts": 0}}
        with running_double(TOKEN, "legacy", [incomplete]) as server:
            row, = run_pass(client_for(server), self.provider)["items"]
            self.assertEqual(row["delivery_reason"], "missing_or_inapplicable_aggregates")
            self.assertEqual(puts(server), [])
        with running_double(TOKEN, "pr3", [self.pr3[1]]) as server:
            row, = run_pass(client_for(server, "legacy"), self.provider)["items"]
            self.assertEqual(row["delivery_reason"], "incompatible_contract")
            self.assertEqual(puts(server), [])

    def test_double_rejects_bad_rank_payloads_ttl_and_legacy_extensions(self):
        with running_double(TOKEN, "pr3", [self.pr3[1]]) as server:
            client = client_for(server)
            for fields in ({"ranked_courses": ["memory", "memory"]}, {"ranked_courses": ["elsewhere"]},
                           {"ranked_courses": ["memory"] * 11}, {"ranked_courses": ["memory"], "score": 0.9},
                           {"ranked_courses": ["memory"], "recommended_course": "intro"},
                           {"ranked_courses": [], "ttl_hours": 0}, {"ttl_hours": 169}, {"ttl_hours": True}):
                with self.subTest(fields=fields), self.assertRaises(BravoError) as error:
                    client.put_insight(12, {"cohort": "active", **fields})
                self.assertEqual(error.exception.status, 400)
            self.assertEqual(server.saved, {})
        with running_double(TOKEN, "legacy", self.legacy) as server:
            with self.assertRaises(BravoError) as error:
                client_for(server).put_insight(1, {"cohort": "active", "ranked_courses": []})
            self.assertEqual(error.exception.status, 400)

    def test_double_specific_course_semantics(self):
        with running_double(TOKEN, "pr3", [self.pr3[0]], active_courses=["memory"]) as server:
            client = client_for(server)
            with self.assertRaises(BravoError) as error:
                client.put_insight(11, {"cohort": "active", "recommended_course": "stack-functions"})
            self.assertEqual(error.exception.status, 400)
            self.assertEqual(client.put_insight(11, {"cohort": "active", "recommended_course": "memory"})["goal_id"], 11)

    def test_changed_candidates_or_quotes_stop_before_put(self):
        for field in ("course_candidates", "budget_rub"):
            class ChangingHandler(BravoHandler):
                def dispatch(self, method, path):
                    if method == "GET" and path.path == f"{GOALS_PATH}12/":
                        goal = self.server.goals[12]
                        goal[field] = goal[field][:1] if field == "course_candidates" else "1900"
                    super().dispatch(method, path)

            with self.subTest(field=field), running_double(
                TOKEN, "pr3", [self.pr3[1]], handler_class=ChangingHandler,
            ) as server:
                row, = run_pass(client_for(server), self.provider)["items"]
                self.assertEqual(row["delivery_reason"], "goal_changed")
                self.assertEqual(puts(server), [])

    def test_expired_deadline_and_closed_window_at_refresh(self):
        class ClosingHandler(BravoHandler):
            def dispatch(self, method, path):
                if method == "GET" and path.path == f"{GOALS_PATH}12/":
                    self.server.goals[12]["accepting_insight"] = False
                super().dispatch(method, path)

        with running_double(TOKEN, "pr3", [self.pr3[1]], handler_class=ClosingHandler) as server:
            row, = run_pass(client_for(server), self.provider)["items"]
            self.assertEqual(row["delivery_reason"], "planning_window_closed")
            self.assertEqual(puts(server), [])
            old = datetime.now(timezone.utc) - timedelta(seconds=1)
            before = len(server.requests)
            with self.assertRaisesRegex(BravoError, "planning_deadline_passed"):
                client_for(server).get_goal(12, deadline=old)
            self.assertEqual(len(server.requests), before)

    def test_race_at_put_is_checked_by_double_and_400_is_not_replayed(self):
        class StaleAtWrite(BravoHandler):
            def dispatch(self, method, path):
                if method == "PUT":
                    self.server.goals[12]["course_candidates"] = []
                super().dispatch(method, path)

        with running_double(TOKEN, "pr3", [self.pr3[1]], handler_class=StaleAtWrite) as server:
            row, = run_pass(client_for(server), self.provider)["items"]
            self.assertEqual((row["http_status"], row["delivery_reason"]), (400, "invalid_insight"))
            self.assertEqual(len(puts(server)), 1)
            self.assertEqual(server.saved, {})

    def test_404_and_409_responses(self):
        for status in (404, 409):
            class ClosingAtWrite(BravoHandler):
                def dispatch(self, method, path):
                    if method == "PUT":
                        if status == 404:
                            del self.server.goals[12]
                        else:
                            self.server.goals[12]["accepting_insight"] = False
                    super().dispatch(method, path)

            with self.subTest(status=status), running_double(
                TOKEN, "pr3", [self.pr3[1]], handler_class=ClosingAtWrite,
            ) as server:
                row, = run_pass(client_for(server), self.provider)["items"]
                self.assertEqual(row["http_status"], status)
                self.assertEqual(len(puts(server)), 1)

    def test_401_and_403_stop_sending_and_hide_server_body(self):
        class DenyingWrite(BravoHandler):
            def dispatch(self, method, path):
                if method == "PUT":
                    self._read_body()
                    self.respond(403, {"detail": TOKEN})
                    return
                super().dispatch(method, path)

        logged = io.StringIO()
        with redirect_stdout(logged), redirect_stderr(logged), running_double(
            TOKEN, "legacy", self.legacy, handler_class=DenyingWrite,
        ) as server:
            bad_client = BravoClient(server.url, "incorrect", "legacy", allow_local_http=True)
            unauthorized = run_pass(bad_client, self.provider)
            self.assertEqual(unauthorized["queue_error"]["http_status"], 401)
            self.assertEqual(puts(server), [])
            forbidden = run_pass(client_for(server), self.provider)
            self.assertEqual(forbidden["stopped_reason"], "authorization_failed")
            self.assertEqual(forbidden["items"][0]["http_status"], 403)
            self.assertEqual(len(puts(server)), 1)
        self.assertNotIn(TOKEN, logged.getvalue() + json.dumps(unauthorized) + json.dumps(forbidden))

    def test_get_retries_5xx_once_and_does_not_retry_put_5xx(self):
        class FirstReadFails(BravoHandler):
            def dispatch(self, method, path):
                if method == "GET" and self.server.requests.count((method, path.path)) == 1:
                    self.respond(503, {})
                elif method == "PUT":
                    self._read_body()
                    self.respond(503, {})
                else:
                    super().dispatch(method, path)

        with running_double(TOKEN, "pr3", [self.pr3[1]], handler_class=FirstReadFails) as server:
            row, = run_pass(client_for(server), self.provider)["items"]
            self.assertEqual(server.requests.count(("GET", GOALS_PATH)), 2)
            self.assertEqual(server.requests.count(("GET", f"{GOALS_PATH}12/")), 2)
            self.assertEqual((row["http_status"], row["delivery"]), (503, "unconfirmed"))
            self.assertEqual(len(puts(server)), 1)

    def test_get_timeout_is_bounded_and_expires_without_another_attempt(self):
        class SlowGet(BravoHandler):
            def dispatch(self, method, path):
                time.sleep(0.20)
                super().dispatch(method, path)

        with running_double(TOKEN, "legacy", self.legacy, handler_class=SlowGet) as server:
            client = client_for(server, timeout=0.07)
            report = run_pass(client, self.provider)
            self.assertEqual(report["queue_error"]["delivery_reason"], "timeout")
            self.assertEqual(server.requests, [("GET", GOALS_PATH)] * 2)
            before = len(server.requests)
            deadline = datetime.now(timezone.utc) + timedelta(seconds=0.04)
            with self.assertRaises(BravoError) as error:
                client.get_goal(1, deadline=deadline)
            self.assertIn(error.exception.code, ("timeout", "planning_deadline_passed"))
            self.assertEqual(len(server.requests), before + 1)

    def test_ambiguous_network_error_after_saved_put_is_never_replayed(self):
        class DroppedReceipt(BravoHandler):
            def respond(self, status, value, **kwargs):
                if self.command == "PUT" and status == 200:
                    self.connection.shutdown(socket.SHUT_RDWR)
                    self.close_connection = True
                    return
                super().respond(status, value, **kwargs)

        with running_double(TOKEN, "pr3", [self.pr3[1]], handler_class=DroppedReceipt) as server:
            row, = run_pass(client_for(server), self.provider)["items"]
            self.assertEqual((row["delivery"], row["delivery_reason"]), ("unconfirmed", "network_error"))
            self.assertEqual(server.saved[12][0]["ranked_courses"], ["memory", "stack-functions"])
            self.assertEqual(len(puts(server)), 1)

    def test_invalid_put_receipt_is_unconfirmed(self):
        class InvalidReceipt(BravoHandler):
            def respond(self, status, value, **kwargs):
                if self.command == "PUT" and status == 200:
                    value = {"goal_id": True, "expires_at": TOKEN}
                super().respond(status, value, **kwargs)

        with running_double(TOKEN, "legacy", [self.legacy[0]], handler_class=InvalidReceipt) as server:
            row, = run_pass(client_for(server), self.provider)["items"]
            self.assertEqual((row["delivery"], row["delivery_reason"]), ("unconfirmed", "invalid_put_receipt"))
            self.assertNotIn(TOKEN, json.dumps(row))
            self.assertEqual(len(puts(server)), 1)

    def test_redirect_is_never_followed(self):
        with running_double(TOKEN, "legacy", self.legacy) as other:
            class RedirectingHandler(BravoHandler):
                def dispatch(self, method, path):
                    self.respond(307, {}, headers={"Location": f"{other.url}{GOALS_PATH}"})

            with running_double(TOKEN, "legacy", self.legacy, handler_class=RedirectingHandler) as server:
                report = run_pass(client_for(server), self.provider)
                self.assertEqual(report["queue_error"]["delivery_reason"], "unexpected_redirect")
            self.assertEqual(other.requests, [])

    def test_loopback_explicit_opt_in_and_env_configuration(self):
        for address in ("https://example.invalid", "http://localhost", "http://127.0.0.1/?token=x",
                        "http://user:pass@127.0.0.1", "http://127.0.0.1/other"):
            with self.subTest(address=address), self.assertRaises(ValueError):
                BravoClient(address, TOKEN, "legacy", allow_local_http=True)
        with self.assertRaises(ValueError):
            BravoClient("http://127.0.0.1", TOKEN, "legacy")
        with self.assertRaises(ValueError):
            BravoClient("https://127.0.0.1", TOKEN + "\r\n", "legacy")
        with running_double(TOKEN, "legacy", self.legacy) as server, patch.dict(os.environ, {
            "DELTA_BRAVO_URL": server.url, "DELTA_SERVICE_TOKEN": TOKEN,
            "DELTA_BRAVO_CONTRACT": "legacy", "DELTA_ALLOW_LOCAL_HTTP": "1",
        }):
            self.assertEqual(len(BravoClient.from_env().list_goals(limit=1)), 1)

    def test_smoke_cli_needs_no_env_or_persistent_server(self):
        process = subprocess.run(
            [sys.executable, "-B", "-m", "delta.integration_cli", "--smoke"], cwd=ROOT,
            capture_output=True, encoding="utf-8", timeout=10,
        )
        self.assertEqual(process.returncode, 0, process.stderr)
        report = json.loads(process.stdout)
        self.assertEqual(set(report["runs"]), {"legacy", "pr3"})
        self.assertTrue(report["synthetic"])
        self.assertEqual(sum(row["delivery"] == "sent" for run in report["runs"].values() for row in run["items"]), 6)
