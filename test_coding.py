import asyncio, unittest, os, json, io, zipfile
from unittest.mock import AsyncMock, patch
import api, plugins, engine, workspace
from test_feedback import workflow


class Coding(unittest.IsolatedAsyncioTestCase):
    async def test_permissions(self):
        approval = AsyncMock()
        for path in [
            "../escape",
            "frontend/../escape",
            "C:/test",
            "/root",
            "frontend\\oops",
            "backend/app.py",
            "frontend/.env",
            "frontend/NUL.txt",
        ]:
            with self.assertRaises(ValueError):
                await workspace.invoke(
                    dict(workspace="write", folder="frontend"),
                    {},
                    "write_file",
                    dict(path=path, content="bad"),
                    approval,
                )
        for tool in workspace.TOOLS:
            with self.assertRaises(ValueError):
                await workspace.invoke({}, {}, tool, {}, approval)
        with self.assertRaises(ValueError):
            await workspace.invoke(
                dict(workspace="read"), {}, "write_file", {}, approval
            )
        approval.assert_not_awaited()
        w = workflow()
        w["files"] = {"hello.py": "hello"}
        first = api.prepare(w)
        second = api.prepare(w)
        await workspace.invoke(
            dict(workspace="write"),
            first,
            "write_file",
            dict(path="hello.py", content="changed"),
            approval,
        )
        self.assertEqual(second["files"], w["files"])
        with patch.object(workspace.storage, "history", return_value=[]), patch.object(
            workspace.automation, "history", return_value=[first]
        ):
            with self.assertRaises(api.HTTPException):
                workspace.download(second["id"])
            with zipfile.ZipFile(io.BytesIO(workspace.download(first["id"]).body)) as z:
                self.assertEqual(z.read("hello.py"), b"changed")

    @unittest.skipUnless(os.getenv("TEST_LOCAL"), "Docker required")
    async def test_mcp(self):
        server = (await plugins.session("inspector"))[0]
        alias = server["alias"]
        approval = AsyncMock()

        async def chat(d, messages, tools):
            self.assertEqual(tools[0]["function"]["name"], alias)
            if len(messages) == 2:
                return {
                    "message": {
                        "tool_calls": [
                            {
                                "function": {
                                    "name": alias,
                                    "arguments": {"source": "a=1\\n# TODO"},
                                }
                            }
                        ]
                    }
                }
            return {"message": {"content": messages[-1]["content"]}}

        d = dict(model="test", instructions="check", plugins=[alias])
        with patch.object(engine, "chat", chat):
            result = await engine.generate(
                d, "inspect", dict(tokens=0), lambda msg: None, AsyncMock(), approval
            )
        self.assertTrue(json.loads(result)["todos"])
        approval.assert_awaited_once()
        with self.assertRaises(ValueError):
            await plugins.invoke(server, {"bad": 1}, approval)
        self.assertEqual(await plugins.resolve({}), {})

    @unittest.skipUnless(os.getenv("TEST_LOCAL"), "Docker required")
    async def test_repair(self):
        w = workflow()
        ui, backend, review, qa = [n["data"] for n in w["nodes"]]
        ui.update(workspace="write", folder="frontend")
        backend.update(workspace="write", folder="backend", outputFile="backend/app.py")
        qa.update(
            fileTests=True,
            frontendTest="assert '<button' in open('frontend/index.html').read(), 'Use a button'",
            backendTest="from backend.app import save\nassert save() is True",
        )

        async def chat(d, messages, tools):
            if d is ui and len(messages) == 2:
                if r["attempts"]["ui"] == 2:
                    self.assertIn("Use a button", messages[1]["content"])
                html = "<div/>" if r["attempts"]["ui"] == 1 else "<button>Save</button>"
                return dict(
                    message=dict(
                        tool_calls=[
                            dict(
                                function=dict(
                                    name="write_file",
                                    arguments=dict(
                                        path="frontend/index.html", content=html
                                    ),
                                )
                            )
                        ]
                    )
                )
            return dict(
                message=dict(
                    content="def save(): return True" if d is backend else "done"
                )
            )

        with patch.object(api, "save"), patch.object(engine, "chat", chat):
            r = await api.start(w)
            async with asyncio.timeout(65):
                while r["id"] in api.active:
                    if r["waiting"]:
                        await api.control(
                            r["id"], "approve", r["pending"][r["waiting"][0]]
                        )
                    await asyncio.sleep(0.05)
        self.assertEqual(r["status"], "Completed", r["events"][-1])
        self.assertFalse(r["rounds"]["gate"][0]["frontend"]["passed"])
        self.assertTrue(r["rounds"]["gate"][1]["frontend"]["passed"])
        self.assertEqual(r["attempts"], dict(ui=2, api=1, gate=2, review=1))
        self.assertIn("<button>", r["files"]["frontend/index.html"])
        self.assertFalse((await workspace.test({}, "raise SystemExit(0)"))["passed"])

    @unittest.skipUnless(os.getenv("TEST_CODING_OLLAMA"), "live local coding")
    async def test_live_coding(self):
        w = dict(
            task="Create a one line HTML Save button. Output only <button>Save</button>. No explanations.",
            nodes=[
                dict(
                    id="ui",
                    data=dict(
                        name="UI",
                        role="Agent",
                        instructions="Write raw HTML only. No tool calls needed.",
                        model="llama3.2:3b",
                        workspace="write",
                        folder="frontend",
                        outputFile="frontend/index.html",
                    ),
                ),
                dict(
                    id="test",
                    data=dict(
                        name="QA",
                        role="Tests",
                        fileTests=True,
                        frontend="ui",
                        frontendTest="html=open('frontend/index.html').read()\nassert '<button' in html and 'Save' in html, 'Use an HTML Save button'",
                    ),
                ),
            ],
            edges=[dict(source="ui", target="test")],
        )
        with patch.object(api, "save"):
            r = await api.start(w)
            async with asyncio.timeout(100):
                while r["id"] in api.active:
                    if r["waiting"]:
                        req = r["pending"][r["waiting"][0]]
                        self.assertIn(
                            req["name"], ["write_file", "read_file", "run_tests"]
                        )
                        if req["name"] == "run_tests":
                            self.assertIn("suites", req["args"])
                        await api.control(r["id"], "approve", req)
                    await asyncio.sleep(0.1)
        self.assertEqual(r["status"], "Completed", r["events"][-1])
        print("Ollama coding", r["files"], r["rounds"])
