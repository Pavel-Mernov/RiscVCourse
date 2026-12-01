import asyncio
import json
import logging
from contextlib import asynccontextmanager
from datetime import UTC
from uuid import NAMESPACE_URL, UUID, uuid5

import httpx
from asgiref.sync import async_to_sync
from django.conf import settings
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

from apps.agents.models import YooKassaTestProbe
from integrations.mcp_registry import InvalidToolSchema, validate_schema

REST_URL = "https://api.yookassa.ru/v3/payments"
logger = logging.getLogger(__name__)

TOOLS = {"create_payment", "get_payment", "get_payments_list"}
LIST_ALIAS = "get_payments"


class ProviderUnavailable(Exception):
    pass


class VerificationError(Exception):
    pass


def payment_id(value):
    try:
        return str(UUID(value))
    except (ValueError, TypeError, AttributeError) as exc:
        raise VerificationError("invalid provider payment ID") from exc


def mcp_timestamp(value):
    return value.astimezone(UTC).isoformat(timespec="milliseconds").removesuffix("+00:00") + "Z"


def decode(result):
    if result.isError:
        raise ProviderUnavailable("MCP tool returned an error")
    value = result.structuredContent
    if value is None and len(result.content) == 1 and result.content[0].type == "text":
        value = json.loads(result.content[0].text)
    if not isinstance(value, dict):
        raise ProviderUnavailable("MCP tool result was not an object")
    return value


