import json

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


def test_revision_sends_incomplete_draft_to_deepseek(settings, monkeypatch):
    settings.INTERNAL_SERVICE_TOKEN = "x" * 40
    settings.DEEPSEEK_API_KEY = "test"
    draft = '{"title":"Курс","tasks":['

    async def generate(schema, payload):
        assert schema is authoring.ContestWithTasks
        assert payload["raw_result"] == draft
        assert payload["revision_prompt"] == "Заверши JSON"
        return {"title": "Курс", "is_active": False, "tasks": []}

    monkeypatch.setattr(authoring, "generate", generate)
    request = APIRequestFactory().post(
        "/api/internal/authoring/draft/",
        {"kind": "contest_with_tasks", "mode": "create", "prompt": "Создай курс", "context": {},
         "raw_result": draft, "revision_prompt": " Заверши JSON "},
        format="json", HTTP_AUTHORIZATION=f"Service {settings.INTERNAL_SERVICE_TOKEN}",
    )
    response = authoring.authoring_draft(request)
    assert response.status_code == 200
    assert response.data["tasks"] == []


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
    assert response.status_code == 422
    assert "raw_result" in response.data
    assert response.data["diagnostic"]["message"]


def test_attachment_accepts_one_megabyte_and_rejects_more(settings, monkeypatch):
    settings.INTERNAL_SERVICE_TOKEN = "x" * 40
    settings.DEEPSEEK_API_KEY = "test"

    async def generate(_schema, _payload):
        return {"name": "Вопрос", "text": "Условие"}

    monkeypatch.setattr(authoring, "generate", generate)
    factory = APIRequestFactory()
    auth = {"HTTP_AUTHORIZATION": f"Service {settings.INTERNAL_SERVICE_TOKEN}"}
    base = {"kind": "task", "mode": "create", "prompt": "Создай задачу", "context": {}}

    accepted = authoring.authoring_draft(factory.post(
        "/api/internal/authoring/draft/", {**base, "attachment": {"name": "data.txt", "text": "a" * (1024 * 1024)}},
        format="json", **auth,
    ))
    assert accepted.status_code == 200

    oversized = authoring.authoring_draft(factory.post(
        "/api/internal/authoring/draft/", {**base, "extra": "a" * (2 * 1024 * 1024)}, format="json", **auth,
    ))
    assert oversized.status_code == 413

    rejected = authoring.authoring_draft(factory.post(
        "/api/internal/authoring/draft/", {**base, "attachment": {"name": "data.txt", "text": "a" * (1024 * 1024 + 1)}},
        format="json", **auth,
    ))
    assert rejected.status_code == 413
    assert rejected.data["detail"] == "Размер файла должен быть не больше 1 МБ."


def test_invalid_raw_result_includes_json_and_diagnostic(settings):
    settings.INTERNAL_SERVICE_TOKEN = "x" * 40
    factory = APIRequestFactory()
    response = authoring.authoring_draft(factory.post(
        "/api/internal/authoring/draft/",
        {"kind": "contest", "mode": "create", "prompt": "Создай курс", "context": {},
         "raw_result": '{"title":"Курс","is_active":'},
        format="json", HTTP_AUTHORIZATION=f"Service {settings.INTERNAL_SERVICE_TOKEN}",
    ))

    assert response.status_code == 422
    assert response.data["raw_result"] == '{"title":"Курс","is_active":'
    assert response.data["diagnostic"]["line"] == 1
    assert response.data["diagnostic"]["offset"] > 0


def test_corrected_raw_result_is_validated_without_deepseek(settings):
    settings.INTERNAL_SERVICE_TOKEN = "x" * 40
    settings.DEEPSEEK_API_KEY = ""
    response = authoring.authoring_draft(APIRequestFactory().post(
        "/api/internal/authoring/draft/",
        {"kind": "contest", "mode": "create", "prompt": "Создай курс", "context": {},
         "raw_result": '{"title":"Исправленный курс","is_active":false}'},
        format="json", HTTP_AUTHORIZATION=f"Service {settings.INTERNAL_SERVICE_TOKEN}",
    ))

    assert response.status_code == 200
    assert response.data["title"] == "Исправленный курс"


def test_theory_omits_answer_type_and_task_data():
    result = authoring.validate_result(authoring.Task, '{"name":"Теория","text":"Материал"}')

    assert "answer_type" not in result
    assert "task_data" not in result


def test_multiple_choice_uses_choice_answer_type():
    result = authoring.validate_result(authoring.Task, json.dumps({
        "name": "Выберите", "text": "Несколько вариантов", "answer_type": "choice",
        "task_data": {"answers": [
            {"answer": "A", "is_correct": True}, {"answer": "B", "is_correct": False},
        ]},
    }))

    assert result["answer_type"] == "choice"


def test_contest_result_promotes_to_tasks_schema_when_tasks_are_returned():
    result = authoring.validate_result(authoring.Contest, json.dumps({
        "title": "Курс с теорией", "is_active": True,
        "tasks": [{"name": "Введение", "text": "Материал без проверки"}],
    }))

    assert result["tasks"] == [{"name": "Введение", "text": "Материал без проверки"}]


def test_promoted_contest_keeps_task_schema_strict():
    with pytest.raises(authoring.DraftValidationError):
        authoring.validate_result(authoring.Contest, json.dumps({
            "title": "Некорректный курс", "is_active": True,
            "tasks": [{"name": "Задача", "text": "Условие", "unexpected": True}],
        }))
