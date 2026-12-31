# Relay

A local, single-user agent workflow editor. Node 22 and Python 3.13 were used for development.

## Start on Windows

Install dependencies once from PowerShell in this folder.

```powershell
npm.cmd ci
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Start the API and web server in separate terminals.

```powershell
.\.venv\Scripts\python.exe -m uvicorn api:app --host 127.0.0.1 --port 8012
```

```powershell
npm.cmd run dev
```

Open http://127.0.0.1:3000. Run Ollama with llama3.2:3b installed, or choose Workflow task → Set all agent models → Simulation. Enter any installed Ollama tag in an agent's model field.

## Try it

1. Edit Workflow task. Click the report writer and enable approval.
2. Run the workflow. The planner sends its plan to two agents. The writer waits for both outputs and your approval. Inspect Activity before approving. Stop cancels the run.
3. Use History to restore a snapshot or replay it as a new run. Restore, replay, new workflow and load example replace the current browser draft.
4. Drag between ports to connect agents. Select an edge and press Delete to remove it. Each root runs automatically, including disconnected nodes. Cycles are rejected before execution.

## Tools, routing and retries

Use a tool-capable Ollama model such as llama3.2:3b. Click an agent and enable only the tools it needs under **Memory and permissions**. Simulation skips tools and persistent memory. A model can choose not to call a tool. Check Activity for actual results.

- **Web search** — Try “Call web_search once for PostgreSQL documentation. Report the first URL.” Review the exact query before sending it to Bing. Relay reads up to five RSS results, including links and snippets. It does not open result pages. Results can be inaccurate and the endpoint can rate-limit requests.
- **Docker Python** — Start Docker Desktop and run `docker pull python:3.13-alpine`. Try “Use Python to print the sum of squares from 1 through 100.” Review the script before approving it. Each script runs once with no host mounts, no external network, a read-only container filesystem, an unprivileged UID, dropped capabilities, 96 MiB RAM, half a CPU, 12 processes, 8 KiB output and a six-second in-container timeout. There is no host fallback. Only approve code you understand. Containers are not a sufficient boundary for a public, hostile multi-tenant service.
- **Clock** — Allows the model to request the local date and time without a second confirmation.
- **Approvals** — Agent approval is separate from search and Python approval. Rejecting a tool stops the workflow. A maximum of two tool calls per agent applies. Tool results are recorded in local history. Treat web content and previous outputs as untrusted. Do not approve sensitive queries.
- **Conditions** — Click a line to choose always, contains, does not contain or equals. Matching ignores case. For example, route a classifier returning HIGH or LOW to two different reviewers using equals. A join waits for all parents and runs when any route matches. Unmatched branches are skipped. The shared context option still shares earlier shared outputs independently of routes.
- **Retries** — Set 0–3 retries per model or search request for network errors and temporary HTTP failures. Delays are 1, 2 and 4 seconds. Search retries reuse the approved query. Python scripts are never automatically retried.

## PostgreSQL memory

For local persistence use Docker Desktop. In PowerShell run the following from the project folder. Keep the same password for the lifetime of the Docker volume.

```powershell
if (!(Test-Path .env)) { python -c "import secrets;open('.env','x').write('RELAY_DB_PASSWORD='+secrets.token_hex(32)+'\n')" }
docker compose up -d
```

Restart the API after changing .env. PostgreSQL listens on 127.0.0.1 port 55438 and stores data in a named volume. To use hosted PostgreSQL instead, set RELAY_DATABASE_URL in .env to a private server connection string with TLS. The database role needs permission to create the relay_private schema. Never commit credentials.

Enable **Remember last 3 outputs** on an agent. After successful runs, Relay saves the first 1,500 characters of each of its three most recent outputs. Replay uses current memory for the same workflow and node IDs. New workflows have separate IDs. Disabling memory stops reads and writes but retains existing records. Memory is plaintext. An agent can repeat remembered data in downstream messages. If PostgreSQL is unavailable, runs requesting memory fail instead of silently losing it. Other runs need no database server.

## Scope

FastAPI runs one workflow at a time, in dependency layers. Pause gates the next step and publication of results. In-flight model calls may finish. Shared memory adds previous layers' shared outputs to direct inputs. Unshared responses still travel over explicit connections. Context keeps the last 8,000 characters of incoming messages. Tool use depends on model support and agent permissions. Verify generated claims independently.

The browser polls every 1.2 seconds and displays up to 50 saved runs. SQLite stores prompts and outputs in plaintext in workflow.db. Browser storage holds one draft. Keep both servers on loopback. There is no authentication, durable worker queue or automatic recovery. Local token counts come from Ollama. The displayed cost is API fees only.

## Checks

Run npx.cmd tsc --noEmit and the virtual environment’s python -m unittest test_engine test_features. Set $env:TEST_OLLAMA=1 for the real model test. Set TEST_LOCAL=1 to check PostgreSQL and Docker and TEST_SEARCH=1 for an actual public PostgreSQL documentation search. With both servers running and Chrome installed, node smoke.cjs run tests the editor and simulated approval workflow and saves a run to history.

