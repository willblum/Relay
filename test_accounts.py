"""Integration test against disposable GoTrue/Postgres only. Never signs up users on hosted projects."""

import asyncio
import os
import secrets
import uuid
import unittest
import base64
from unittest.mock import patch
import httpx
import api, identity, memory, storage, knowledge


class Accounts(unittest.IsolatedAsyncioTestCase):
    async def test_unauthorized(self):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=api.app), base_url="http://testserver"
        ) as c:
            for path in (
                "/drafts",
                "/runs",
                "/integrations",
                "/knowledge/" + str(uuid.uuid4()),
            ):
                self.assertEqual((await c.get(path)).status_code, 401)

    @unittest.skipUnless(
        os.getenv("RELAY_TEST_ACCOUNTS"),
        "requires isolated local GoTrue and migrated test DB",
    )
    async def test_two_users(self):
        url = "http://127.0.0.1:55477"
        clients = []
        users = []
        real = httpx.AsyncClient

        class GoTrueClient(real):
            async def get(self, path, **kwargs):
                return await super().get(
                    path.replace("/auth/v1/user", "/user"), **kwargs
                )

        with patch.dict(
            os.environ,
            RELAY_DATABASE_URL="postgresql://postgres@127.0.0.1:55476/postgres",
            NEXT_PUBLIC_SUPABASE_URL=url,
            NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="test",
            RELAY_LEGACY_OWNER_EMAIL="",
        ), patch.object(storage, "_connection", None):
            async with real(base_url=url) as auth:
                for i in range(2):
                    creds = dict(
                        email=uuid.uuid4().hex + "@example.org",
                        password=secrets.token_hex(16),
                    )
                    res = await auth.post("/signup", json=creds)
                    res.raise_for_status()
                    login = await auth.post("/token?grant_type=password", json=creds)
                    login.raise_for_status()
                    users.append(login.json()["user"]["id"])
                    clients.append(
                        real(
                            base_url="http://testserver",
                            transport=httpx.ASGITransport(app=api.app),
                            headers={
                                "Authorization": "Bearer "
                                + login.json()["access_token"]
                            },
                        )
                    )
            a, b = clients
            for client in clients:
                self.addAsyncCleanup(client.aclose)
            with patch.object(identity.httpx, "AsyncClient", GoTrueClient):
                key = str(uuid.uuid4())
                for client, label in [(a, "one"), (b, "two")]:
                    r = await client.post(
                        "/drafts/" + key,
                        json={
                            "name": label,
                            "memoryId": key,
                            "nodes": [{"data": {"name": label}}],
                        },
                    )
                    self.assertEqual(r.status_code, 200)
                self.assertEqual((await a.get("/drafts")).json()[0]["name"], "one")
                self.assertEqual((await b.get("/drafts")).json()[0]["name"], "two")
                with patch.object(
                    knowledge, "embed", lambda texts: [[1.0, 0.0] for _ in texts]
                ):
                    path = "/knowledge/" + key
                    doc = (
                        await a.post(
                            path,
                            json=dict(
                                name="private.txt",
                                content=base64.b64encode(b"private").decode(),
                            ),
                        )
                    ).json()
                    self.assertEqual((await b.get(path)).json(), [])
                    await b.post(path + "/" + doc["id"] + "/remove", json={})
                    self.assertEqual(len((await a.get(path)).json()), 1)
                    for uid in users:
                        token = identity.owner.set(uuid.UUID(uid))
                        try:
                            memory.store(key, {"agent": [uid]})
                            if uid == users[1]:
                                with self.assertRaises(ValueError):
                                    knowledge.retrieve(key, [doc["id"]], "private")
                        finally:
                            identity.owner.reset(token)
                    token = identity.owner.set(uuid.UUID(users[0]))
                    try:
                        self.assertEqual(memory.recall(key), {"agent": [users[0]]})
                    finally:
                        identity.owner.reset(token)
                run = (
                    await a.post(
                        "/runs",
                        json=dict(
                            task="private",
                            edges=[],
                            nodes=[
                                dict(
                                    id="a",
                                    data=dict(role="Trigger", name="A", approval=True),
                                )
                            ],
                        ),
                    )
                ).json()
                await asyncio.sleep(0.1)
                self.assertEqual((await b.get("/runs")).json(), [])
                self.assertEqual(
                    (await b.post("/runs/" + run["id"] + "/stop", json={})).status_code,
                    409,
                )
                self.assertEqual(
                    (await a.post("/runs/" + run["id"] + "/stop", json={})).status_code,
                    200,
                )
                await asyncio.sleep(0.1)
                self.assertEqual((await a.get("/runs")).json()[0]["status"], "Stopped")
                storage._connection.close()
