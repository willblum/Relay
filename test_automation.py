import asyncio, os, uuid, tempfile, time, unittest
from unittest.mock import patch, AsyncMock
from urllib.parse import urlsplit, parse_qs
import httpx
import api, automation, identity, runtime_db, worker, connections, actions


class AutomationTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.enterContext(
            patch.dict(
                os.environ,
                RELAY_RUNTIME_DIR=tmp.name,
                RELAY_GOOGLE_CLIENT_ID="fixture",
                RELAY_GOOGLE_CLIENT_SECRET="test",
            )
        )
        self.enterContext(patch.object(worker, "verified_owner", return_value=True))
        self.addCleanup(identity.owner.reset, identity.owner.set(uuid.uuid4()))
        runtime_db.init()
        self.key = uuid.uuid4()
        self.w = dict(
            memoryId=str(self.key),
            task="hello",
            nodes=[dict(id="1", data=dict(name="Start", role="Trigger"))],
            edges=[],
        )

    def add(self, role, **params):
        i = len(self.w["nodes"])
        self.w["nodes"].append(
            dict(id=str(i + 1), data=dict(role=role, name=role, **params))
        )
        self.w["edges"].append(dict(source=str(i), target=str(i + 1)))

    def latest(self):
        return automation.history([])[0]

    async def test_dispatch(self):
        self.add("Transform", value="Good {{input}}")
        self.add("Human approval")
        self.add("If / Else", value="hello")
        job = automation.enqueue(self.w)
        self.assertEqual(self.latest()["status"], "Queued")
        with self.assertRaises(api.HTTPException):
            automation.enqueue(self.w)
        row = worker.claim(1)[0]
        self.assertFalse(worker.claim(1))
        task = asyncio.create_task(worker.work(row))
        async with asyncio.timeout(5):
            while self.latest()["status"] != "Approval":
                await asyncio.sleep(0.02)
            req = self.latest()["pending"]["3"]
            self.assertEqual(req["args"]["input"], "Good hello")
            with self.assertRaises(api.HTTPException):
                automation.command(job["id"], "approve", {})
            automation.command(job["id"], "approve", req)
            await task
        self.assertEqual(self.latest()["outputs"]["4"], "true")
        self.assertEqual(self.latest()["status"], "Completed")
        with patch.object(worker.storage, "save_run") as save:
            worker.flush()
            save.assert_called_once()
        self.assertFalse(automation.history([]))

    async def test_schedule(self):
        automation.publish(self.key, dict(kind="interval", minutes=2, workflow=self.w))
        now = time.time() + 401
        automation.schedule(now)
        self.assertEqual(self.latest()["source"], "interval")
        self.assertGreater(automation.settings(self.key)["trigger"]["due"], now)
        worker.claim(1)
        worker.recover()
        self.assertEqual(self.latest()["status"], "Interrupted")
        automation.publish(self.key, dict(kind="off"))
        self.assertIsNone(automation.settings(self.key)["trigger"])

    async def test_upload(self):
        automation.publish(self.key, dict(kind="upload", workflow=self.w))
        result = automation.uploaded(self.key, {"name": "report.pdf"})
        self.assertEqual(result["run"], self.latest()["id"])
        self.assertIn("report.pdf", self.latest()["workflow"]["task"])

    async def test_webhook(self):
        key = automation.publish(self.key, dict(kind="webhook", workflow=self.w))[
            "secret"
        ]
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=api.app), base_url="http://testserver"
        ) as c:
            self.assertEqual((await c.post("/hooks", json={})).status_code, 401)
            r = await c.post(
                "/hooks",
                json={"event": "lead"},
                headers={"Authorization": "Bearer " + key},
            )
            self.assertEqual(r.status_code, 200)
            self.assertEqual(self.latest()["id"], r.json()["id"])
            self.assertIn("lead", self.latest()["workflow"]["task"])
            self.assertNotIn(key, str(self.latest()))
            identity.owner.set(uuid.uuid4())
            self.assertFalse(automation.history([]))
            with self.assertRaises(api.HTTPException):
                automation.command(r.json()["id"], "stop", {})

    async def test_oauth(self):
        key = "gmail_search"
        params = parse_qs(urlsplit(connections.start(key)["url"]).query)
        self.assertIn("code_challenge", params)
        body = dict(code="example", state=params["state"][0])
        other = identity.owner.set(uuid.uuid4())
        with self.assertRaises(api.HTTPException):
            await connections.finish(body)
        identity.owner.reset(other)
        with patch.object(
            connections,
            "exchange",
            AsyncMock(
                side_effect=[
                    dict(token="old", expires=1, refresh="refresh"),
                    dict(token="new", expires=None),
                ]
            ),
        ):
            await connections.finish(body)
            self.assertEqual(await connections.access(key), "new")
            with self.assertRaises(api.HTTPException):
                await connections.finish(body)
        connections.disconnect(key)
        self.assertIsNone(await connections.access(key))

    async def test_nodes(self):
        async def call(role, value, text, **args):
            return await actions.run(
                dict(role=role, value=value, **args),
                self.w,
                [text],
                AsyncMock(),
                AsyncMock(),
                None,
            )

        self.assertEqual(
            await call("Loop", "item {{input}}", "[1,2]"), '["item 1", "item 2"]'
        )
        self.assertEqual(await call("Switch", "x\ny", "Y"), "y")
        self.assertEqual(await call("Merge", "", "hi"), '["hi"]')
        await call("Database", "lead", "test", operation="write")
        self.assertEqual(await call("Database", "lead", "", operation="read"), "test")
        with self.assertRaises(ValueError):
            actions.validate(
                dict(role="HTTP request", value="http://localhost"), self.w
            )
        with patch.object(actions.agent_tools, "sandbox", AsyncMock(return_value="ok")):
            self.assertEqual(await call("Python", "print(inputs)", "text"), "ok")

    async def test_inbox_poll(self):
        with patch.object(connections, "connected", return_value={"gmail_search"}):
            automation.publish(self.key, dict(kind="gmail_search", workflow=self.w))
        with runtime_db.db() as c:
            row = c.execute("select * from triggers").fetchone()
        with patch.object(automation, "changes", AsyncMock(return_value=["m1"])):
            await automation.poll(row, time.time())
        self.assertEqual(self.latest()["source"], "gmail_search")
        self.assertIn("m1", self.latest()["workflow"]["task"])

    async def test_subworkflow(self):
        child = dict(
            memoryId=str(uuid.uuid4()),
            task="summary",
            nodes=[dict(id="x", data=dict(role="Trigger", name="Start"))],
            edges=[],
        )
        self.add("Subworkflow", value=child["memoryId"])
        job = automation.enqueue(self.w)
        with patch.object(worker.storage, "drafts", return_value=[child]):
            async with asyncio.timeout(5):
                task = asyncio.create_task(worker.work(worker.claim(1)[0]))
                while self.latest()["status"] != "Approval":
                    await asyncio.sleep(0.03)
                automation.command(job["id"], "approve", self.latest()["pending"]["2"])
                await task
        self.assertIn("hello", self.latest()["outputs"]["2"])

    async def test_pause_and_stop(self):
        self.add("Delay", seconds=10)
        job = automation.enqueue(self.w)
        task = asyncio.create_task(worker.work(worker.claim(1)[0]))
        async with asyncio.timeout(5):
            for action, state in [
                ("pause", "Running"),
                ("resume", "Paused"),
                ("stop", "Running"),
            ]:
                while self.latest()["status"] != state:
                    await asyncio.sleep(0.02)
                automation.command(job["id"], action, {})
            await task
        self.assertEqual(self.latest()["status"], "Stopped")
