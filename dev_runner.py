"""Executed only inside the offline container via python -I."""

import json, os, socket, sys, subprocess, time, uuid
from pathlib import Path


def main():
    files, servers, suites = json.load(sys.stdin)
    os.chdir("/tmp/project")
    for name, text in files.items():
        path = Path(name)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
    os.environ.update(
        PYTHONPATH="/tmp/project/pylibs",
        PATH="/tmp/project/pylibs/bin:" + os.environ["PATH"],
        HOST="127.0.0.1",
    )
    ports = {"frontend": 3000, "backend": 8000}
    procs = {}
    reports = {}

    def start(side):
        port = ports[side]
        with open("/tmp/" + side + ".log", "wb") as log:
            proc = subprocess.Popen(
                servers[side],
                env={**os.environ, "PORT": str(port)},
                stdin=subprocess.DEVNULL,
                stdout=log,
                stderr=subprocess.STDOUT,
            )
        procs[side] = proc
        for _ in range(100):
            if proc.poll() is not None:
                break
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=0.1):
                    return
            except OSError:
                time.sleep(0.1)
        with open("/tmp/" + side + ".log", "rb") as log:
            log.seek(max(0, os.fstat(log.fileno()).st_size - 900))
            raise RuntimeError(
                f"{side} failed to listen on {port}. "
                + log.read(900).decode(errors="replace")
            )

    for side in ("backend", "frontend"):
        if side in servers:
            try:
                start(side)
            except Exception as e:
                error = str(e)[:1100]
                if side not in suites:
                    print(
                        json.dumps(
                            {k: dict(passed=False, message=error) for k in suites}
                        )
                    )
                    return
                reports[side] = dict(passed=False, message=error)
    for side, code in suites.items():
        if side in reports:
            continue
        marker = uuid.uuid4().hex
        with open("/tmp/check.log", "w+b") as log:
            try:
                result = subprocess.run(
                    ["python", "-"],
                    input=(code + "\nprint(" + repr(marker) + ")").encode(),
                    stdout=log,
                    stderr=subprocess.STDOUT,
                    timeout=10,
                )
                log.seek(max(0, log.tell() - 1200))
                output = log.read(1200).decode(errors="replace").strip()
                passed = result.returncode == 0 and output.endswith(marker)
                reports[side] = dict(
                    passed=passed,
                    message=output.removesuffix(marker).strip()
                    or ("Passed" if passed else "Check exited early"),
                )
            except subprocess.TimeoutExpired:
                reports[side] = dict(passed=False, message="Check exceeded 10 seconds")
    print(json.dumps(reports, ensure_ascii=False))


if __name__ == "__main__":
    main()
