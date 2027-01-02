import json, os, unittest
from unittest.mock import AsyncMock, patch
import devbox, workspace

FILES = {
    "relay.json": '{"frontend":["node","server.js"],"backend":["python","-m","http.server","8000"]}',
    "package.json": '{"dependencies":{"is-number":"7.0.0"}}',
    "requirements.txt": "idna==3.10",
    "server.js": "require('http').createServer((q,r)=>r.end(require('is-number')(2)?'yes':'no')).listen(3000)",
}


class Development(unittest.IsolatedAsyncioTestCase):
    def test_inputs(self):
        for key, value in [
            ("relay.json", '{"frontend":["sh","x"]}'),
            ("package.json", '{"dependencies":{"foo":"file:./x"}}'),
            ("requirements.txt", "--index-url https://invalid"),
            ("node_modules/test.js", "bad"),
        ]:
            with self.assertRaises(ValueError):
                devbox.plan({**FILES, key: value})

    async def test_grant(self):
        review = AsyncMock()
        args = {"code": "assert True"}
        with patch.object(devbox, "run", return_value={"app": {"passed": True}}) as run:
            for agent in [
                {"workspace": "develop"},
                {"workspace": "write", "devContainer": True},
            ]:
                with self.assertRaises(ValueError):
                    await workspace.invoke(agent, {}, "test_app", args, review)
            review.assert_not_awaited()
            review.side_effect = PermissionError
            with self.assertRaises(PermissionError):
                await workspace.invoke(
                    {"workspace": "test", "devContainer": True},
                    {"files": FILES},
                    "test_app",
                    args,
                    review,
                )
            run.assert_not_awaited()
            review.assert_awaited_once_with("test_app", dict(files=FILES, **args))

    async def test_disconnect_required(self):
        async def fake(*args, **kwargs):
            self.assertNotIn(b"server.js", kwargs.get("data", b""))
            if args[0] == "network":
                raise ValueError("disconnect failed")

        with patch.object(devbox, "docker", side_effect=fake) as docker:
            with self.assertRaisesRegex(ValueError, "disconnect failed"):
                await devbox.run(FILES, {"frontend": "assert True"})
            self.assertEqual(docker.await_args.args[0], "rm")

    @unittest.skipUnless(os.getenv("TEST_DEVBOX"), "Docker and package registries")
    async def test_http(self):
        checks = {
            "frontend": """from urllib.request import urlopen
assert urlopen('http://127.0.0.1:3000').read()==b'yes'
assert set(__import__('os').listdir('/sys/class/net'))=={'lo'}""",
            "backend": """import idna
from urllib.request import urlopen
assert urlopen('http://127.0.0.1:8000').status==200
assert False, 'retry backend'""",
        }
        results = await devbox.run(FILES, checks)
        self.assertTrue(results["frontend"]["passed"], results)
        self.assertFalse(results["backend"]["passed"])
        self.assertIn("retry backend", results["backend"]["message"])
