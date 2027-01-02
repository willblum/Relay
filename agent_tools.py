import asyncio
import json
import ssl
import time
import uuid
import xml.etree.ElementTree as ET

import httpx
import truststore
import integrations

TOOLS = {
    "web_search": (
        "query",
        "Search Bing for public information. Use a short keyword query without private data.",
        240,
    ),
    "python": (
        "code",
        "Run isolated Python 3.13 standard library code. Print the answer. No network or files from the host.",
        4000,
    ),
    **{k: (a, desc, limit) for k, (_, a, desc, limit) in integrations.CONFIG.items()},
    "clock": (None, "Get the current local date and time.", 0),
}


def schemas(d):
    tools = []
    for name, (arg, description, limit) in TOOLS.items():
        if d.get(name) is not True:
            continue
        params = dict(
            type="object", properties={}, required=[], additionalProperties=False
        )
        if arg:
            params["properties"][arg] = dict(type="string", maxLength=limit)
            params["required"].append(arg)
        tools.append(
            dict(
                type="function",
                function=dict(name=name, description=description, parameters=params),
            )
        )
    return tools


def validate_call(d, name, args):
    if name not in TOOLS or d.get(name) is not True:
        raise ValueError("Tool permission denied")
    arg, _, limit = TOOLS[name]
    if not isinstance(args, dict) or set(args) != ({arg} if arg else set()):
        raise ValueError("Invalid tool arguments")
    if arg:
        value = args[arg]
        if (
            not isinstance(value, str)
            or not value.strip()
            or len(value) > limit
            or "\x00" in value
        ):
            raise ValueError("Invalid tool input")
        if name in integrations.CONFIG:
            integrations.validate(name, value)


async def search(query):
    tls = truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    async with httpx.AsyncClient(verify=tls, timeout=12, trust_env=False) as client:
        res = await client.get(
            "https://www.bing.com/search", params={"format": "rss", "q": query}
        )
        res.raise_for_status()
        items = ET.fromstring(res.content).findall("./channel/item")
    results = [
        dict(
            title=i.findtext("title", "")[:180],
            url=i.findtext("link", "")[:500],
            snippet=i.findtext("description", "")[:350],
        )
        for i in items[:5]
        if i.findtext("link", "").startswith(("https://", "http://"))
    ]
    if not results:
        raise ValueError("No Bing results. Try a different query.")
    return json.dumps(results, ensure_ascii=False)


def container(name):
    return [
        "docker",
        "run",
        "--rm",
        "--pull=never",
        "--name",
        name,
        "--network=none",
        "--read-only",
        "--user=65534:65534",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges",
        "--memory=96m",
        "--memory-swap=96m",
        "--cpus=0.5",
        "--pids-limit=12",
        "--log-driver=none",
        "-i",
        "--tmpfs=/workspace:rw,noexec,nosuid,nodev,size=8m,mode=1777",
        "--workdir=/workspace",
    ]


async def cleanup(proc, name):
    cleanup = await asyncio.create_subprocess_exec(
        "docker",
        "rm",
        "-f",
        name,
        stdout=asyncio.subprocess.DEVNULL,
        stderr=asyncio.subprocess.DEVNULL,
    )
    await asyncio.wait_for(cleanup.wait(), 10)
    if proc.returncode is None:
        proc.kill()
    await proc.wait()


async def sandbox(code):
    name = "relay-" + uuid.uuid4().hex
    proc = await asyncio.create_subprocess_exec(
        *container(name),
        "python:3.13-alpine",
        "timeout",
        "-s",
        "KILL",
        "6",
        "python",
        "-I",
        "-B",
        "-",
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.STDOUT,
    )
    try:
        async with asyncio.timeout(15):
            proc.stdin.write(code.encode())
            proc.stdin.close()
            buf = bytearray()
            while chunk := await proc.stdout.read(4096):
                buf.extend(chunk)
                if len(buf) > 8192:
                    raise ValueError("Sandbox output exceeded 8 KiB")
            status = await proc.wait()
            text = buf.decode(errors="replace")
            if status:
                raise ValueError("Sandbox failed: " + text[-1000:])
            return text or "(no output)"
    finally:
        if proc.returncode is None:
            await cleanup(proc, name)


async def invoke(d, name, args):
    validate_call(d, name, args)
    if name in integrations.CONFIG:
        return await integrations.read(name, args)
    if name == "clock":
        return time.ctime()
    if name == "web_search":
        return await search(args["query"])
    return await sandbox(args["code"])
