"""Bounded, stateless MCP tools over Docker stdio. Only server-configured images."""

import asyncio, json, re, uuid, hashlib
from pathlib import Path
from fastapi import APIRouter
from jsonschema import Draft202012Validator, SchemaError
import agent_tools

router = APIRouter()


def registry():
    servers = {
        "inspector": {
            "image": "python:3.13-alpine",
            "args": [
                "python",
                "-I",
                "-B",
                "-u",
                "-c",
                Path("sample_mcp.py").read_text(),
            ],
        }
    }
    config = Path("mcp.local.json")
    if config.exists():
        for key, spec in json.loads(config.read_text(encoding="utf-8-sig")).items():
            if (
                not re.fullmatch("[a-z][a-z0-9_]{0,19}", key)
                or key in servers
                or not re.fullmatch(r"[a-z0-9][a-zA-Z0-9_./:@-]*", spec["image"])
                or not isinstance(spec.get("args", []), list)
                or not all(isinstance(a, str) for a in spec.get("args", []))
            ):
                raise ValueError(
                    "Check server names, images and arguments in mcp.local.json"
                )
            servers[key] = spec
    return servers


async def session(server, call=None):
    spec = registry().get(server)
    if not spec:
        raise ValueError("Unknown MCP server")
    name = "relay-mcp-" + uuid.uuid4().hex
    proc = await asyncio.create_subprocess_exec(
        *agent_tools.container(name),
        spec["image"],
        *spec.get("args", []),
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL
    )

    async def send(body):
        proc.stdin.write((json.dumps({"jsonrpc": "2.0", **body}) + "\n").encode())
        await proc.stdin.drain()

    async def rpc(i, method, params):
        await send(dict(id=i, method=method, params=params))
        for _ in range(20):
            line = await proc.stdout.readline()
            if not line:
                raise ValueError(
                    "MCP server stopped. Check the local image and stdio entry point."
                )
            msg = json.loads(line)
            if msg.get("jsonrpc") != "2.0":
                raise ValueError("Invalid MCP response")
            if "method" in msg:
                if "id" in msg:
                    await send(
                        dict(id=msg["id"], result={})
                        if msg["method"] == "ping"
                        else dict(
                            id=msg["id"], error=dict(code=-32601, message="Unsupported")
                        )
                    )
                continue
            if msg.get("id") != i or "result" not in msg:
                raise ValueError("MCP request failed: " + method)
            return msg["result"]
        raise ValueError("Too many MCP notifications")

    try:
        async with asyncio.timeout(18):
            hello = await rpc(
                1,
                "initialize",
                dict(
                    protocolVersion="2025-11-25",
                    capabilities={},
                    clientInfo=dict(name="Relay", version="1"),
                ),
            )
            if hello.get("protocolVersion") not in (
                "2024-11-05",
                "2025-03-26",
                "2025-06-18",
                "2025-11-25",
            ) or "tools" not in hello.get("capabilities", {}):
                raise ValueError("Incompatible MCP tools server")
            await send(dict(method="notifications/initialized"))
            tools = []
            cursor = None
            for i in range(2, 7):
                page = await rpc(i, "tools/list", {"cursor": cursor} if cursor else {})
                for tool in page["tools"]:
                    schema = tool["inputSchema"]
                    if schema.get("type") != "object" or any(
                        k in json.dumps(schema)
                        for k in ('"$ref"', '"$dynamicRef"', '"$id"')
                    ):
                        continue
                    Draft202012Validator.check_schema(schema)
                    orig = tool["name"]
                    alias = (
                        "mcp_"
                        + server
                        + "_"
                        + re.sub("[^a-zA-Z0-9_-]", "_", orig)[:23]
                        + "_"
                        + hashlib.sha256(orig.encode()).hexdigest()[:10]
                    )
                    tools.append(
                        dict(
                            alias=alias,
                            server=server,
                            name=orig,
                            description=str(tool.get("description", ""))[:500],
                            parameters=schema,
                        )
                    )
                cursor = page.get("nextCursor")
                if not cursor:
                    break
            if not call:
                return tools
            tool, args = call
            if tool not in tools:
                raise ValueError("MCP tool changed. Refresh and try again.")
            result = await rpc(7, "tools/call", dict(name=tool["name"], arguments=args))
            content = "\n".join(
                x["text"] for x in result.get("content", []) if x.get("type") == "text"
            )
            if not content:
                content = json.dumps(result.get("structuredContent", {}))
            return ("Tool error: " if result.get("isError") else "") + content[:8192]
    except (
        TimeoutError,
        KeyError,
        TypeError,
        AttributeError,
        SchemaError,
        ConnectionError,
    ) as exc:
        raise ValueError(
            "MCP server timed out or returned an invalid response"
        ) from exc
    finally:
        proc.stdin.close()
        if proc.returncode is None:
            await agent_tools.cleanup(proc, name)


@router.get("/plugins")
async def catalog():
    result = []
    for server in registry():
        try:
            tools = await session(server)
            result.append(
                dict(
                    server=server,
                    tools=[
                        {k: v for k, v in t.items() if k != "parameters"} for t in tools
                    ],
                )
            )
        except (ValueError, OSError) as e:
            result.append(dict(server=server, error=str(e)[:180], tools=[]))
    return result


async def resolve(d):
    grants = set(d.get("plugins", []))
    tools = {}
    for server in registry() if grants else []:
        if any(g.startswith("mcp_" + server + "_") for g in grants):
            for t in await session(server):
                if t["alias"] in grants:
                    tools[t["alias"]] = t
    if grants != tools.keys():
        raise ValueError("Missing MCP tool. Check this agent's plugins.")
    return tools


async def invoke(tool, args, review):
    if (
        not isinstance(args, dict)
        or len(json.dumps(args)) > 32768
        or not Draft202012Validator(tool["parameters"]).is_valid(args)
    ):
        raise ValueError("Invalid MCP tool arguments")
    await review("MCP", dict(server=tool["server"], tool=tool["name"], arguments=args))
    return await session(tool["server"], (tool, args))