class YooKassa:
    @asynccontextmanager
    async def _session(self):
        if not settings.YOOKASSA_MCP_TEST_TOKEN:
            raise ProviderUnavailable("MCP test token missing")
        async with asyncio.timeout(25):
            async with httpx.AsyncClient(
                headers={"Authorization": f"Bearer {settings.YOOKASSA_MCP_TEST_TOKEN}"},
                follow_redirects=False, timeout=10, trust_env=False,
            ) as http:
                async with streamable_http_client(settings.YOOKASSA_MCP_URL, http_client=http) as (reader, writer, _):
                    async with ClientSession(reader, writer) as session:
                        await session.initialize()
                        yield session

    async def _catalog(self, session):
        tools = {}
        cursor = None
        for _ in range(5):
            result = await session.list_tools(cursor=cursor)
            for tool in result.tools:
                if tool.name in tools:
                    raise InvalidToolSchema("Duplicate MCP tool name")
                tools[tool.name] = tool.inputSchema
            cursor = result.nextCursor
            if not cursor:
                for name in (TOOLS | {LIST_ALIAS}).intersection(tools):
                    validate_schema(tools[name])
                return tools
        raise ProviderUnavailable("too many tool schema pages")

    async def _tools(self):
        async with self._session() as session:
            return await self._catalog(session)

    @staticmethod
    def tool_names(schemas):
        names = {name: name for name in TOOLS}
        if "get_payments_list" not in schemas and LIST_ALIAS in schemas:
            names["get_payments_list"] = LIST_ALIAS
        missing = sorted(name for name, actual in names.items() if actual not in schemas)
        if missing:
            raise VerificationError(f"Required MCP tools unavailable: {', '.join(missing)}")
        return names

    async def _call(self, name, arguments, proof=None):
        async with self._session() as session:
            schemas = await self._catalog(session)
            actual = self.tool_names(schemas)[name]
            validate_schema(schemas[actual], arguments)
            if name == "create_payment":
                if proof is None:
                    raise VerificationError("Test shop proof required before creating a payment")
                lookup = {"id": proof["id"]}
                validate_schema(schemas["get_payment"], lookup)
                control = decode(await session.call_tool("get_payment", lookup))
                self._check_test_proof(proof, control)
            return decode(await session.call_tool(actual, arguments))

    def schemas(self):
        try:
            return async_to_sync(self._tools)()
        except Exception as exc:
            raise ProviderUnavailable("MCP tools/list failed") from exc

    def _invoke(self, name, args, proof=None):
        if name not in TOOLS:
            raise ValueError("tool unavailable")
        try:
            result = async_to_sync(self._call)(name, args, proof)
        except Exception as exc:
            logger.warning("MCP tool failed: %s", name)
            raise ProviderUnavailable(f"MCP {name} failed") from exc
        logger.info("MCP tool succeeded: %s", name)
        return result

    def _test_credentials(self):
        shop, key = settings.YOOKASSA_TEST_SHOP_ID, settings.YOOKASSA_TEST_SECRET_KEY
        if not shop or not key.startswith("test_"):
            raise ProviderUnavailable("REST test shop credentials missing")
        return shop, key

    def read_test_payment(self, identifier):
        shop, key = self._test_credentials()
        identifier = payment_id(identifier)
        try:
            with httpx.Client(timeout=10, follow_redirects=False, trust_env=False) as http:
                response = http.get(f"{REST_URL}/{identifier}", auth=(shop, key))
                response.raise_for_status()
                data = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise ProviderUnavailable("REST test payment lookup failed") from exc
        self._verify_rest_payment(data, shop, identifier)
        return data

    def _verify_rest_payment(self, data, shop, identifier):
        if (
            not isinstance(data, dict) or data.get("test") is not True
            or data.get("id") != identifier
            or data.get("recipient", {}).get("account_id") != shop
        ):
            raise VerificationError("test shop ownership could not be verified")

    def create_test_probe(self):
        shop, key = self._test_credentials()
        if settings.PAYMENTS_MODE != "test":
            raise VerificationError("Test mode required")
        idempotence_key = str(uuid5(NAMESPACE_URL, f"riscvcourse:yookassa-setup:v1:{shop}"))
        try:
            with httpx.Client(timeout=10, follow_redirects=False, trust_env=False) as http:
                response = http.post(
                    REST_URL,
                    auth=(shop, key),
                    headers={"Idempotence-Key": idempotence_key},
                    json={
                        "amount": {"value": "1.00", "currency": "RUB"},
                        "capture": False,
                        "confirmation": {"type": "redirect", "return_url": "https://example.com/"},
                        "description": "RiscVCourse test shop verification",
                    },
                )
                response.raise_for_status()
                data = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise ProviderUnavailable("REST test probe creation failed") from exc
        identifier = payment_id(data.get("id") if isinstance(data, dict) else None)
        self._verify_rest_payment(data, shop, identifier)
        return identifier

    def verify_test_catalog(self):
        self.tool_names(self.schemas())

    def _read_test_probe(self):
        probe = settings.YOOKASSA_TEST_PROBE_PAYMENT_ID
        if not probe:
            saved = YooKassaTestProbe.objects.filter(shop_id=settings.YOOKASSA_TEST_SHOP_ID)
            probe = saved.values_list("payment_id", flat=True).first()
            if probe is None:
                raise VerificationError("Run prepare_test_shop first")
        return self.read_test_payment(str(probe))

    @staticmethod
    def _check_test_proof(rest, mcp):
        if rest["id"] != mcp.get("id") or rest.get("amount") != mcp.get("amount"):
            raise VerificationError("MCP token does not match the test shop proof")

    def verify_test_shop(self):
        self.verify_test_catalog()
        proof = self._read_test_probe()
        self._check_test_proof(proof, self.get(proof["id"]))

    def create(self, amount, currency, description):
        if not settings.PAYMENTS_ENABLED or settings.PAYMENTS_MODE != "test":
            raise VerificationError("Test checkout disabled")
        proof = self._read_test_probe()
        return self._invoke("create_payment", {
            "amount": {"value": str(amount), "currency": currency},
            "description": description,
        }, proof=proof)

    def get(self, identifier):
        return self._invoke("get_payment", {"id": payment_id(identifier)})

    def list(self, start, end):
        args = {"created_at_gte": mcp_timestamp(start), "created_at_lte": mcp_timestamp(end), "limit": 100}
        for _ in range(10):
            page = self._invoke("get_payments_list", args)
            items = page.get("items")
            if not isinstance(items, list) or not all(isinstance(item, dict) for item in items):
                raise ProviderUnavailable("invalid payment list")
            yield from items
            if not page.get("next_cursor"):
                return
            args["next_cursor"] = page["next_cursor"]
        raise ProviderUnavailable("payment list page limit exceeded")
