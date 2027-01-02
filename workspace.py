import devbox

"""Per-run, bounded text files. No user or model path is opened on the host."""

import re, json, io, zipfile, uuid
from fastapi import APIRouter, HTTPException, Response
import agent_tools, automation, storage

router = APIRouter()
TOOLS = {
    "test_app": (
        'Start app servers and run Python HTTP assertions in Docker. Root relay.json maps frontend and/or backend to command arrays, e.g. {"frontend":["node","web.js"]}. Use python/node/npm, ports 3000 frontend and 8000 backend on 127.0.0.1. Root package.json and requirements.txt require exact versions. No external network at runtime.',
        {"code": 4000},
    ),
    "list_files": ("List workspace paths.", {}),
    "read_file": ("Read one workspace file.", {"path": 120}),
    "write_file": (
        "Create or replace a workspace file with complete text.",
        {"path": 120, "content": 16384},
    ),
    "run_tests": (
        "Run Python assertions against the current project in Docker. Use relative paths.",
        {"code": 4000},
    ),
}


def path(value):
    if (
        not isinstance(value, str)
        or len(value) > 120
        or any(
            not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]*", part)
            or part.endswith(".")
            or part.split(".")[0].upper()
            in {
                "CON",
                "AUX",
                "PRN",
                "NUL",
                *[f"{k}{n}" for k in ("COM", "LPT") for n in range(10)],
            }
            for part in value.split("/")
        )
    ):
        raise ValueError("Use a relative workspace path like frontend/index.html")
    return value


def check_files(files):
    if not isinstance(files, dict) or len(files) > 32:
        raise ValueError("Limit projects to 32 text files")
    names = set()
    for name, text in files.items():
        key = path(name).lower()
        if key in names or any(
            key.startswith(n + "/") or n.startswith(key + "/") for n in names
        ):
            raise ValueError("Conflicting file paths")
        names.add(key)
        if not isinstance(text, str) or len(text) > 16384 or "\0" in text:
            raise ValueError("Limit each text file to 16,384 characters")
    if len(json.dumps(files).encode()) > 131072:
        raise ValueError("Project exceeds 128 KiB")


def allowed(d):
    mode = d.get("workspace", "off")
    if mode not in ("off", "read", "write", "test", "develop"):
        raise ValueError("Choose workspace access")
    names = [] if mode == "off" else ["list_files", "read_file"]
    if mode in ("write", "develop"):
        names.append("write_file")
    if mode in ("test", "develop"):
        names.append("run_tests")
        if d.get("devContainer") is True:
            names.append("test_app")
    return names


def writable(d, name):
    folder = d.get("folder", "")
    if "write_file" not in allowed(d) or (
        folder and not path(name).startswith(path(folder) + "/")
    ):
        raise ValueError("Write outside this agent's assigned folder")
    return path(name)


def validate(d):
    allowed(d)
    if d.get("folder"):
        path(d["folder"])
    if d.get("outputFile"):
        writable(d, d["outputFile"])
    grants = d.get("plugins", [])
    if (
        not isinstance(grants, list)
        or len(grants) > 12
        or not all(
            isinstance(g, str) and re.fullmatch("mcp_[a-zA-Z0-9_-]{1,60}", g)
            for g in grants
        )
    ):
        raise ValueError("Select up to 12 valid MCP tools")


def schemas(d):
    for name in allowed(d):
        desc, fields = TOOLS[name]
        yield dict(
            type="function",
            function=dict(
                name=name,
                description=desc,
                parameters=dict(
                    type="object",
                    properties={
                        k: dict(type="string", maxLength=n) for k, n in fields.items()
                    },
                    required=list(fields),
                    additionalProperties=False,
                ),
            ),
        )


async def test(files, code):
    check_files(files)
    setup = """import pathlib, sys
for filename, content in snapshot.items():
    target=pathlib.Path(filename)
    target.parent.mkdir(exist_ok=True,parents=True)
    target.write_text(content, encoding="utf-8")
sys.path.insert(0, "/workspace")
"""
    marker = "relay-check-" + uuid.uuid4().hex
    try:
        output = await agent_tools.sandbox(
            "snapshot="
            + repr(files)
            + "\n"
            + setup
            + "\n"
            + code
            + "\nprint("
            + repr(marker)
            + ")"
        )
        if not output.rstrip().endswith(marker):
            return dict(passed=False, message="Test exited before completion")
        return dict(
            passed=True,
            message=output.rstrip()[: -len(marker)].strip()[:1200] or "Passed",
        )
    except ValueError as exc:
        if not str(exc).startswith("Sandbox failed:"):
            raise
        return dict(passed=False, message=str(exc)[-1200:])


async def invoke(d, r, name, args, review):
    if name not in allowed(d):
        raise ValueError("Workspace permission denied")
    fields = TOOLS[name][1]
    if (
        not isinstance(args, dict)
        or args.keys() != fields.keys()
        or any(
            not isinstance(args[k], str) or len(args[k]) > n for k, n in fields.items()
        )
    ):
        raise ValueError("Invalid workspace arguments")
    files = r.setdefault("files", {})
    if name == "list_files":
        return json.dumps(sorted(files))
    if name == "read_file":
        key = path(args["path"])
        if key not in files:
            return "File not found"
        await review(name, args)
        return files[key]
    if name == "write_file":
        key = writable(d, args["path"])
        check_files({**files, key: args["content"]})
        before = files.get(key)
        await review(name, {**args, "previous": before})
        if files.get(key) != before:
            raise ValueError(
                "File changed during review. Retry with the latest contents."
            )
        check_files({**files, key: args["content"]})
        files[key] = args["content"]
        return "Saved " + key
    snapshot = files.copy()
    await review(name, dict(files=snapshot, **args))
    if name == "test_app":
        try:
            result = await devbox.run(snapshot, {"app": args["code"]})
            return json.dumps(result["app"])
        except ValueError as exc:
            return json.dumps(dict(passed=False, message=str(exc)))
    return json.dumps(await test(snapshot, args["code"]))


@router.get("/runs/{key}/files")
def download(key: str):
    run = next(
        (r for r in automation.history(storage.history()) if r["id"] == key), None
    )
    if not run or not run.get("files"):
        raise HTTPException(404, "No files for this run")
    check_files(run["files"])
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, text in run["files"].items():
            archive.writestr(name, text)
    return Response(
        buf.getvalue(),
        media_type="application/zip",
        headers={
            "Cache-Control": "no-store",
            "Content-Disposition": "attachment; filename=relay-workspace.zip",
        },
    )
