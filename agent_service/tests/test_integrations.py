import json
from contextlib import asynccontextmanager
from datetime import datetime

import httpx
import pytest
from asgiref.sync import async_to_sync
from django.core.management import call_command
from django.core.management.base import CommandError
from mcp.types import CallToolResult, TextContent

from integrations.deepseek import PlannerUnavailable, choose
from integrations.yookassa import TOOLS, ProviderUnavailable, VerificationError, YooKassa, decode


def test_mcp_decodes_documented_result_shapes():
    assert decode(CallToolResult(content=[], structuredContent={"items": []})) == {"items": []}
    assert decode(CallToolResult(content=[TextContent(type="text", text='{"id":"demo"}')])) == {"id": "demo"}
    with pytest.raises(ProviderUnavailable):
        decode(CallToolResult(content=[], isError=True))


def test_live_mcp_catalog_resolves_alias_and_checks_shop_before_create(monkeypatch):
    provider = YooKassa()
    schema = {"type": "object"}
    schemas = dict.fromkeys(["get_payment", "get_payments", "create_payment", "create_invoice", "get_invoice"], schema)
    calls = []
    proof = {"id": "probe", "amount": {"value": "1.00", "currency": "RUB"}}
    observed = {**proof, "id": "different"}

    class Session:
        async def call_tool(self, name, arguments):
            calls.append(name)
            return CallToolResult(content=[], structuredContent=observed)

    @asynccontextmanager
    async def session():
        yield Session()

    async def catalog(active_session):
        return schemas

    monkeypatch.setattr(provider, "_session", session)
    monkeypatch.setattr(provider, "_catalog", catalog)
    call = async_to_sync(provider._call)

    assert call("get_payments_list", {}) == observed
    with pytest.raises(VerificationError, match="proof required"):
        call("create_payment", {})
    with pytest.raises(VerificationError, match="does not match"):
        call("create_payment", {}, proof)
    assert calls == ["get_payments", "get_payment"]

    observed.update(proof)
    call("create_payment", {}, proof)
    assert calls[-2:] == ["get_payment", "create_payment"]


def test_deepseek_rejects_parameters_and_unknown_tools(settings):
    settings.DEEPSEEK_API_KEY = "local-test"
    message = {"choices": [{"message": {"tool_calls": [{"type": "function", "function": {
        "name": "no_offer", "arguments": "{}",
    }}]}}]}

    def complete(request):
        assert request.url.host == "api.deepseek.com"
        return httpx.Response(200, json=message)

    assert choose({}, {"no_offer": "Wait"}, http=httpx.AsyncClient(
        transport=httpx.MockTransport(complete),
    )) == "no_offer"
    message["choices"][0]["message"]["tool_calls"][0]["function"]["arguments"] = '{"amount":1}'
    with pytest.raises(PlannerUnavailable):
        choose({}, {"no_offer": "Wait"}, http=httpx.AsyncClient(transport=httpx.MockTransport(complete)))


def test_schema_rejects_unsupported_mcp_parameters():
    from integrations.mcp_registry import InvalidToolSchema, validate_schema

    schema = {"type": "object", "properties": {"id": {"type": "string"}},
              "required": ["id"], "additionalProperties": False}
    validate_schema(schema, {"id": "payment"})
    with pytest.raises(InvalidToolSchema):
        validate_schema(schema, {"id": "payment", "idempotence_key": "invented"})


def test_deepseek_has_bounded_transport_retry(settings):
    settings.DEEPSEEK_API_KEY = "test-only"
    requests = []

    def complete(request):
        requests.append(request)
        return httpx.Response(503)

    with pytest.raises(PlannerUnavailable):
        choose({}, {"no_offer": "Wait"}, http=httpx.AsyncClient(transport=httpx.MockTransport(complete)))
    assert len(requests) == 2



@pytest.mark.django_db
def test_prepare_test_shop_reuses_probe_after_mcp_failure(monkeypatch, settings):
    settings.YOOKASSA_TEST_SHOP_ID = "123"
    settings.YOOKASSA_TEST_SECRET_KEY = "test_local"
    settings.YOOKASSA_TEST_PROBE_PAYMENT_ID = ""
    settings.PAYMENTS_ENABLED = False
    probe = {
        "id": "7f19947e-67ab-4fb4-b8cd-394aeccbf6e9",
        "test": True,
        "recipient": {"account_id": "123"},
        "amount": {"value": "1.00", "currency": "RUB"},
    }
    created = []
    client = httpx.Client

    def rest(request):
        assert request.url.host == "api.yookassa.ru"
        if request.method == "POST":
            assert request.headers["Idempotence-Key"]
            assert json.loads(request.content)["capture"] is False
            created.append(request)
        else:
            assert request.url.path.endswith(probe["id"])
        return httpx.Response(200, json=probe)

    def offline(self, identifier):
        raise ProviderUnavailable("MCP unavailable")

    monkeypatch.setattr(httpx, "Client", lambda **kwargs: client(transport=httpx.MockTransport(rest), **kwargs))
    monkeypatch.setattr(YooKassa, "schemas", lambda self: dict.fromkeys(TOOLS))
    monkeypatch.setattr(YooKassa, "get", offline)
    with pytest.raises(CommandError, match="MCP unavailable"):
        call_command("prepare_test_shop")

    monkeypatch.setattr(YooKassa, "get", lambda self, identifier: probe)
    call_command("prepare_test_shop")
    assert len(created) == 1


def test_create_probe_rejects_production_key_before_network(monkeypatch, settings):
    settings.YOOKASSA_TEST_SHOP_ID = "123"
    settings.YOOKASSA_TEST_SECRET_KEY = "live_local"

    def no_network(**kwargs):
        pytest.fail("Unexpected provider request")

    monkeypatch.setattr(httpx, "Client", no_network)
    with pytest.raises(ProviderUnavailable, match="REST test shop credentials missing"):
        YooKassa().create_test_probe()



def test_payment_list_uses_utc_millisecond_filters(monkeypatch):
    provider = YooKassa()

    def invoke(name, arguments):
        assert name == "get_payments_list"
        assert arguments == {
            "created_at_gte": "2026-12-01T19:35:10.123Z",
            "created_at_lte": "2026-12-01T19:40:20.000Z",
            "limit": 100,
        }
        return {"items": []}

    monkeypatch.setattr(provider, "_invoke", invoke)
    assert list(provider.list(
        datetime.fromisoformat("2026-12-01T22:35:10.123456+03:00"),
        datetime.fromisoformat("2026-12-01T19:40:20+00:00"),
    )) == []
