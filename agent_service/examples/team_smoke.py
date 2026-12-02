"""Run Alpha HTTP, Bravo Celery, and Delta HTTP together on isolated Docker resources."""
import json
import os
import secrets
import subprocess
import tempfile
import time
from pathlib import Path
from uuid import uuid4

from delta_poll import request_json

ROOT = Path(__file__).resolve().parent.parent
FIXTURE_READ = (
    "import urllib.request; "
    "print(urllib.request.urlopen('http://localhost:8080/fixture/tokens', timeout=3).read().decode())"
)
SHARED_HEALTH = (
    "import urllib.request; "
    "print(urllib.request.urlopen('http://bravo-api:8000/healthz', timeout=3).read().decode())"
)


def shell(*command, environment=None, capture=False, stdin=None, checked=True):
    return subprocess.run(
        command, cwd=ROOT, env=environment, text=True, check=checked, stdout=subprocess.PIPE if capture else None,
        input=stdin, timeout=150,
    ).stdout


def run():
    unique = uuid4().hex[:10]
    project = f"riscvc-team-smoke-{unique}"
    alpha_token = secrets.token_hex(24)
    delta_token = secrets.token_hex(24)
    values = {
        "BRAVO_IMAGE": "riscvcourse-agent:team-smoke", "RISCVC_TEAM_NETWORK": project,
        "CHIPLAB_PORT": "0", "DJANGO_SECRET_KEY": secrets.token_hex(24),
        "POSTGRES_PASSWORD": secrets.token_hex(24), "POSTGRES_HOST": "db",
        "DJANGO_ALLOWED_HOSTS": "localhost,127.0.0.1", "REDIS_URL": "redis://redis:6379/1",
        "KEYCLOAK_ISSUER": "https://alpha-smoke.invalid/realms/riscvcourse",
        "KEYCLOAK_AUDIENCE": "riscvcourse-agent",
        "KEYCLOAK_JWKS_URL": "http://keycloak:8080/realms/riscvcourse/protocol/openid-connect/certs",
        "KEYCLOAK_INTERNAL_HTTP": "true", "INTERNAL_SERVICE_TOKEN": alpha_token,
        "DELTA_SERVICE_TOKEN": delta_token, "DELTA_WAIT_SECONDS": "20",
        "DEEPSEEK_API_KEY": "fixture-only", "DEEPSEEK_BASE_URL": "http://keycloak:8080/v1",
        "DEEPSEEK_MODEL": "deepseek-flash", "AGENT_ENABLED": "true", "AGENT_INTERVAL_SECONDS": "1",
        "LEGACY_PRODUCT_SALES_ENABLED": "true", "PAYMENTS_ENABLED": "false", "PAYMENTS_MODE": "test", "DEMO_AUTH_ENABLED": "false",
    }
    with tempfile.TemporaryDirectory(prefix=project) as folder:
        env_file = Path(folder) / "smoke.env"
        env_file.touch(mode=0o600)
        env_file.write_text("".join(f"{key}={value}\n" for key, value in values.items()))
        # Compose interpolation follows shell precedence; remove inherited Bravo settings explicitly.
        defaults = {line.split("=", 1)[0] for line in (ROOT / ".env.example").read_text().splitlines()
                    if line and not line.startswith("#") and "=" in line}
        runtime = {key: value for key, value in os.environ.items() if key not in defaults | values.keys()}
        runtime["BRAVO_ENV_FILE"] = str(env_file)
        command = ("docker", "compose", "--env-file", str(env_file), "-p", project,
                   "-f", "compose.yaml", "-f", "compose.team.yaml", "-f", "compose.team-smoke.yaml")

        def compose(*args, capture=False, checked=True):
            return shell(*command, *args, environment=runtime, capture=capture, checked=checked)

        shell("docker", "network", "create", project, capture=True)
        try:
            compose("build", "migrate")
            compose("up", "-d", "--wait")
            compose("exec", "-T", "api", "python", "manage.py", "seed_demo")
            port = compose("port", "api", "8000", capture=True).strip().rsplit(":", 1)[-1]
            url = f"http://127.0.0.1:{int(port)}"
            tokens = json.loads(compose("exec", "-T", "keycloak", "python", "-c", FIXTURE_READ, capture=True))
            health = compose("exec", "-T", "keycloak", "python", "-c", SHARED_HEALTH, capture=True)
            assert json.loads(health)["status"] == "ok"
            verify_contracts(url, alpha_token, delta_token, tokens, unique)
        except Exception:
            compose("logs", "--tail=25", "api", "worker", "beat", checked=False)
            raise
        finally:
            compose("down", "-v", checked=False)
            shell("docker", "network", "rm", project, capture=True, checked=False)


def verify_contracts(url, alpha_token, delta_token, tokens, unique):
    def alpha(step, target="", **values):
        result = shell(
            "node", "examples/alpha_smoke_driver.mjs", step, str(target),
            stdin=json.dumps({"url": url, "serviceToken": alpha_token, **values}), capture=True,
        )
        return json.loads(result)

    event = {
        "key": f"team-smoke-{unique}", "kind": "student.progress_updated", "subject": "smoke-buyer",
        "payload": {"assigned": 8, "completed": 2, "attempts": 12},
    }
    first = alpha("signal", event=event)
    assert first["status"] == 200 and first["result"]["goal_id"] > 0
    assert alpha("signal", event=event) == first
    goal_id = first["result"]["goal_id"]

    queue = f"{url}/api/internal/analytics/goals/"
    items = request_json(queue, delta_token)["items"]
    goal = next(item for item in items if item["goal_id"] == goal_id)
    assert goal["features"] == event["payload"]
    assert request_json(f"{queue}{goal_id}/", delta_token, {
        "cohort": "active", "purchase_probability": 0.84, "recommended_tariff": "lab-week",
    })["goal_id"] == goal_id

    deadline = time.monotonic() + 35
    while time.monotonic() < deadline:
        status = alpha("goal", goal_id, token=tokens["buyer"])
        assert status["status"] == 200
        if status["result"]["status"] == "awaiting_consent":
            offer = status["result"]["offer"]
            break
        time.sleep(1)
    else:
        raise AssertionError("Worker did not publish an offer")
    assert offer["tariff"] == "lab-week"
    explanation = alpha("explanation", goal_id, token=tokens["buyer"])["result"]
    assert explanation["delta_hint_used"] and explanation["tariff"] == "lab-week"
    assert alpha("goal", goal_id, token=tokens["other"])["status"] == 404
    assert alpha("goal", goal_id, token=tokens["wrong_audience"])["status"] == 401
    assert alpha("offers", token=tokens["buyer"])["result"][0]["id"] == offer["id"]
    assert alpha("entitlements", subject=event["subject"])["result"] == {"active": False, "segments": []}
    assert alpha("accept", offer["id"], token=tokens["buyer"], consent={
        "accepted": True, "amount": offer["amount"], "currency": offer["currency"],
    })["status"] == 409
    print("Alpha event replay → Delta hint → Bravo worker → owned offer: OK. Payments disabled.", flush=True)


if __name__ == "__main__":
    run()
