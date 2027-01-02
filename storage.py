"""Run each transaction under the verified user's Postgres RLS identity."""

import json
import os
import threading
from contextlib import contextmanager
from psycopg import sql
import memory
import identity

_lock = threading.Lock()
_connection = None
_imported = set()


def claim_legacy(uid, email):
    expected = os.getenv("RELAY_LEGACY_OWNER_EMAIL", "").strip().casefold()
    if not expected or expected != email.casefold() or uid in _imported:
        return
    with memory.connect() as db:
        # Recheck the immutable ID and verified address in the same project.
        if not db.execute(
            "select 1 from auth.users where id=%s and lower(email)=%s and email_confirmed_at is not null",
            (uid, expected),
        ).fetchone():
            return
        if (
            db.execute("select to_regnamespace('relay_legacy')").fetchone()[0]
            and db.execute(
                "insert into relay_accounts.imports(source) values('legacy') on conflict do nothing returning source"
            ).fetchone()
        ):
            for table, cols in [
                ("drafts", "id,updated,data"),
                ("runs", "id,started,data"),
                ("memory", "workflow,agent,notes"),
                ("documents", "id,workflow,name,created"),
                ("passages", "doc,num,page,body,embedding"),
            ]:
                db.execute(
                    sql.SQL(
                        "insert into relay_accounts.{0} ({1},owner_id) select {1},%s from relay_legacy.{0}"
                    ).format(sql.Identifier(table), sql.SQL(cols)),
                    (uid,),
                )
    _imported.add(uid)


@contextmanager
def account():
    global _connection
    uid = identity.owner.get()
    if uid is None:
        raise PermissionError("Missing authenticated account")
    with _lock:
        if _connection is None or _connection.closed:
            _connection = memory.connect()
            _connection.autocommit = True
        with _connection.transaction():
            _connection.execute("SET LOCAL ROLE authenticated")
            _connection.execute(
                "SELECT set_config('request.jwt.claim.sub',%s,true)", (str(uid),)
            )
            yield _connection


def query(statement, values=()):
    with account() as db:
        cursor = db.execute(statement, values)
        return cursor.fetchall() if cursor.description else []


def save_run(run):
    query(
        """INSERT INTO relay_accounts.runs(id,started,data) VALUES (%s,%s,%s)
    ON CONFLICT(owner_id,id) DO UPDATE SET data=excluded.data""",
        (run["id"], run["start"], json.dumps(run)),
    )


def history():
    return [
        json.loads(data)
        for data, in query(
            "SELECT data FROM relay_accounts.runs ORDER BY started DESC LIMIT 50"
        )
    ]


def save_draft(key, data):
    query(
        """INSERT INTO relay_accounts.drafts(id,data) VALUES (%s,%s)
    ON CONFLICT(owner_id,id) DO UPDATE SET updated=now(),data=excluded.data
    WHERE relay_accounts.drafts.data IS DISTINCT FROM excluded.data""",
        (key, json.dumps(data)),
    )


def drafts():
    return [
        json.loads(data)
        for data, in query(
            "SELECT data FROM relay_accounts.drafts ORDER BY updated DESC"
        )
    ]
