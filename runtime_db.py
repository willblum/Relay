"""Private local state, separate from the browser and the synced source tree."""

import json, os, sqlite3, hashlib
from pathlib import Path
from contextlib import contextmanager
from cryptography.fernet import Fernet
import identity


def root():
    project = os.getenv("NEXT_PUBLIC_SUPABASE_URL", "local") + os.getenv(
        "RELAY_RUNTIME_NAMESPACE", ""
    )
    return (
        Path(
            os.getenv(
                "RELAY_RUNTIME_DIR",
                Path(os.getenv("LOCALAPPDATA", Path.home())) / "Relay",
            )
        )
        / hashlib.sha256(project.encode()).hexdigest()[:16]
    )


def uid():
    user = identity.owner.get()
    if not user:
        raise PermissionError("Missing Relay account")
    return str(user)


def cipher():
    path = root() / "private.key"
    return Fernet(path.read_bytes())


def pack(data):
    return cipher().encrypt(json.dumps(data).encode())


def unpack(data):
    return json.loads(cipher().decrypt(data))


def init():
    root().mkdir(mode=0o700, parents=True, exist_ok=True)
    key = root() / "private.key"
    if not key.exists():
        try:
            with os.fdopen(
                os.open(key, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "wb"
            ) as stream:
                stream.write(Fernet.generate_key())
        except FileExistsError:
            pass
    with db() as c:
        c.executescript("""
        create table if not exists jobs(id text primary key,owner text,started integer,phase text,data blob,command blob,access integer);
        create unique index if not exists one_live on jobs(owner) where phase in ('running','queued');
        create table if not exists triggers(owner text,wid text,kind text,due real,period integer,secret text unique,data blob,access integer,primary key(owner,wid));
        create table if not exists heartbeat(id integer primary key,updated real);
        create table if not exists connections(owner text,service text,data blob,primary key(owner,service));
        create table if not exists states(id text primary key,owner text,service text,expires real,data blob);
        create table if not exists records(owner text,wid text,field text,data blob,primary key(owner,wid,field));
        """)


@contextmanager
def db(write=False):
    if not root().exists():
        init()
    c = sqlite3.connect(root() / "local.db", timeout=5)
    c.row_factory = sqlite3.Row
    try:
        with c:
            if write:
                c.execute("begin immediate")
            yield c
    finally:
        c.close()


def verified_owner():
    """Check authorization again before background access without a browser session."""
    import memory

    with memory.connect() as c:
        row = c.execute(
            "select email from auth.users where id=%s and email_confirmed_at is not null and deleted_at is null and (banned_until is null or banned_until<now())",
            (identity.owner.get(),),
        ).fetchone()
    if not row or not row[0]:
        raise PermissionError("Inactive account")
    return (
        row[0].casefold()
        == os.getenv("RELAY_PROVIDER_OWNER_EMAIL", "").strip().casefold()
    )
