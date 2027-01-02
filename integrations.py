import connections
import os
import identity
import re
import ssl
import json
import httpx
import truststore

CONFIG = {
    "gmail_search": (
        "RELAY_GMAIL_TOKEN",
        "query",
        "Search Gmail with a Gmail query and return up to five message snippets.",
        200,
    ),
    "slack_history": (
        "RELAY_SLACK_TOKEN",
        "channel",
        "Read ten recent messages from a Slack channel by channel ID.",
        32,
    ),
    "github_issues": (
        "RELAY_GITHUB_TOKEN",
        "repository",
        "List open issues for a GitHub owner/repository.",
        150,
    ),
}


def credential(env):
    user = identity.owner.get()
    if user is not None and str(user) != os.getenv("RELAY_INTEGRATION_OWNER_ID"):
        return None
    return os.getenv(env)


def status():
    linked = connections.connected() if identity.owner.get() else set()
    return {
        key: key in linked or bool(credential(env)) for key, (env, *_) in CONFIG.items()
    }


def validate(name, value):
    if name == "github_issues" and (
        not re.fullmatch(r"[A-Za-z0-9-]+/[A-Za-z0-9_.-]+", value)
        or value.split("/")[1] in (".", "..")
    ):
        raise ValueError("Expected owner/repository")
    if name == "slack_history" and not re.fullmatch(r"[CG][A-Z0-9]{5,31}", value):
        raise ValueError("Expected Slack channel ID")


async def read(name, args):
    env, arg, _, _ = CONFIG[name]
    value = args[arg]
    validate(name, value)
    token = await connections.access(name) or credential(env)
    if not token and name != "github_issues":
        raise ValueError(f"Set {env} in .env and restart Relay")
    headers = {"Authorization": "Bearer " + token} if token else {}
    tls = truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    async with httpx.AsyncClient(
        verify=tls, timeout=20, trust_env=False, headers=headers
    ) as client:

        async def get(url, **params):
            response = await client.get(url, params=params)
            if not response.is_success:
                raise ValueError(
                    f"{name} returned HTTP {response.status_code}. Check credentials and access."
                )
            return response.json()

        if name == "github_issues":
            data = await get(
                "https://api.github.com/repos/" + value + "/issues",
                state="open",
                per_page=30,
            )
            result = [
                dict(
                    title=x["title"],
                    url=x["html_url"],
                    body=(x.get("body") or "")[:350],
                )
                for x in data
                if "pull_request" not in x
            ][:10]
        elif name == "slack_history":
            data = await get(
                "https://slack.com/api/conversations.history", channel=value, limit=10
            )
            if not data.get("ok"):
                raise ValueError("Slack: " + data.get("error", "Check channel access"))
            result = [
                dict(user=x.get("user"), text=x.get("text", "")[:500], ts=x.get("ts"))
                for x in data["messages"]
            ]
        else:
            url = "https://gmail.googleapis.com/gmail/v1/users/me/messages"
            data = await get(url, q=value, maxResults=5)
            result = []
            for item in data.get("messages", []):
                if not re.fullmatch("[a-zA-Z0-9_-]+", item["id"]):
                    raise ValueError("Invalid message ID")
                msg = await get(
                    url + "/" + item["id"], format="full", fields="id,snippet"
                )
                result.append(dict(id=msg["id"], snippet=msg.get("snippet", "")[:500]))
        return json.dumps(result, ensure_ascii=False)
