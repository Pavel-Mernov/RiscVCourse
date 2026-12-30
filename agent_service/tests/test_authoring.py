import asyncio
import json

import httpx
import pytest
from rest_framework.test import APIRequestFactory

from apps.agents import authoring


@pytest.mark.parametrize(("failure", "status", "detail"), [
    ("deadline", 504, "не успел"),
    ("read", 504, "не успел"),
    ("connect", 502, "подключиться"),
    (401, 502, "не принял API-ключ"),
    (402, 503, "балансе"),
    (403, 502, "запретил доступ"),
    (404, 502, "не нашёл модель"),
    (413, 413, "слишком большой"),
    (422, 422, "параметры генерации"),
    (429, 429, "лимит"),
    (400, 422, "неверного формата"),
    (500, 502, "Внутренняя ошибка"),
    (502, 502, "Шлюз"),
    (503, 503, "перегружен"),
    (504, 504, "не успел"),
    (529, 502, "HTTP 529"),
    ("context_length_exceeded", 422, "лимит модели"),
])
def test_authoring_provider_errors(settings, monkeypatch, caplog, failure, status, detail):
    settings.INTERNAL_SERVICE_TOKEN = "x" * 40
    settings.DEEPSEEK_API_KEY = "private-test-key"
    if failure == "deadline":
        monkeypatch.setattr(authoring, "AUTHORING_TIMEOUT_SECONDS", 0)
    calls = []

    async def respond(request):
        calls.append(request)
        if failure == "deadline":
            await asyncio.sleep(0)
        if failure == "read":
            raise httpx.ReadTimeout("private-document")
        if failure == "connect":
            raise httpx.ConnectError("private-document")
        if failure == "context_length_exceeded":
            return httpx.Response(400, json={"error": {"code": failure, "message": "private-document"}})
        return httpx.Response(failure, json={"error": {"message": "private-document private-test-key"}})

    client = authoring.client
    monkeypatch.setattr(authoring, "client", lambda: client(httpx.AsyncClient(transport=httpx.MockTransport(respond))))
    request = APIRequestFactory().post(
        "/api/internal/authoring/draft/",
        {"kind": "contest_with_tasks", "mode": "create", "prompt": "Создай курс", "context": {},
         "attachment": {"name": "lesson.pdf", "text": "private-document"}},
        format="json", HTTP_AUTHORIZATION=f"Service {settings.INTERNAL_SERVICE_TOKEN}",
    )
    response = authoring.authoring_draft(request)
    assert response.status_code == status
    assert detail in response.data["detail"]
    if failure != "deadline":
        assert len(calls) == 1
        assert calls[0].extensions["timeout"]["read"] == 150
    assert "DeepSeek authoring failed" in caplog.text
    for secret in ("private-document", "private-test-key"):
        assert secret not in caplog.text + str(response.data)


@pytest.mark.parametrize(("reason", "content", "detail"), [
    ("length", '{"title":', "лимита длины"),
    ("content_filter", "", "Фильтр"),
    ("stop", "", "пустой ответ"),
    ("stop", '{"title":', "некорректный JSON"),
    ("stop", '{"title":"Курс"}', "Структура черновика"),
])
def test_authoring_draft_diagnostics(settings, monkeypatch, reason, content, detail):
    settings.INTERNAL_SERVICE_TOKEN = "x" * 40
    settings.DEEPSEEK_API_KEY = "test"

    def respond(request):
        return httpx.Response(200, json={"choices": [{
            "message": {"role": "assistant", "content": content}, "finish_reason": reason,
        }]})

    client = authoring.client
    monkeypatch.setattr(authoring, "client", lambda: client(httpx.AsyncClient(transport=httpx.MockTransport(respond))))
    request = APIRequestFactory().post(
        "/api/internal/authoring/draft/",
        {"kind": "contest", "mode": "create", "prompt": "Создай курс", "context": {}},
        format="json", HTTP_AUTHORIZATION=f"Service {settings.INTERNAL_SERVICE_TOKEN}",
    )
    result = authoring.authoring_draft(request)
    assert result.status_code == 422
    assert detail in result.data["detail"]
    assert result.data.get("raw_result") == (content or None)
    assert ("diagnostic" in result.data) == bool(content)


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


def test_code_task_requires_inputs_and_reference_instead_of_expected_answers():
    task = {"name": "Echo", "text": "Print stdin", "answer_type": "code"}
    data = {"tests": ["", "a\nb"], "solutions": {"python3": "print(input())"}}
    result = authoring.validate_result(authoring.Task, json.dumps({**task, "task_data": data}))
    assert result["task_data"] == data
    for invalid in (
        {"tests": []}, {"tests": [{"input": "x", "expected_output": "x"}]},
        {"solutions": {}}, {"solutions": {"python3": "  "}}, {"solutions": {"bad": "x"}},
        {"expected_outputs": ["x", "y"]},
    ):
        with pytest.raises(authoring.DraftValidationError):
            authoring.validate_result(authoring.Task, json.dumps({**task, "task_data": {**data, **invalid}}))


def test_only_public_examples_can_contain_answers_even_when_editing_a_legacy_task(settings):
    task = {"name": "Echo", "text": "Print stdin", "answer_type": "code"}
    data = {"tests": [{"input": "secret", "output": "secret"}, {"output": ""}],
            "previewTests": [{"input": "public", "output": "public"}]}
    original = {**task, "id": "legacy", "task_data": data}
    raw = json.dumps(original)
    with pytest.raises(authoring.DraftValidationError):
        authoring.validate_result(authoring.Task, raw)
    with pytest.raises(authoring.DraftValidationError):
        authoring.validate_result(authoring.ContestWithTasks, json.dumps({
            "title": "New", "is_active": False, "tasks": [original],
        }))
    settings.INTERNAL_SERVICE_TOKEN = "x" * 40
    request = APIRequestFactory().post(
        "/api/internal/authoring/draft/",
        {"kind": "task", "mode": "edit", "context": {"task": original}, "prompt": "Edit", "raw_result": raw},
        format="json", HTTP_AUTHORIZATION=f"Service {settings.INTERNAL_SERVICE_TOKEN}",
    )
    assert authoring.authoring_draft(request).status_code == 422
    converted = {**data, "tests": ["secret", ""], "solutions": {"python3": "print(input())"}}
    result = authoring.validate_result(authoring.Task, json.dumps({**original, "task_data": converted}))
    assert result["task_data"] == converted
    for patch in ({"tests": data["tests"]}, {"tests": ["stdin", {"output": ""}]},
                  {"previewTests": [{"input": "missing"}]}, {"tests_shown": 1}):
        with pytest.raises(authoring.DraftValidationError):
            authoring.validate_result(authoring.Task, json.dumps({**original, "task_data": {**converted, **patch}}))
