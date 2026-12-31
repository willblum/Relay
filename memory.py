import os
import psycopg
from dotenv import load_dotenv

load_dotenv(".env")


def connect():
    url = os.getenv("RELAY_DATABASE_URL")
    if url:
        return psycopg.connect(url, connect_timeout=5)
    if not os.getenv("RELAY_DB_PASSWORD"):
        raise ValueError(
            "Configure PostgreSQL in .env before enabling persistent memory"
        )
    return psycopg.connect(
        host="127.0.0.1",
        port=55438,
        user="relay",
        dbname="relay",
        password=os.environ["RELAY_DB_PASSWORD"],
        connect_timeout=5,
    )


def recall(workflow):
    with connect() as db:
        db.execute("CREATE SCHEMA IF NOT EXISTS relay_private")
        db.execute("""CREATE TABLE IF NOT EXISTS relay_private.memory(
            workflow uuid, agent text, notes text[], PRIMARY KEY(workflow,agent))""")
        rows = db.execute(
            "SELECT agent,notes FROM relay_private.memory WHERE workflow=%s",
            (workflow,),
        )
        return dict(rows.fetchall())


def store(workflow, entries):
    with connect() as db:
        for agent, notes in entries.items():
            db.execute(
                """INSERT INTO relay_private.memory VALUES (%s,%s,%s)
                ON CONFLICT (workflow,agent) DO UPDATE SET notes=excluded.notes""",
                (workflow, agent, notes[-3:]),
            )
