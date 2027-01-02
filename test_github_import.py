import base64
import unittest

import httpx
import github_import as g


class ImportTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.data = b"hello"

        def respond(req):
            self.assertEqual(req.url.host, "api.github.com")
            if "/trees/" in req.url.path:
                entries = [
                    dict(
                        mode="120000" if path == "link.js" else "100644",
                        type="blob",
                        path=path,
                        size=len(self.data),
                        sha="abc",
                    )
                    for path in [
                        "src/App.tsx",
                        "../escape.js",
                        "link.js",
                        "node_modules/a.js",
                        "credentials.json",
                        "photo.png",
                    ]
                ]
                return httpx.Response(200, json=dict(sha="pinned", tree=entries))
            self.assertEqual(req.url.path, "/repos/org/repo/git/blobs/abc")
            return httpx.Response(
                200,
                json=dict(
                    encoding="base64", content=base64.b64encode(self.data).decode()
                ),
            )

        self.client = httpx.AsyncClient(transport=httpx.MockTransport(respond))
        self.addAsyncCleanup(self.client.aclose)

    async def test_selection(self):
        tree = await g.import_files(
            self.client, "https://github.com/org/repo.git", "HEAD", None
        )
        self.assertEqual(tree["items"], [dict(path="src/App.tsx", size=5)])
        result = await g.import_files(
            self.client, "org/repo", tree["ref"], ["src/App.tsx"]
        )
        self.assertEqual(result, {"files": {"src/App.tsx": "hello"}})

    async def test_invalid_request(self):
        for repo, ref, paths in [
            ("https://other.invalid/org/repo", "main", None),
            ("org/repo", "../bad", None),
            ("org/repo", "HEAD", ["link.js"]),
            ("org/repo", "HEAD", ["src/App.tsx"] * 2),
        ]:
            with self.assertRaises(ValueError):
                await g.import_files(self.client, repo, ref, paths)

    async def test_bad_content(self):
        for self.data in [bytes([255]), b"x" * 16385]:
            with self.assertRaises(ValueError):
                await g.import_files(self.client, "org/repo", "HEAD", ["src/App.tsx"])
