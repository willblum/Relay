"""Translate provider wires to the same assistant/tool loop used by Ollama."""

import json
import os
import ssl
import httpx
import truststore
from dotenv import dotenv_values
import identity

CLOUD = {
    "openai": (
        "OpenAI",
        "OPENAI_API_KEY",
        "https://api.openai.com/v1/chat/completions",
    ),
    "anthropic": (
        "Anthropic",
        "ANTHROPIC_API_KEY",
        "https://api.anthropic.com/v1/messages",
    ),
    "gemini": (
        "Gemini",
        "GEMINI_API_KEY",
        "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    ),
    "openrouter": (
        "OpenRouter",
        "OPENROUTER_API_KEY",
        "https://openrouter.ai/api/v1/chat/completions",
    ),
}
_tls = truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)


def provider(d):
    return (
        "simulation" if d.get("model") == "Simulation" else d.get("provider", "ollama")
    )


def key_for(name):
    uid = identity.owner.get()
    if not uid:
        return None
    config = dotenv_values(".env.providers", interpolate=False)
    field = CLOUD[name][1]
    scoped = field + "_" + uid.hex
    token = config.get(scoped) or os.getenv(scoped)
    if not token and identity.provider_owner.get():
        token = config.get(field) or os.getenv(field)
    return (token or "").strip() or None


def validate(d):
    if d.get("role") in ("Tests", "Trigger"):
        return
    name = provider(d)
    if not isinstance(name, str) or name not in (*CLOUD, "ollama", "simulation"):
        raise ValueError("Select a supported AI provider.")
    model = d.get("model")
    if (
        not isinstance(model, str)
        or not model.strip()
        or len(model) > 200
        or model != model.strip()
    ):
        raise ValueError("Enter a model ID without surrounding spaces.")
    if name == "simulation" and model != "Simulation":
        raise ValueError("Invalid simulation model.")
    if name in CLOUD and not key_for(name):
        raise ValueError(
            f"{CLOUD[name][0]} needs {CLOUD[name][1]} configured for your account."
        )


async def status():
    local = []
    try:
        async with httpx.AsyncClient(timeout=3, trust_env=False) as client:
            res = await client.get("http://127.0.0.1:11434/api/tags")
            res.raise_for_status()
            local = [
                m["name"]
                for m in res.json()["models"]
                if "minilm" not in m["name"] and "embed" not in m["name"]
            ]
    except (httpx.HTTPError, KeyError, ValueError):
        pass
    return dict(configured={name: bool(key_for(name)) for name in CLOUD}, local=local)


def payload_for(name, model, messages, tools):
    # Keep raw assistant blocks (including provider-specific reasoning metadata)
    # in memory for follow-up calls, never in run history.
    claude = name == "anthropic"
    history = []
    payload = {"model": model, "messages": history}
    if claude:
        payload.update(system=messages[0]["content"], max_tokens=1200)
    else:
        payload["max_completion_tokens" if name == "openai" else "max_tokens"] = 1200
    for msg in messages:
        if claude and msg["role"] == "system":
            continue
        if msg["role"] == "assistant":
            history.append(msg["_wire"])
        elif msg["role"] == "tool":
            if claude:
                if history[-1]["role"] != "user":
                    history.append(dict(role="user", content=[]))
                history[-1]["content"].append(
                    dict(
                        type="tool_result",
                        tool_use_id=msg["tool_call_id"],
                        content=msg["content"],
                    )
                )
            else:
                history.append(
                    dict(
                        role="tool",
                        tool_call_id=msg["tool_call_id"],
                        content=msg["content"],
                    )
                )
        else:
            history.append(msg)
    if tools:
        if claude:
            payload["tools"] = [
                dict(
                    name=f["name"],
                    description=f["description"],
                    input_schema=f["parameters"],
                )
                for f in (t["function"] for t in tools)
            ]
        else:
            payload["tools"] = tools
    return payload


def normalize(name, data):
    usage = data.get("usage") or {}
    calls = []
    if name == "anthropic":
        blocks = data["content"]
        wire = dict(role="assistant", content=blocks)
        content = "\n".join(b["text"] for b in blocks if b["type"] == "text")
        for b in blocks:
            if b["type"] == "tool_use":
                calls.append(
                    dict(
                        id=b["id"], function=dict(name=b["name"], arguments=b["input"])
                    )
                )
        inp = sum(
            usage.get(k, 0)
            for k in (
                "input_tokens",
                "cache_read_input_tokens",
                "cache_creation_input_tokens",
            )
        )
        out = usage.get("output_tokens", 0)
    else:
        raw = data["choices"][0]["message"]
        wire = {
            k: raw[k]
            for k in (
                "role",
                "content",
                "tool_calls",
                "reasoning_details",
                "extra_content",
            )
            if k in raw
        }
        content = raw.get("content") or ""
        for call in raw.get("tool_calls") or []:
            f = call["function"]
            calls.append(
                dict(
                    id=call["id"],
                    function=dict(name=f["name"], arguments=json.loads(f["arguments"])),
                )
            )
        inp, out = usage.get("prompt_tokens", 0), usage.get("completion_tokens", 0)
    return dict(
        message=dict(role="assistant", content=content, tool_calls=calls, _wire=wire),
        prompt_eval_count=inp,
        eval_count=out,
    )


async def chat(d, messages, tools):
    name = provider(d)
    if name == "ollama":
        payload = dict(
            model=d["model"],
            stream=False,
            options=dict(num_predict=500),
            messages=messages,
        )
        if tools:
            payload["tools"] = tools
        async with httpx.AsyncClient(timeout=240, trust_env=False) as client:
            res = await client.post("http://127.0.0.1:11434/api/chat", json=payload)
            res.raise_for_status()
            return res.json()
    label, field, url = CLOUD[name]
    token = key_for(name)
    if not token:
        raise ValueError(f"Configure {field} for this account.")
    headers = (
        {"x-api-key": token, "anthropic-version": "2023-06-01"}
        if name == "anthropic"
        else {"Authorization": "Bearer " + token}
    )
    async with httpx.AsyncClient(timeout=180, trust_env=False, verify=_tls) as client:
        res = await client.post(
            url, headers=headers, json=payload_for(name, d["model"], messages, tools)
        )
        if res.status_code in (401, 403):
            raise ValueError(
                f"{label} denied access. Check {field} and model permissions."
            )
        if res.status_code in (400, 404, 422):
            raise ValueError(
                f"{label} rejected this request. Check the model ID and tool support."
            )
        res.raise_for_status()
        try:
            return normalize(name, res.json())
        except (KeyError, TypeError, ValueError, IndexError) as exc:
            raise ValueError(f"Invalid {label} response or tool arguments.") from exc
