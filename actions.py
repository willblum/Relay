"""Deterministic nodes share the agent scheduler, review tickets and run history."""

import asyncio, json, os, uuid
from urllib.parse import urlsplit
import httpx, agent_tools, identity
from runtime_db import db, pack, unpack, uid

ROLES = {
    "If / Else",
    "Switch",
    "Loop",
    "Merge",
    "Delay",
    "Transform",
    "Human approval",
    "Python",
    "HTTP request",
    "Database",
    "Subworkflow",
}


def validate(d, w):
    role = d["role"]
    if role == "Delay" and (
        type(d.get("seconds")) != int or not 1 <= d["seconds"] <= 3600
    ):
        raise ValueError("Delay must be 1–3600 seconds.")
    if role in (
        "If / Else",
        "Switch",
        "Transform",
        "Loop",
        "Python",
        "HTTP request",
        "Database",
        "Subworkflow",
    ):
        if (
            not isinstance(d.get("value"), str)
            or not d["value"].strip()
            or len(d["value"]) > 4000
        ):
            raise ValueError(f"Configure {role} before running.")
    if role == "HTTP request":
        url = urlsplit(d["value"])
        hosts = os.getenv("RELAY_HTTP_HOSTS", "").lower().split(",")
        if (
            url.scheme != "https"
            or url.hostname not in hosts
            or url.username
            or url.password
            or url.port not in (443, None)
            or url.netloc.lower() != url.hostname
        ):
            raise ValueError("Use an exact HTTPS host listed in RELAY_HTTP_HOSTS.")
    if role == "Database":
        uuid.UUID(w.get("memoryId", ""))
        if d.get("operation") not in ("read", "write"):
            raise ValueError("Choose read or write.")
    if role == "Subworkflow":
        uuid.UUID(d["value"])


def record(w, d, text):
    args = (uid(), w["memoryId"], d["value"])
    with db(True) as c:
        if d["operation"] == "write":
            c.execute(
                "insert or replace into records values(?,?,?,?)", (*args, pack(text))
            )
            return text
        row = c.execute(
            "select data from records where owner=? and wid=? and field=?", args
        ).fetchone()
        if not row:
            raise ValueError("Record not found")
        return unpack(row[0])


async def run(d, w, inputs, review, checkpoint, child):
    role = d["role"]
    text = "\n".join(inputs) if inputs else w["task"]
    val = d.get("value", "")
    if role == "If / Else":
        return "true" if val.casefold() in text.casefold() else "false"
    if role == "Switch":
        return next(
            (
                case.strip()
                for case in val.splitlines()
                if case.strip() and case.strip().casefold() in text.casefold()
            ),
            "default",
        )
    if role == "Delay":
        for _ in range(d["seconds"]):
            await asyncio.sleep(1)
            await checkpoint()
        return text
    if role == "Merge":
        return json.dumps(inputs, ensure_ascii=False)
    if role == "Transform":
        return val.replace("{{input}}", text)
    if role == "Loop":
        items = json.loads(text)
        if not isinstance(items, list) or len(items) > 25:
            raise ValueError("Loop requires a JSON array with at most 25 items.")
        return json.dumps(
            [
                val.replace("{{input}}", x if isinstance(x, str) else json.dumps(x))
                for x in items
            ]
        )
    if role == "Human approval":
        await review("approval", {"input": text})
        return text
    if role == "Python":
        code = "inputs = " + repr(inputs or [text]) + "\n" + val
        await review("python", {"code": code})
        return await agent_tools.sandbox(code)
    if role == "HTTP request":
        await review("https_get", {"url": val})
        async with httpx.AsyncClient(
            verify=identity._tls, trust_env=False, timeout=12
        ) as client:
            async with client.stream("GET", val) as res:
                if not res.is_success:
                    raise ValueError(f"HTTP {res.status_code}")
                data = bytearray()
                async for chunk in res.aiter_bytes(8192):
                    data.extend(chunk)
                    if len(data) > 32768:
                        raise ValueError("HTTP response exceeds 32 KiB.")
                return data.decode(errors="replace")
    if role == "Database":
        if d["operation"] == "write":
            await review("record", {"key": val, "value": text})
        return record(w, d, text)
    if role == "Subworkflow":
        return await child(val, text)
    raise ValueError("Unknown node")
