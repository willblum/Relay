import base64
import io
import json
import os
import unittest
import uuid
from unittest.mock import patch
import httpx
from docx import Document
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, NameObject
import agent_tools, knowledge, integrations


class Documents(unittest.TestCase):
    def test_extract(self):
        doc = Document()
        doc.add_paragraph("Refund window")
        doc.add_table(rows=1, cols=1).cell(0, 0).text = "30 days"
        data = io.BytesIO()
        doc.save(data)
        self.assertIn(
            "30 days", knowledge.extract("policy.docx", data.getvalue())[0][1]
        )
        pdf = PdfWriter()
        page = pdf.add_blank_page(width=400, height=400)
        from pypdf.generic import DictionaryObject

        font = DictionaryObject(
            {
                NameObject("/Type"): NameObject("/Font"),
                NameObject("/Subtype"): NameObject("/Type1"),
                NameObject("/BaseFont"): NameObject("/Helvetica"),
            }
        )
        page[NameObject("/Resources")] = DictionaryObject(
            {
                NameObject("/Font"): DictionaryObject(
                    {NameObject("/F1"): pdf._add_object(font)}
                )
            }
        )
        stream = DecodedStreamObject()
        stream.set_data(b"BT /F1 12 Tf 10 50 Td (Example refund) Tj ET")
        page[NameObject("/Contents")] = pdf._add_object(stream)
        data = io.BytesIO()
        pdf.write(data)
        self.assertEqual(
            knowledge.extract("policy.pdf", data.getvalue()), [(1, "Example refund")]
        )
        with self.assertRaises(ValueError):
            knowledge.extract("invalid.txt", b" ")
        with self.assertRaises(ValueError):
            knowledge.extract("invalid.exe", b"x")
        self.assertGreater(len(knowledge.extract("test.md", b"policy " * 200)), 1)

    @unittest.skipUnless(
        os.getenv("RELAY_TEST_USER_ID"), "requires PostgreSQL and Ollama all-minilm"
    )
    def test_scope(self):
        import identity

        token = identity.owner.set(uuid.UUID(os.environ["RELAY_TEST_USER_ID"]))
        self.addCleanup(identity.owner.reset, token)
        workflow = uuid.uuid4()
        doc = knowledge.upload(
            workflow,
            knowledge.Upload(
                name="leave.txt",
                content=base64.b64encode(b"Annual vacation allowance is 19 days."),
            ),
        )
        try:
            hits = knowledge.retrieve(workflow, [doc["id"]], "vacation allowance")
            self.assertIn("19", hits[0]["text"])
            with self.assertRaises(ValueError):
                knowledge.retrieve(uuid.uuid4(), [doc["id"]], "vacation")
        finally:
            knowledge.remove(workflow, uuid.UUID(doc["id"]))
        self.assertEqual(knowledge.listing(workflow), [])


class Integrations(unittest.IsolatedAsyncioTestCase):
    async def test_credentials_and_permissions(self):
        with self.assertRaises(ValueError):
            await agent_tools.invoke({}, "gmail_search", {"query": "from:example"})
        with self.assertRaises(ValueError):
            await agent_tools.invoke(
                {"github_issues": True}, "github_issues", {"repository": "a/../b"}
            )

        def response(req):
            self.assertEqual(req.method, "GET")
            if req.url.host == "gmail.googleapis.com":
                self.assertEqual(req.headers["authorization"], "Bearer gmail-test")
                if req.url.path.endswith("/messages"):
                    self.assertEqual(req.url.params["q"], "from:example")
                    return httpx.Response(200, json={"messages": [{"id": "abc"}]})
                return httpx.Response(200, json={"id": "abc", "snippet": "invoice"})
            self.assertEqual(req.url.host, "slack.com")
            self.assertEqual(req.headers["authorization"], "Bearer slack-test")
            return httpx.Response(
                200, json={"ok": True, "messages": [{"text": "hello"}]}
            )

        original = httpx.AsyncClient
        with patch.dict(
            os.environ, RELAY_GMAIL_TOKEN="gmail-test", RELAY_SLACK_TOKEN="slack-test"
        ), patch.object(
            httpx,
            "AsyncClient",
            side_effect=lambda **kw: original(
                transport=httpx.MockTransport(response), **kw
            ),
        ):
            gmail = await integrations.read("gmail_search", {"query": "from:example"})
            self.assertEqual(json.loads(gmail)[0]["snippet"], "invoice")
            slack = await integrations.read("slack_history", {"channel": "C123456"})
            self.assertEqual(json.loads(slack)[0]["text"], "hello")
