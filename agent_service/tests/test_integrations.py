import httpx
import pytest
from mcp.types import CallToolResult, TextContent

from integrations.deepseek import PlannerUnavailable, choose
from integrations.yookassa import ProviderUnavailable, VerificationError, YooKassa, decode


def test_mcp_decodes_documented_result_shapes():
    assert decode(CallToolResult(content=[], structuredContent={"items": []})) == {"items": []}
    assert decode(CallToolResult(content=[TextContent(type="text", text='{"id":"demo"}')])) == {"id": "demo"}
    with pytest.raises(ProviderUnavailable):
        decode(CallToolResult(content=[], isError=True))


def test_test_shop_blocks_invoice_catalog(monkeypatch):
    provider = YooKassa()
    monkeypatch.setattr(provider, "schemas", lambda: dict.fromkeys([
        "get_payment", "get_payments_list", "create_payment", "create_invoice",
    ]))
    with pytest.raises(VerificationError):
        provider.verify_test_shop()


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
