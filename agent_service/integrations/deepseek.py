import json

import httpx
from django.conf import settings


class PlannerUnavailable(Exception):
    pass


def choose(context, actions, *, http=None):
    if not settings.DEEPSEEK_API_KEY:
        raise PlannerUnavailable("DeepSeek credentials missing")

    tools = [
        {"type": "function", "function": {
            "name": name, "description": description,
            "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
        }}
        for name, description in actions.items()
    ]
    try:
        post = http.post if http else httpx.post
        response = post(
            "https://api.deepseek.com/chat/completions",
            headers={"Authorization": f"Bearer {settings.DEEPSEEK_API_KEY}"},
            json={
                "model": settings.DEEPSEEK_MODEL, "thinking": {"type": "disabled"},
                "messages": [
                    {"role": "system", "content": (
                        "Select exactly one allowed function for this educational sales scenario. "
                        "Use the aggregate learning data and the existing purchase state. "
                        "Prefer less costly help when sufficient."
                    )},
                    {"role": "user", "content": json.dumps(context, ensure_ascii=False)},
                ],
                "tools": tools, "tool_choice": "required", "max_tokens": 200,
            },
            timeout=15,
        )
        response.raise_for_status()
        calls = response.json()["choices"][0]["message"]["tool_calls"]
        call = calls[0]["function"]
        if len(calls) != 1 or call["name"] not in actions or json.loads(call["arguments"]) != {}:
            raise ValueError("invalid tool selection")
        return call["name"]
    except (httpx.HTTPError, TypeError, ValueError, KeyError, IndexError) as exc:
        raise PlannerUnavailable("DeepSeek planning failed") from exc
