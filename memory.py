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
    from storage import query

    return dict(
        query(
            "SELECT agent,notes FROM relay_accounts.memory WHERE workflow=%s",
            (workflow,),
        )
    )


def store(workflow, entries):
    from storage import account

    with account() as db:
        for agent, notes in entries.items():
            db.execute(
                """INSERT INTO relay_accounts.memory(workflow,agent,notes) VALUES (%s,%s,%s)
              ON CONFLICT(owner_id,workflow,agent) DO UPDATE SET notes=excluded.notes""",
                (workflow, agent, notes[-3:]),
            )
