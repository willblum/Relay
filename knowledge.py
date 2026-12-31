"""Local document extraction and retrieval for a single-user workspace."""

import base64
import io
import re
import uuid
import zipfile
import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from docx import Document
from pypdf import PdfReader
import memory

router = APIRouter(prefix="/knowledge")
LIMIT = 5 * 1024 * 1024


class Upload(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    content: str = Field(max_length=6990508)


def extract(name, raw):
    ext = name.lower().rsplit(".", 1)[-1]
    if not raw or len(raw) > LIMIT:
        raise ValueError("Choose a nonempty file under 5 MiB.")
    pages = []
    try:
        if ext in ("md", "txt", "csv"):
            pages = [raw.decode("utf-8-sig")]
        elif ext == "docx":
            with zipfile.ZipFile(io.BytesIO(raw)) as archive:
                if sum(i.file_size for i in archive.infolist()) > 25000000:
                    raise ValueError()
            doc = Document(io.BytesIO(raw))
            lines = [p.text for p in doc.paragraphs]
            lines.extend(
                " | ".join(c.text for c in row.cells)
                for table in doc.tables
                for row in table.rows
            )
            pages = ["\n".join(lines)]
        elif ext == "pdf":
            reader = PdfReader(io.BytesIO(raw))
            if reader.is_encrypted or len(reader.pages) > 150:
                raise ValueError()
            pages = [page.extract_text() or "" for page in reader.pages]
        else:
            raise ValueError()
    except Exception as exc:
        raise ValueError(
            "Use UTF-8 TXT, MD, CSV, DOCX or unlocked text PDFs up to 150 pages."
        ) from exc
    chunks = []
    for page, text in enumerate(pages, 1):
        text = " ".join(text.replace("\x00", " ").split())
        start = 0
        while start < len(text):
            end = min(start + 720, len(text))
            if end < len(text):
                boundary = text.rfind(" ", start + 480, end)
                if boundary > 0:
                    end = boundary
            chunks.append((page if ext == "pdf" else None, text[start:end]))
            if len(chunks) > 300:
                raise ValueError(
                    "Split this document into smaller files (300 passages maximum)."
                )
            if end == len(text):
                break
            start = end - 100
    if not chunks:
        raise ValueError("No readable text. Scanned PDFs require OCR first.")
    return chunks


def embed(texts):
    vectors = []
    try:
        with httpx.Client(timeout=120, trust_env=False) as client:
            for start in range(0, len(texts), 16):
                batch = texts[start : start + 16]
                res = client.post(
                    "http://127.0.0.1:11434/api/embed",
                    json=dict(model="all-minilm", input=batch),
                )
                res.raise_for_status()
                output = res.json()["embeddings"]
                if len(output) != len(batch):
                    raise ValueError()
                vectors.extend(output)
    except (httpx.HTTPError, KeyError, ValueError) as exc:
        raise ValueError(
            "Local embedding failed. Start Ollama and run ollama pull all-minilm."
        ) from exc
    return vectors


def setup(db):
    db.execute("CREATE SCHEMA IF NOT EXISTS relay_private")
    db.execute(
        """CREATE TABLE IF NOT EXISTS relay_private.documents(
      id uuid PRIMARY KEY,workflow uuid NOT NULL,name text NOT NULL,created timestamptz DEFAULT now())"""
    )
    db.execute("""CREATE TABLE IF NOT EXISTS relay_private.passages(
      doc uuid REFERENCES relay_private.documents ON DELETE CASCADE,
      num int,page int,body text,embedding real[],PRIMARY KEY(doc,num))""")


@router.get("/{workflow}")
def listing(workflow: uuid.UUID):
    with memory.connect() as db:
        setup(db)
        rows = db.execute(
            """SELECT d.id,d.name,count(*) FROM relay_private.documents d
            JOIN relay_private.passages p ON p.doc=d.id WHERE workflow=%s
            GROUP BY d.id ORDER BY d.created DESC""",
            (workflow,),
        )
        return [dict(id=str(i), name=n, count=c) for i, n, c in rows]


@router.post("/{workflow}")
def upload(workflow: uuid.UUID, file: Upload):
    try:
        chunks = extract(file.name, base64.b64decode(file.content, validate=True))
        vectors = embed([text for _, text in chunks])
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    key = uuid.uuid4()
    with memory.connect() as db:
        setup(db)
        db.execute(
            "INSERT INTO relay_private.documents(id,workflow,name) VALUES (%s,%s,%s)",
            (key, workflow, file.name),
        )
        with db.cursor() as cur:
            cur.executemany(
                "INSERT INTO relay_private.passages VALUES (%s,%s,%s,%s,%s)",
                [
                    (key, i, page, text, vectors[i - 1])
                    for i, (page, text) in enumerate(chunks, 1)
                ],
            )
    return dict(id=str(key), name=file.name, count=len(chunks))


@router.post("/{workflow}/{doc}/remove")
def remove(workflow: uuid.UUID, doc: uuid.UUID):
    with memory.connect() as db:
        db.execute(
            "DELETE FROM relay_private.documents WHERE workflow=%s AND id=%s",
            (workflow, doc),
        )
    return {"ok": True}


def retrieve(workflow, ids, query):
    selected = {uuid.UUID(i) for i in ids}
    vector = embed([query[:1500]])[0]
    words = set(re.findall(r"\w{3,}", query.lower()))
    hits = []
    seen = set()
    with memory.connect() as db:
        rows = db.execute(
            """SELECT d.id,d.name,p.num,p.page,p.body,p.embedding
          FROM relay_private.documents d JOIN relay_private.passages p ON d.id=p.doc
          WHERE workflow=%s AND d.id=ANY(%s)""",
            (workflow, list(selected)),
        )
        for key, name, num, page, text, v in rows:
            seen.add(key)
            score = sum(a * b for a, b in zip(vector, v, strict=True))
            score += (
                0.2
                * len(words.intersection(re.findall(r"\w+", text.lower())))
                / max(1, len(words))
            )
            source = f"{name} · " + (f"p. {page} · " if page else "") + f"§{num}"
            hits.append((score, source, text))
    if seen != selected:
        raise ValueError(
            "An assigned document is missing. Update the agent's document selection."
        )
    return [
        dict(source=s, text=t)
        for score, s, t in sorted(hits, reverse=True)[:4]
        if score >= 0.22
    ]
