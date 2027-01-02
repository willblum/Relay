"""Single local dispatcher with independent asyncio tasks per Relay account."""

import asyncio, time, uuid, socket, os, logging
import api, identity, storage, automation
from runtime_db import init, db, verified_owner, unpack


def claim(limit):
    with db(True) as c:
        rows = c.execute(
            "select * from jobs where phase='queued' order by started limit ?", (limit,)
        ).fetchall()
        for row in rows:
            c.execute("update jobs set phase='running' where id=?", (row["id"],))
        return rows


async def work(row):
    identity.owner.set(uuid.UUID(row["owner"]))

    r = unpack(row["data"])
    key = r["id"]
    r["status"] = "Running"
    try:
        access = await asyncio.to_thread(verified_owner)
        identity.provider_owner.set(bool(row["access"] and access))
    except PermissionError:
        r.update(status="Failed", end=int(time.time() * 1000))
        api.log(r, r["workflow"]["nodes"][0], "Account no longer active", "error")
        return
    except Exception:
        with db() as c:
            c.execute("update jobs set phase='queued' where id=?", (key,))
        await asyncio.sleep(5)
        return
    with db() as c:
        pending = c.execute("select command from jobs where id=?", (key,)).fetchone()
    if pending and pending[0] and unpack(pending[0])[0] == "stop":
        r.update(status="Stopped", end=int(time.time() * 1000))
        api.save(r)
        return
    try:
        api.prepare(r["workflow"])
    except api.HTTPException as exc:
        r.update(status="Failed", end=int(time.time() * 1000))
        api.log(r, r["workflow"]["nodes"][0], exc.detail, "error")
        return
    api.save(r)
    api.owners[key] = identity.owner.get()
    api.active[key] = r
    task = api.jobs[key] = asyncio.create_task(api.execute(r))
    while not task.done():
        await asyncio.sleep(0.25)
        with db() as c:
            cmd = c.execute("select command from jobs where id=?", (key,)).fetchone()
        if cmd and cmd[0]:
            try:
                await api.control(key, *unpack(cmd[0]))
            except api.HTTPException:
                pass
            with db() as c:
                c.execute("update jobs set command=null where id=?", (key,))
    if not task.cancelled():
        await task


def flush():
    with db() as c:
        rows = c.execute(
            "select * from jobs where phase='finished' order by started limit 10"
        ).fetchall()
    for row in rows:
        identity.owner.set(uuid.UUID(row["owner"]))
        try:
            storage.save_run(unpack(row["data"]))
        except Exception:
            logging.warning("Could not sync a completed job to Supabase")
            continue
        with db() as c:
            c.execute("delete from jobs where id=? and phase='finished'", (row["id"],))


def recover():
    # Do not repeat a partially completed tool call after process loss.
    with db() as c:
        rows = c.execute("select * from jobs where phase='running'").fetchall()
    for row in rows:
        identity.owner.set(uuid.UUID(row["owner"]))
        r = unpack(row["data"])
        r.update(
            status="Interrupted",
            working=[],
            waiting=[],
            pending={},
            end=int(time.time() * 1000),
        )
        automation.snapshot(r)


async def main():
    guard = socket.socket()
    guard.bind(("127.0.0.1", int(os.getenv("RELAY_WORKER_LOCK_PORT", "8015"))))
    init()
    recover()
    tasks = set()
    syncing = polling = None
    while True:
        for task in list(tasks):
            if task.done():
                tasks.remove(task)
                if not task.cancelled():
                    task.result()
        if not polling or polling.done():
            if polling and polling.exception():
                logging.warning("Event polling unavailable. Retrying.")
            polling = asyncio.create_task(automation.watch())
        automation.schedule(time.time())
        for row in claim(4 - len(tasks)):
            tasks.add(asyncio.create_task(work(row)))
        if not syncing or syncing.done():
            if syncing and syncing.exception():
                logging.warning("History sync unavailable. Retrying.")
            syncing = asyncio.create_task(asyncio.to_thread(flush))
        await asyncio.sleep(1)


if __name__ == "__main__":
    asyncio.run(main())
