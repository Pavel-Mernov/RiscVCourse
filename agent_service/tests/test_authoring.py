import pytest
from rest_framework.test import APIRequestFactory

from apps.agents import authoring


@pytest.mark.parametrize(
    ("kind", "schema"),
    [("contest", authoring.Contest), ("contest_with_tasks", authoring.ContestWithTasks), ("task", authoring.Task)],
)
def test_authoring_passes_context_and_selects_output_schema(settings, monkeypatch, kind, schema):
    settings.INTERNAL_SERVICE_TOKEN = "x" * 40
    settings.DEEPSEEK_API_KEY = "test"
    context = {"task": {"name": "Сумма"}}
    attachment = {"name": "условие.md", "text": "## Сложение"}

    async def generate(actual, payload):
        assert actual is schema
        assert payload == {"prompt": "Уточни условие", "mode": "edit", "context": context, "attachment": attachment}
        return {"draft": "ok"}

    monkeypatch.setattr(authoring, "generate", generate)
    client = APIRequestFactory()
    body = {"kind": kind, "mode": "edit", "prompt": "Уточни условие", "context": context, "attachment": attachment}
    assert authoring.authoring_draft(client.post("/api/internal/authoring/draft/", body, format="json")).status_code == 401
    result = authoring.authoring_draft(client.post(
        "/api/internal/authoring/draft/", body, format="json",
        HTTP_AUTHORIZATION=f"Service {settings.INTERNAL_SERVICE_TOKEN}",
    ))
    assert result.status_code == 200
    assert result.data == {"draft": "ok"}


def test_invalid_output_does_not_reach_the_editor(settings, monkeypatch):
    settings.INTERNAL_SERVICE_TOKEN = "x" * 40
    settings.DEEPSEEK_API_KEY = "test"

    async def generate(schema, payload):
        return schema.model_validate_json('{"name":"Вопрос","text":"Условие","answer_type":"choice"}')

    monkeypatch.setattr(authoring, "generate", generate)
    request = APIRequestFactory().post(
        "/api/internal/authoring/draft/",
        {"kind": "task", "mode": "edit", "prompt": "Уточни условие", "context": {}},
        format="json", HTTP_AUTHORIZATION=f"Service {settings.INTERNAL_SERVICE_TOKEN}",
    )
    response = authoring.authoring_draft(request)
    assert response.status_code == 502
