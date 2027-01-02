import asyncio
import os
import unittest
import uuid
from unittest.mock import AsyncMock, patch
import httpx
import api, engine, agent_tools, memory


class Features(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        mock = patch.object(api, "save")
        mock.start()
        self.addCleanup(mock.stop)

    async def test_routing(self):
        w = dict(
            task="Lead",
            nodes=[dict(id=i, data=dict(role="Trigger", name=i)) for i in "abcd"],
            edges=[
                dict(source="a", target="b", data=dict(op="equals", term="LEAD")),
                dict(source="a", target="c", data=dict(op="excludes", term="ea")),
                dict(source="b", target="d"),
                dict(source="c", target="d"),
            ],
        )
        r = await api.start(w)
        await api.jobs[r["id"]]
        self.assertEqual(r["skipped"], ["c"])
        self.assertIn("d", r["outputs"])
        w["edges"].append(dict(source="d", target="a"))
        with self.assertRaises(api.HTTPException):
            await api.start(w)

    async def test_denied(self):
        for name in ("python", "web_search", "clock", "shell"):
            with self.assertRaises(ValueError):
                await agent_tools.invoke({}, name, {})
        with self.assertRaises(ValueError):
            await agent_tools.invoke(
                {"python": True}, "python", {"code": "x", "mount": "/"}
            )

    async def test_retry(self):
        op = AsyncMock(side_effect=httpx.ConnectError("offline"))
        with patch("engine.asyncio.sleep", new_callable=AsyncMock):
            with self.assertRaises(httpx.ConnectError):
                await engine.retry(op, 2, lambda msg: None, AsyncMock())
        self.assertEqual(op.await_count, 3)

    async def test_review(self):
        w = dict(
            task="Example",
            nodes=[
                dict(
                    id="a",
                    data=dict(
                        name="A",
                        role="Agent",
                        model="test",
                        instructions="test",
                        web_search=True,
                    ),
                )
            ],
            edges=[],
        )
        call = dict(
            message=dict(
                content="",
                tool_calls=[
                    dict(function=dict(name="web_search", arguments=dict(query="demo")))
                ],
            )
        )
        with patch(
            "engine.chat", side_effect=[call, dict(message=dict(content="done"))]
        ), patch("agent_tools.invoke", return_value="result") as tool:
            r = await api.start(w)
            await asyncio.sleep(0.05)
            with self.assertRaises(api.HTTPException):
                await api.control(r["id"], "approve", {"ticket": "wrong"})
            tool.assert_not_called()
            await api.control(r["id"], "approve", r["pending"]["a"])
            await api.jobs[r["id"]]
            tool.assert_awaited_once()
            self.assertEqual(r["outputs"]["a"], "done")

    @unittest.skipUnless(os.getenv("TEST_LOCAL"), "requires PostgreSQL and Docker")
    async def test_services(self):
        output = await agent_tools.sandbox("print(42)")
        self.assertEqual(output.strip(), "42")

    @unittest.skipUnless(
        os.getenv("RELAY_TEST_USER_ID"), "requires dedicated test account UUID"
    )
    async def test_private_memory(self):
        import identity, storage

        token = identity.owner.set(uuid.UUID(os.environ["RELAY_TEST_USER_ID"]))
        self.addCleanup(identity.owner.reset, token)
        key = uuid.uuid4()
        memory.recall(key)
        try:
            memory.store(key, {"a": ["one", "two", "three", "four"]})
            self.assertEqual(memory.recall(key), {"a": ["two", "three", "four"]})
            self.assertEqual(memory.recall(uuid.uuid4()), {})
        finally:
            with storage.account() as db:
                db.execute(
                    "delete from relay_accounts.memory where workflow=%s", (key,)
                )

    @unittest.skipUnless(os.getenv("TEST_LOCAL"), "requires Docker")
    async def test_limits(self):
        output = await agent_tools.sandbox(
            "import os,socket;print(os.getuid(),socket.if_nameindex())"
        )
        self.assertIn("65534", output)
        self.assertNotIn("eth0", output)
        with self.assertRaises(ValueError):
            await agent_tools.sandbox("open('/tmp/test','w')")

    @unittest.skipUnless(os.getenv("TEST_SEARCH"), "requires Ollama and Bing")
    async def test_search(self):
        d = dict(
            name="Research",
            role="Agent",
            model="llama3.2:3b",
            instructions="Call web_search once for PostgreSQL documentation. Report the first website.",
            web_search=True,
        )
        w = dict(
            task="Find PostgreSQL documentation.",
            nodes=[dict(id="a", data=d)],
            edges=[],
        )
        r = await api.start(w)
        async with asyncio.timeout(150):
            while r["id"] in api.active:
                if r["waiting"]:
                    req = r["pending"]["a"]
                    self.assertEqual(req["name"], "web_search")
                    self.assertIn(
                        req["args"]["query"].lower(),
                        ["postgresql documentation", "postgresql", "postgresql docs"],
                    )
                    await api.control(r["id"], "approve", req)
                await asyncio.sleep(0.15)
        self.assertEqual(r["status"], "Completed", r["events"])
        self.assertIn("a", r["approved"])
        print(r["outputs"])
