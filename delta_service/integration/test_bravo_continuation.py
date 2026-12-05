"""HTTP integration with Django Bravo and a local database; no payment or LLM calls."""

from datetime import timedelta
from threading import Thread
from wsgiref.simple_server import make_server

import pytest
from apps.agents.models import AgentTask, BusinessPolicy
from apps.agents.orchestrator import claim, run_one
from apps.commerce.models import Offer, Tariff
from delta.bravo_http import BravoClient, run_pass
from delta.continuation import course_topics, decide_continuation
from django.core.wsgi import get_wsgi_application
from django.utils import timezone
from rest_framework.test import APIClient


@pytest.fixture
def bravo_http_server(transactional_db):
    with make_server("127.0.0.1", 0, get_wsgi_application()) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}"
        finally:
            server.shutdown()
            thread.join()


@pytest.mark.django_db(transaction=True)
def test_delta_ranks_real_bravo_goals_and_releases_planning(bravo_http_server, settings, monkeypatch):
    settings.DELTA_SERVICE_TOKEN = "d" * 32
    settings.INTERNAL_SERVICE_TOKEN = "s" * 32
    settings.DELTA_CONTINUATION_ONLY = True
    settings.KEYCLOAK_ISSUER = "https://auth.example.test/realms/riscvcourse"
    settings.PAYMENTS_ENABLED = False
    monkeypatch.setattr("integrations.riscvcourse.client.RiscVCourseClient.contest", lambda self, identifier: {
        "id": identifier, "is_active": True, "paid_access": True,
    })
    BusinessPolicy.objects.update_or_create(name="default", defaults={"max_amount": 1000, "min_margin_percent": 0})

    for course_id, amount in [("memory", 490), ("stack", 590), ("stack-advanced", 990)]:
        Tariff.objects.create(
            code=course_id, course_id=course_id, name=course_id, prerequisite_course_id="intro",
            amount=amount, days=0,
        )
    bravo = APIClient()

    def request_path(subject, topic=None):
        event = {
            "subject": subject, "key": f"goal-{subject}", "kind": "student.course_path_requested",
            "payload": {
                "contest_id": "intro", "assigned": 2, "completed": 2, "attempts": 3, "budget_rub": "650.00",
                **({"preferred_topic": topic} if topic is not None else {}),
            },
        }
        response = bravo.post("/api/internal/events/", event, format="json",
                              HTTP_AUTHORIZATION=f"Service {settings.INTERNAL_SERVICE_TOKEN}")
        if response.status_code != 202:
            return response
        return AgentTask.objects.get(goal_id=response.data["goal_id"])

    assert request_path("invalid-topic", "unknown").status_code == 400
    memory = request_path("learner-memory", "memory")
    stack = request_path("learner-stack", "stack")
    fallback = request_path("learner-fallback", "stack")
    no_preference = request_path("learner-default")
    for task in (memory, stack, fallback, no_preference):
        run_one(claim(task.pk))
        task.refresh_from_db()
    assert memory.context["awaiting_delta"]
    assert not no_preference.context.get("awaiting_delta")

    client = BravoClient(bravo_http_server, settings.DELTA_SERVICE_TOKEN, "pr3",
                         allow_local_http=True, continuation_only=True)
    queue = client.list_goals()
    assert {goal["goal_id"] for goal in queue} == {memory.goal_id, stack.goal_id, fallback.goal_id}
    assert all(set(goal["features"]) == {"assigned", "completed", "attempts"} for goal in queue)
    assert all({item["course_id"] for item in goal["course_candidates"]} == {"memory", "stack"} for goal in queue)
    assert all("user_id" not in goal and "email" not in goal and "subject" not in goal for goal in queue)

    dropped = run_pass(client, course_topics('{"memory":["memory"]}'), decision_fn=decide_continuation)
    assert {item["delivery_reason"] for item in dropped["items"]} == {"unmapped_candidates"}
    AgentTask.objects.filter(pk=fallback.pk).update(due_at=timezone.now() - timedelta(seconds=1))
    choices = {}

    def choose(context, options, *, task=None):
        choices[task.goal_id] = context.get("analytical_hint")
        return next(key for key in options if key.startswith("offer_"))

    monkeypatch.setattr("apps.agents.orchestrator.choose", choose)
    run_one(claim(fallback.pk))
    assert choices[fallback.goal_id] is None

    report = run_pass(client, course_topics('{"memory":["memory"],"stack":["stack"]}'),
                      decision_fn=decide_continuation)
    assert "queue_error" not in report, report
    assert {item["goal_id"]: item["payload"]["ranked_courses"] for item in report["items"]} == {
        memory.goal_id: ["memory"], stack.goal_id: ["stack"],
    }

    for task, expected in ((memory, "memory"), (stack, "stack")):
        for _ in range(4):
            leased = claim(task.pk)
            assert leased is not None
            run_one(leased)
        task.refresh_from_db()
        assert task.context["plan"]["delta_hint_used"]
        assert choices[task.goal_id]["ranked_courses"] == [expected]
        assert Offer.objects.get(goal_id=task.goal_id).contest_id == expected
