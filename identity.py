"""Verify the bearer token with Supabase Auth before selecting a database identity."""

import os
import ssl
import uuid
from contextvars import ContextVar
import httpx
import truststore
from dotenv import load_dotenv
from fastapi import HTTPException

load_dotenv(".env")
load_dotenv(".env.local")
provider_owner = ContextVar("provider_owner", default=False)
owner = ContextVar("relay_owner", default=None)
_tls = truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)


async def verify(header):
    scheme, _, token = (header or "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(401, "Sign in to Relay")
    url = os.getenv("NEXT_PUBLIC_SUPABASE_URL")
    key = os.getenv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY")
    if not url or not key:
        raise HTTPException(503, "Configure Supabase Auth")
    try:
        async with httpx.AsyncClient(
            verify=_tls, trust_env=False, timeout=10
        ) as client:
            response = await client.get(
                url.rstrip("/") + "/auth/v1/user",
                headers={"apikey": key, "Authorization": "Bearer " + token},
            )
        if response.status_code in (401, 403):
            raise HTTPException(401, "Session expired")
        response.raise_for_status()
        user = response.json()
        if not user.get("email_confirmed_at") or user.get("is_anonymous"):
            raise HTTPException(403, "Confirm your email before continuing")
        return uuid.UUID(user["id"]), user["email"]
    except (httpx.HTTPError, KeyError, ValueError) as exc:
        raise HTTPException(503, "Could not verify Supabase session") from exc
