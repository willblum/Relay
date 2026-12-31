import asyncio
import os
import sqlite3
import unittest
import api


class Engine(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.original = api.db
        api.db = sqlite3.connect(":memory:")
        api.db.execute("create table runs(id text primary key, data text)")

    def tearDown(self):
        api.db.close()
        api.db = self.original

    async def check(self, model):
        workflow = dict(
            task="Return the word READY.",
            edges=[],
            nodes=[
                dict(
                    id="a",
                    data=dict(
                        name="Test",
                        role="Agent",
                        model=model,
                        instructions="Respond in one word.",
                        approval=True,
                    ),
                )
            ],
        )
        r = await api.start(workflow)
        await asyncio.sleep(0.2)
        self.assertEqual(r["status"], "Approval")
        await api.control(r["id"], "approve", r["pending"]["a"])
        await api.control(r["id"], "pause")
        await asyncio.sleep(0.3)
        self.assertFalse(r["outputs"])
        await api.control(r["id"], "resume")
        while r["id"] in api.active:
            await asyncio.sleep(0.2)
        self.assertEqual(r["status"], "Completed", r["events"])
        self.assertTrue(r["outputs"]["a"])
        return r

    async def test_controls(self):
        await self.check("Simulation")

    @unittest.skipUnless(os.getenv("TEST_OLLAMA"), "requires Ollama")
    async def test_local(self):
        r = await self.check("llama3.2:3b")
        print(r["outputs"], r["tokens"])
        self.assertGreater(r["tokens"], 0)
