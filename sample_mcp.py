"""Offline example MCP stdio server. Runs inside the Python sandbox."""

import json, sys

tool = {
    "name": "inspect_source",
    "description": "Count lines and find TODO comments in supplied source code.",
    "inputSchema": {
        "type": "object",
        "properties": {"source": {"type": "string", "maxLength": 16000}},
        "required": ["source"],
        "additionalProperties": False,
    },
}
for line in sys.stdin:
    req = json.loads(line)
    if "id" not in req:
        continue
    method = req["method"]
    if method == "initialize":
        result = dict(
            protocolVersion="2025-11-25",
            capabilities={"tools": {}},
            serverInfo=dict(name="Source inspector", version="1"),
        )
    elif method == "tools/list":
        result = {"tools": [tool]}
    elif method == "tools/call" and req["params"]["name"] == tool["name"]:
        lines = req["params"]["arguments"]["source"].splitlines()
        report = dict(
            lines=len(lines),
            todos=[i for i, s in enumerate(lines, 1) if "TODO" in s][:50],
        )
        result = {"content": [{"type": "text", "text": json.dumps(report)}]}
    else:
        result = {}
    print(json.dumps({"jsonrpc": "2.0", "id": req["id"], "result": result}), flush=True)
