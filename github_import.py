"""Read selected text blobs from a pinned GitHub tree, never a local checkout."""

import asyncio, base64, json, re
from urllib.parse import quote
import httpx
from fastapi import APIRouter, HTTPException
import workspace, connections, integrations, identity

router = APIRouter()


def source(raw):
    match = re.fullmatch(
        r"(?:https://github\.com/)?([A-Za-z0-9-]{1,100})/([A-Za-z0-9_.-]{1,100})/?",
        raw.strip(),
    )
    if not match:
        raise ValueError("Enter owner/repo or a GitHub repository URL.")
    repo = match[1] + "/" + match[2].removesuffix(".git")
    integrations.validate("github_issues", repo)
    return repo


def eligible(entry):
    name = entry.get("path", "")
    try:
        workspace.path(name)
    except ValueError:
        return False
    return (
        entry.get("mode") in ("100644", "100755")
        and entry.get("type") == "blob"
        and entry.get("size", 999999) <= 65536
        and not set(name.lower().split("/"))
        & {"node_modules", "vendor", "dist", "build", "coverage", "__pycache__"}
        and bool(
            re.search(
                r"\.(?:html?|css|js|jsx|ts|tsx|mjs|cjs|json|md|txt|py|svg|sql|yaml|yml|toml|vue|svelte)$",
                name,
                re.I,
            )
        )
        and not re.search(
            r"(?:^|/)(?:package-lock|credentials|client_secret[^/]*|secrets?|service[-_]?account[^/]*)\.",
            name,
            re.I,
        )
    )


async def fetch(client, url, limit):
    async with client.stream("GET", url) as response:
        if response.status_code == 404:
            raise ValueError(
                "Repository or ref unavailable. Check the name and GitHub access."
            )
        if response.status_code in (403, 429):
            raise ValueError(
                "GitHub denied access or reached its rate limit. Check access or retry later."
            )
        if response.status_code != 200:
            raise ValueError(f"GitHub returned HTTP {response.status_code}.")
        buf = bytearray()
        async for chunk in response.aiter_bytes(65536):
            buf.extend(chunk)
            if len(buf) > limit:
                raise ValueError(
                    "GitHub response too large. Choose a smaller repository."
                )
        return json.loads(buf)


async def import_files(client, repo, ref, selected):
    if (
        not re.fullmatch(r"[a-zA-Z0-9_/-][a-zA-Z0-9._/-]{0,199}", ref)
        or ".." in ref
        or ref.startswith("/")
        or "/./" in ref
    ):
        raise ValueError("Use a branch name, tag or commit SHA.")
    base = "https://api.github.com/repos/" + source(repo) + "/git/"
    tree = await fetch(
        client, base + "trees/" + quote(ref, safe="") + "?recursive=1", 8 * 1024 * 1024
    )
    items = {x["path"]: x for x in tree["tree"] if eligible(x)}
    if selected is None:
        return dict(
            ref=tree["sha"],
            items=[dict(path=k, size=v["size"]) for k, v in items.items()][:2000],
            truncated=bool(tree.get("truncated") or len(items) > 2000),
        )
    if (
        not isinstance(selected, list)
        or not 1 <= len(selected) <= 32
        or any(k not in items for k in selected)
        or len(set(selected)) != len(selected)
    ):
        raise ValueError("Choose 1–32 available source files.")
    if sum(items[k]["size"] for k in selected) > 131072:
        raise ValueError("Select up to 128 KiB.")
    slots = asyncio.Semaphore(4)

    async def blob(key):
        async with slots:
            item = await fetch(client, base + "blobs/" + items[key]["sha"], 128 * 1024)
            if item["encoding"] != "base64":
                raise ValueError("Unsupported GitHub file encoding.")
            try:
                value = base64.b64decode(item["content"]).decode("utf-8-sig")
            except (UnicodeError, ValueError):
                raise ValueError(f"{key} is not UTF-8 text.")
            if len(value) > 16384:
                raise ValueError(f"{key} exceeds the 16,384-character file limit.")
            return key, value

    files = dict(await asyncio.gather(*(blob(k) for k in selected)))
    workspace.check_files(files)
    return {"files": files}


@router.post("/github/import")
async def github(body: dict):
    try:
        token = await connections.access("github_issues") or integrations.credential(
            "RELAY_GITHUB_TOKEN"
        )
        headers = {"Accept": "application/vnd.github+json"}
        if token:
            headers["Authorization"] = "Bearer " + token
        async with asyncio.timeout(45), httpx.AsyncClient(
            verify=identity._tls, trust_env=False, timeout=15, headers=headers
        ) as client:
            return await import_files(
                client, body["repo"], body.get("ref") or "HEAD", body.get("paths")
            )
    except (ValueError, KeyError, TypeError, AttributeError) as exc:
        raise HTTPException(
            400, str(exc) if isinstance(exc, ValueError) else "Invalid import request."
        ) from None
    except (httpx.HTTPError, TimeoutError):
        raise HTTPException(502, "GitHub is unavailable. Try again.") from None
