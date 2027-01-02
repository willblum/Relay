"""Authorization-code exchanges. Browser receives only the consent URL."""

import base64, hashlib, os, secrets, time, asyncio
from urllib.parse import urlencode
import httpx
from fastapi import APIRouter, HTTPException
import identity
from runtime_db import db, uid, pack, unpack

router = APIRouter()
services = {
    "gmail_search": (
        "GOOGLE",
        "https://accounts.google.com/o/oauth2/v2/auth",
        "https://oauth2.googleapis.com/token",
        "https://www.googleapis.com/auth/gmail.readonly",
    ),
    "github_issues": (
        "GITHUB",
        "https://github.com/login/oauth/authorize",
        "https://github.com/login/oauth/access_token",
        "",
    ),
    "slack_history": (
        "SLACK",
        "https://slack.com/oauth/v2/authorize",
        "https://slack.com/api/oauth.v2.access",
        "channels:history,groups:history",
    ),
}


def config(service):
    if service not in services:
        raise HTTPException(404, "Unknown integration")
    vendor = services[service][0]
    return {
        k: os.getenv("RELAY_" + vendor + "_" + k.upper())
        for k in ("client_id", "client_secret")
    }


def redirect(service):
    if service == "slack_history" and os.getenv("RELAY_SLACK_REDIRECT"):
        return os.environ["RELAY_SLACK_REDIRECT"]
    return os.getenv("RELAY_OAUTH_REDIRECT", "http://127.0.0.1:3000/oauth")


def connected():
    with db() as c:
        return {
            x[0]
            for x in c.execute(
                "select service from connections where owner=?", (uid(),)
            )
        }


@router.get("/oauth")
def status():
    linked = connected()
    return {
        s: dict(ready=all(config(s).values()), linked=s in linked, redirect=redirect(s))
        for s in services
    }


@router.post("/oauth/{service}/disconnect")
def disconnect(service: str):
    with db(True) as c:
        for table in ("connections", "states"):
            c.execute(
                f"delete from {table} where owner=? and service=?", (uid(), service)
            )
    return {"ok": True}


@router.post("/oauth/{service}/start")
def start(service: str):
    cfg = config(service)
    if not all(cfg.values()):
        raise HTTPException(400, "Configure client ID and secret in backend .env")
    vendor, url, _, scope = services[service]
    state = secrets.token_urlsafe(32)
    params = dict(
        client_id=cfg["client_id"],
        redirect_uri=redirect(service),
        state=state,
        scope=scope,
        response_type="code",
    )
    private = {}
    if vendor != "SLACK":
        verifier = secrets.token_urlsafe(48)
        private["code_verifier"] = verifier
        challenge = (
            base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
            .decode()
            .rstrip("=")
        )
        params.update(code_challenge=challenge, code_challenge_method="S256")
    if vendor == "GOOGLE":
        params.update(access_type="offline", prompt="consent")
    with db(True) as c:
        c.execute(
            "delete from states where expires<? or (owner=? and service=?)",
            (time.time(), uid(), service),
        )
        c.execute(
            "insert into states values(?,?,?,?,?)",
            (state, uid(), service, time.time() + 600, pack(private)),
        )
    return {"url": url + "?" + urlencode(params)}


async def exchange(service, fields):
    try:
        async with httpx.AsyncClient(
            verify=identity._tls, trust_env=False, timeout=15
        ) as client:
            res = await client.post(
                services[service][2],
                data={**config(service), **fields},
                headers={"Accept": "application/json"},
            )
            data = res.json()
            if not res.is_success or not data.get("access_token"):
                raise ValueError()
            return dict(
                token=data["access_token"],
                refresh=data.get("refresh_token", fields.get("refresh_token")),
                expires=(
                    time.time() + int(data["expires_in"])
                    if data.get("expires_in")
                    else None
                ),
            )
    except (httpx.HTTPError, ValueError, TypeError, AttributeError):
        raise ValueError(
            "OAuth exchange failed. Check app settings and reconnect."
        ) from None


@router.post("/oauth/finish")
async def finish(body: dict):
    with db(True) as c:
        row = c.execute(
            "delete from states where id=? and owner=? and expires>? returning *",
            (body.get("state"), uid(), time.time()),
        ).fetchone()
    if not row or not body.get("code"):
        raise HTTPException(400, "Consent expired or cancelled. Connect again.")
    service = row["service"]
    try:
        token = await exchange(
            service,
            dict(
                **unpack(row["data"]),
                code=body["code"],
                grant_type="authorization_code",
                redirect_uri=redirect(service),
            ),
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    with db() as c:
        c.execute(
            "insert or replace into connections values(?,?,?)",
            (uid(), service, pack(token)),
        )
    return {"ok": True}


_locks = {}


async def access(service):
    if not identity.owner.get():
        return None
    async with _locks.setdefault((uid(), service), asyncio.Lock()):
        with db() as c:
            row = c.execute(
                "select data from connections where owner=? and service=?",
                (uid(), service),
            ).fetchone()
        if not row:
            return None
        data = unpack(row[0])
        if data["expires"] and data["expires"] < time.time() + 90:
            if not data["refresh"]:
                raise ValueError("Reconnect this integration")
            data = await exchange(
                service, dict(grant_type="refresh_token", refresh_token=data["refresh"])
            )
            with db() as c:
                if not c.execute(
                    "update connections set data=? where owner=? and service=? and data=?",
                    (pack(data), uid(), service, row[0]),
                ).rowcount:
                    raise ValueError("Connection changed")
        return data["token"]
