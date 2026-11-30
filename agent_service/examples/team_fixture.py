"""Internal-only test double for Keycloak JWKS and DeepSeek."""
import json
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa

KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
PUBLIC = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(KEY.public_key()))
PUBLIC.update(kid="team-smoke", alg="RS256", use="sig")
ISSUER = "https://alpha-smoke.invalid/realms/riscvcourse"


def fixture_token(subject, audience):
    return jwt.encode({
        "iss": ISSUER, "aud": audience, "sub": subject, "typ": "Bearer",
        "exp": datetime.now(UTC) + timedelta(minutes=10),
    }, KEY, algorithm="RS256", headers={"kid": "team-smoke"})


class Fixture(BaseHTTPRequestHandler):
    def send_json(self, status, data):
        encoded = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)

    def do_GET(self):
        if self.path == "/realms/riscvcourse/protocol/openid-connect/certs":
            return self.send_json(200, {"keys": [PUBLIC]})
        if self.path == "/fixture/tokens":
            return self.send_json(200, {
                "buyer": fixture_token("smoke-buyer", "riscvcourse-agent"),
                "other": fixture_token("smoke-other", "riscvcourse-agent"),
                "wrong_audience": fixture_token("smoke-buyer", "account"),
            })
        if self.path == "/healthz":
            return self.send_json(200, {"status": "ready"})
        self.send_json(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/v1/chat/completions" or self.headers.get("Authorization") != "Bearer fixture-only":
            return self.send_json(404, {"error": "not found"})
        data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        context = json.loads(data["messages"][-1]["content"])
        hint = context.get("analytical_hint", {})
        name = "no_offer"
        if hint.get("purchase_probability") == 0.84 and hint.get("recommended_tariff") == "lab-week":
            name = next((
                tool["function"]["name"] for tool in data["tools"]
                if tool["function"]["description"].startswith("lab-week:")
            ), "no_offer")
        return self.send_json(200, {
            "id": "fixture-llm", "object": "chat.completion", "created": 0, "model": data["model"],
            "choices": [{"index": 0, "finish_reason": "tool_calls", "message": {
                "role": "assistant", "tool_calls": [{"id": "fixture-tool", "type": "function",
                "function": {"name": name, "arguments": "{}"}}],
            }}],
            "usage": {"prompt_tokens": 60, "completion_tokens": 12, "total_tokens": 72},
        })

    def log_message(self, fmt, *args):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", 8080), Fixture).serve_forever()
