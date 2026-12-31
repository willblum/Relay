import asyncio
import json
import os
import unittest
from unittest.mock import patch

import api
import feedback


def workflow():
    gate = dict(
        role="Tests",
        name="QA",
        frontend="ui",
        backend="api",
        frontendTest="assert frontend == 'ok', 'fix markup'",
        backendTest="assert backend == 'ok', 'fix response'",
        maxFixes=2,
    )
    nodes = [
        dict(id=i, data=dict(name=i, role="Agent", model="test", instructions=i))
        for i in ("ui", "api", "review")
    ]
    nodes.append(dict(id="gate", data=gate))
    return dict(
        task="example",
        nodes=nodes,
        edges=[
            dict(source=a, target=b)
            for a, b in (("ui", "gate"), ("api", "gate"), ("gate", "review"))
        ],
    )


class Feedback(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        save = patch.object(api, "save")
        save.start()
        self.addCleanup(save.stop)

    async def exercise(self, broken, stuck=False, use_docker=False):
        w = workflow()
        prompts = {}

        async def generate(d, prompt, *args):
            name = d["name"]
            prompts.setdefault(name, []).append(prompt)
            if name in broken and (len(prompts[name]) == 1 or stuck):
                return "old " + name
            return "ok"

        async def fake_sandbox(code):
            # Stub only the isolated process boundary. Never execute model code in tests.
            side = "frontend" if "'frontend', 'exec'" in code else "backend"
            invalid = ("old ui" if side == "frontend" else "old api") in code
            return json.dumps(
                dict(
                    passed=not invalid,
                    message="fix markup" if side == "frontend" else "fix response",
                )
            )

        if not use_docker:
            docker = patch.object(feedback.agent_tools, "sandbox", fake_sandbox)
            docker.start()
            self.addCleanup(docker.stop)
        with patch.object(api.engine, "generate", generate):
            r = await api.start(w)
            task = api.jobs[r["id"]]
            tickets = set()
            async with asyncio.timeout(100):
                while not task.done():
                    if r["waiting"]:
                        req = r["pending"]["gate"]
                        self.assertEqual(req["name"], "tests")
                        self.assertNotIn(req["ticket"], tickets)
                        tickets.add(req["ticket"])
                        await api.control(r["id"], "approve", req)
                    await asyncio.sleep(0.03)
            await task
        self.assertEqual(len(tickets), len(r["rounds"]["gate"]))
        return r, prompts

    async def test_backend_only(self):
        r, p = await self.exercise({"api"})
        self.assertEqual(r["attempts"], dict(ui=1, api=2, gate=2, review=1))
        self.assertIn("old api", p["api"][1])
        self.assertIn("fix response", p["api"][1])
        self.assertNotIn("old api", p["review"][0])
        self.assertTrue(all(v["passed"] for v in r["rounds"]["gate"][-1].values()))

    async def test_both(self):
        r, p = await self.exercise({"ui", "api"})
        self.assertEqual(r["status"], "Completed")
        self.assertEqual(r["attempts"], dict(ui=2, api=2, gate=2, review=1))
        self.assertIn("fix markup", p["ui"][1])
        self.assertNotIn("fix response", p["ui"][1])

    async def test_limit(self):
        r, p = await self.exercise({"ui"}, True)
        self.assertEqual(r["status"], "Needs review")
        self.assertEqual(r["attempts"], dict(ui=3, api=1, gate=3))
        self.assertNotIn("review", p)
        self.assertNotIn("gate", r["outputs"])

    async def test_invalid_configs(self):
        for change in (
            dict(maxFixes=6),
            dict(frontend="api"),
            dict(backendTest="print(1)"),
        ):
            w = workflow()
            w["nodes"][-1]["data"].update(change)
            with self.assertRaises(api.HTTPException):
                await api.start(w)
        w = workflow()
        w["edges"].append(dict(source="ui", target="review"))
        with self.assertRaises(api.HTTPException):
            await api.start(w)

    @unittest.skipUnless(os.getenv("TEST_LOCAL"), "requires Docker")
    async def test_actual_backend_checks(self):
        r, p = await self.exercise({"api"}, use_docker=True)
        self.assertEqual(r["status"], "Completed", r["events"])
        self.assertEqual(r["attempts"], dict(ui=1, api=2, gate=2, review=1))
        self.assertIn("fix response", p["api"][1])
