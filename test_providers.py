import json
import unittest
import uuid
import os
from unittest.mock import patch, AsyncMock
import httpx
import api, identity, providers, engine


class Providers(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.uid = uuid.uuid4()
        tok = identity.owner.set(self.uid)
        self.addCleanup(identity.owner.reset, tok)

    def test_key_scope(self):
        with patch.dict(os.environ, {}, clear=True), patch.object(
            providers,
            "dotenv_values",
            return_value={
                "OPENAI_API_KEY": "private",
                "GEMINI_API_KEY_" + self.uid.hex: "mine",
            },
        ):
            self.assertIsNone(providers.key_for("openai"))
            self.assertEqual(providers.key_for("gemini"), "mine")
            token = identity.provider_owner.set(True)
            try:
                self.assertEqual(providers.key_for("openai"), "private")
            finally:
                identity.provider_owner.reset(token)

    async def test_preflight(self):
        with patch.object(providers, "key_for", return_value=None):
            for provider in (*providers.CLOUD, "invalid"):
                with self.assertRaises(api.HTTPException) as error:
                    await api.start(
                        dict(
                            task="test",
                            nodes=[
                                dict(
                                    id="a",
                                    data=dict(
                                        name="X",
                                        role="Agent",
                                        provider=provider,
                                        model="sample",
                                    ),
                                )
                            ],
                            edges=[],
                        )
                    )
                self.assertEqual(error.exception.status_code, 400)
            self.assertFalse(api.active)

    async def test_tool_round_trip(self):
        real = httpx.AsyncClient
        for name in providers.CLOUD:
            with self.subTest(provider=name):
                calls = []

                def reply(req):
                    data = json.loads(req.content)
                    calls.append(data)
                    self.assertEqual(str(req.url), providers.CLOUD[name][2])
                    self.assertNotIn("test-secret", req.content.decode())
                    second = len(calls) > 1
                    if name == "anthropic":
                        self.assertEqual(req.headers["x-api-key"], "test-secret")
                        if second:
                            self.assertEqual(
                                data["messages"][-1]["content"][0]["tool_use_id"], "abc"
                            )
                            blocks = [dict(type="text", text="ok")]
                        else:
                            self.assertIn("input_schema", data["tools"][0])
                            blocks = [
                                dict(type="tool_use", id="abc", name="clock", input={})
                            ]
                        return httpx.Response(
                            200,
                            json=dict(
                                content=blocks,
                                usage=dict(input_tokens=3, output_tokens=4),
                            ),
                        )
                    self.assertEqual(req.headers["authorization"], "Bearer test-secret")
                    msg = dict(role="assistant", content="ok" if second else None)
                    if not second:
                        msg["tool_calls"] = [
                            dict(
                                id="abc",
                                type="function",
                                function=dict(name="clock", arguments="{}"),
                                extra_content={
                                    "google": {"thought_signature": "example"}
                                },
                            )
                        ]
                    else:
                        self.assertEqual(data["messages"][-1]["tool_call_id"], "abc")
                        self.assertEqual(
                            data["messages"][-2]["tool_calls"][0]["extra_content"][
                                "google"
                            ]["thought_signature"],
                            "example",
                        )
                    return httpx.Response(
                        200,
                        json=dict(
                            choices=[dict(message=msg)],
                            usage=dict(prompt_tokens=3, completion_tokens=4),
                        ),
                    )

                run = {"tokens": 0}
                with patch.object(
                    providers, "key_for", return_value="test-secret"
                ), patch.object(
                    httpx,
                    "AsyncClient",
                    side_effect=lambda **kw: real(
                        transport=httpx.MockTransport(reply), **kw
                    ),
                ):
                    result = await engine.generate(
                        dict(
                            provider=name,
                            model="model",
                            instructions="test",
                            clock=True,
                        ),
                        "prompt",
                        run,
                        lambda msg: None,
                        AsyncMock(),
                        AsyncMock(),
                    )
                self.assertEqual(result, "ok")
                self.assertEqual(run["tokens"], 14)
                self.assertEqual(
                    run["usage"][name + " / model"], {"input": 6, "output": 8}
                )

    async def test_mixed_workflow(self):
        w = dict(
            task="test",
            nodes=[
                dict(
                    id=i,
                    data=dict(
                        name=i,
                        role="Agent",
                        model="test",
                        provider=i,
                        instructions="summarize",
                    ),
                )
                for i in ("openai", "anthropic")
            ],
            edges=[dict(source="openai", target="anthropic")],
        )

        async def chat(d, messages, tools):
            if d["provider"] == "anthropic":
                self.assertIn("openai output", messages[1]["content"])
            return dict(message=dict(content=d["provider"] + " output"), eval_count=5)

        with patch.object(api, "save"), patch.object(
            providers, "key_for", return_value="test"
        ), patch.object(engine, "chat", chat):
            run = await api.start(w)
            await api.jobs[run["id"]]
            self.assertEqual(run["status"], "Completed")
            self.assertEqual(len(run["usage"]), 2)
