import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.agents.tutor import views
from apps.agents.tutor.retrieval import retrieve

URL = "/api/internal/task-tutor/"


def test_retrieval_prioritizes_question_and_keeps_riscv_separate():
    question = "Почему ломается возврат при вложенном вызове?"
    notes = retrieve(question, "Задача о подпрограммах", "jal ra, inner", "riscv", "RE")
    assert notes[0].key == "riscv-calls"
    assert len(notes) <= 3
    assert not any(note.key.startswith("riscv") for note in retrieve(question, "", "", "python3", "RE"))


@pytest.mark.django_db
def test_tutor_requires_user_and_gateway_and_only_cites_retrieved_sources(monkeypatch, settings, django_user_model):
    cache.clear()
    settings.DEEPSEEK_API_KEY = "fixture"
    settings.INTERNAL_SERVICE_TOKEN = "g" * 32
    user = django_user_model.objects.create_user(username="tutor-reader")
    request_client = APIClient()
    task = {"title": "Возврат", "statement": "Найдите ошибку при вложенном вызове.", "type": "code"}
    learner = {"question": "Почему ломается возврат при вложенном вызове?", "language": "riscv",
               "code": "jal ra, inner", "verdict": "RE"}
    body = {**learner, "tests": ["SECRET"], "task": {**task, "correct_answer": "SECRET"}}
    header = {"HTTP_X_TUTOR_GATEWAY": settings.INTERNAL_SERVICE_TOKEN}
    assert request_client.post(URL, body, format="json", **header).status_code == 401
    request_client.force_authenticate(user)
    captured = []

    async def model(context):
        captured.append(context)
        return views.Hint(hint="Проверьте ra перед повторным jal.", source_ids=["riscv-calls", "invented"])

    monkeypatch.setattr(views, "generate_hint", model)
    assert request_client.post(URL, body, format="json").status_code == 403
    assert captured == []
    response = request_client.post(URL, body, format="json", **header)
    assert response.status_code == 200
    assert response.data["hint"] == "Проверьте ra перед повторным jal."
    assert [row["key"] for row in response.data["sources"]] == ["riscv-calls"]
    assert captured[0]["learner"] == learner
    assert captured[0]["task"] == task
    assert "SECRET" not in str(captured)
    assert request_client.post(URL, {**body, "code": "x" * 6001}, format="json", **header).status_code == 400
