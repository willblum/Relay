"""Disposable development servers. Only package coordinates cross the online phase."""

import asyncio, json, re, uuid
from pathlib import Path

RUNNER = Path(__file__).with_name("dev_runner.py").read_text(encoding="utf8")


def plan(files):
    try:
        servers = json.loads(files.get("relay.json", "{}"))
        manifest = json.loads(files.get("package.json", "{}"))
        if (
            not isinstance(servers, dict)
            or not servers
            or servers.keys() - {"frontend", "backend"}
        ):
            raise ValueError()
        for argv in servers.values():
            if (
                not isinstance(argv, list)
                or not argv
                or not all(isinstance(x, str) and x for x in argv)
                or argv[0] not in ("python", "node", "npm")
            ):
                raise ValueError()
        deps = {}
        for group in ("dependencies", "devDependencies"):
            entries = manifest.get(group, {})
            if not isinstance(entries, dict):
                raise ValueError()
            for key, val in entries.items():
                if not re.fullmatch(
                    r"(?:@[a-z0-9][\w.-]*/)?[a-z0-9][\w.-]*", key, re.ASCII
                ) or not re.fullmatch(r"\d+\.\d+\.\d+(?:-[\w.-]+)?", val, re.ASCII):
                    raise ValueError()
                deps[key] = val
        pip = [
            line.strip()
            for line in files.get("requirements.txt", "").splitlines()
            if line.strip() and not line.lstrip().startswith("#")
        ]
        if (
            any(
                not re.fullmatch(r"[a-zA-Z0-9][\w.-]*==\d+(\.\d+){1,4}", x, re.ASCII)
                for x in pip
            )
            or len(pip) + len(deps) > 40
        ):
            raise ValueError()
        if any(k.split("/")[0] in ("node_modules", "pylibs") for k in files):
            raise ValueError()
        return servers, deps, pip
    except (TypeError, ValueError, AttributeError, RecursionError):
        raise ValueError(
            "Check relay.json server commands and root manifests. Use up to 40 exact package versions and no vendored dependencies."
        ) from None


async def docker(*args, data=b"", seconds=60):
    p = await asyncio.create_subprocess_exec(
        "docker",
        *args,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.STDOUT,
    )
    try:
        async with asyncio.timeout(seconds):
            p.stdin.write(data)
            p.stdin.close()
            buf = b""
            while chunk := await p.stdout.read(8192):
                buf = (buf + chunk)[-16384:]
            if await p.wait():
                raise ValueError(
                    buf.decode(errors="replace")[-1200:] or "Docker command failed"
                )
            return buf.decode(errors="replace")
    finally:
        if p.returncode is None:
            p.kill()
            await p.wait()


async def run(files, suites, notice=lambda msg: None):
    import workspace

    workspace.check_files(files)
    servers, deps, pip = plan(files)
    name = "relay-dev-" + uuid.uuid4().hex
    online = bool(deps or pip)
    try:
        async with asyncio.timeout(150):
            notice("Starting development container")
            await docker(
                "run",
                "--rm",
                "--pull=never",
                "-d",
                "--name",
                name,
                "--network",
                "bridge" if online else "none",
                "--user=10001:10001",
                "--read-only",
                "--cap-drop=ALL",
                "--security-opt=no-new-privileges",
                "--memory=1g",
                "--memory-swap=1g",
                "--cpus=1",
                "--pids-limit=96",
                "--log-driver=none",
                "--tmpfs=/tmp:rw,exec,nosuid,nodev,size=640m,mode=1777",
                "-e",
                "HOME=/tmp",
                "relay-dev:1",
                "sleep",
                "165",
            )

            async def execute(*args, **kw):
                return await docker("exec", "-i", name, *args, **kw)

            await execute("mkdir", "project")
            if deps:
                notice("Installing npm packages without lifecycle scripts")
                await execute(
                    "python",
                    "-I",
                    "-c",
                    "import sys; open('project/package.json','wb').write(sys.stdin.buffer.read())",
                    data=json.dumps({"dependencies": deps}).encode(),
                )
                await execute(
                    "npm",
                    "install",
                    "--prefix",
                    "/tmp/project",
                    "--ignore-scripts",
                    "--no-audit",
                    "--no-fund",
                    "--fetch-retries=1",
                )
            if pip:
                notice("Installing Python wheels")
                await execute(
                    "python",
                    "-I",
                    "-m",
                    "pip",
                    "install",
                    "--disable-pip-version-check",
                    "--only-binary=:all:",
                    "--no-cache-dir",
                    "--target",
                    "project/pylibs",
                    *pip,
                )
            if online:
                await docker("network", "disconnect", "bridge", name)
            notice(
                "Network off. Starting " + " and ".join(servers) + " and running checks"
            )
            raw = await execute(
                "python",
                "-I",
                "-c",
                RUNNER,
                data=json.dumps([files, servers, suites]).encode(),
                seconds=55,
            )
            return json.loads(raw)
    except TimeoutError:
        raise ValueError("Development container timed out") from None
    except FileNotFoundError:
        raise ValueError("Install Docker and build relay-dev:1") from None
    finally:
        try:
            await asyncio.shield(docker("rm", "-f", name, seconds=10))
        except (OSError, ValueError, TimeoutError):
            pass
