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
4. Drag between ports to connect agents. Select an edge and press Delete to remove it. Each root runs automatically, including disconnected nodes. Direct cycles are rejected before execution. Use a Tests node for bounded feedback.

## Developer feedback loops

1. Start Docker Desktop and pull the sandbox image with `docker pull python:3.13-alpine`. Open **Workflow task → Load feedback example**. Loading an example replaces the current draft. Undo restores it.
2. Click **Run workflow**, then **Review tests**. Review both Python snippets and the inputs. Approve each round separately. The example uses scripted developer outputs and runs real assertions in Docker. Round one fails the frontend check. Round two retests both outputs. The reviewer starts only after both pass.
3. Inspect **Tests** in the console for round-by-round results. In the backend developer's simulated outputs, try two lines, first `{"saved":false}` then `{"saved":true}`. Use a single failing line to exercise the limit. Change the developers to an Ollama model for actual AI rewrites.

To build your own, add **Tests** in the toolbar. Connect one or two distinct developer agents directly to it with Always edges. Each developer must have this gate as its only outgoing edge so unverified results cannot flow through a second direct route. Shared memory remains separate from routing. Assign each connected agent to a suite in the gate settings. Connect the gate to your reviewer. No backwards edge is needed.

Each suite runs in its own temporary Python container, with the latest outputs in the string variables `frontend` and `backend`. An unassigned side is an empty string. Write at least one top-level assertion per suite. Give it a useful message. For example, `assert 'aria-label' in frontend, 'Label the search input'`. Only run trusted checks. The runner tests output strings, without mounting repositories, installing dependencies or editing files. A broken test script, missing input or Docker error fails the run. Only assertion failures request revisions.

The scheduler records attempts and suite reports in the run history. It puts just the failing owners back on the work list and includes their previous output and diagnostic in the next prompt. Passing outputs are retained. All configured suites run again to detect regressions. A limit of two permits one initial test round and up to two corrections. The configurable range is 1–5. On exhaustion the run ends as **Needs review** and downstream work stays blocked. Inspect history, edit and start a fresh run. This is separate from HTTP retries. The live queue is in memory and does not resume after a server restart.

## Documents and retrieval

Run the PostgreSQL setup below and install the local embedding model with `ollama pull all-minilm`. In **Documents** (book icon), upload a trusted file and select the agents allowed to use it. Ask a specific question in Workflow task. Use an Ollama model, since Simulation does not retrieve documents. The Activity tab lists retrieved sources independently of any model-generated citations.

- Supports UTF-8 TXT, Markdown and CSV, DOCX paragraphs and tables, and text-based PDF. Limit 5 MiB, 150 PDF pages and 300 passages per document. No OCR. Split large files first.
- Relay stores extracted text and embeddings in PostgreSQL under the workflow ID. Original file bytes are not retained. A local Ollama embedding plus keyword overlap ranks assigned passages. Up to four matches enter the prompt with filename, passage number and PDF page where available. Ranking scans the selected passages, so this is intended for small libraries.
- Removing a document deletes its passages and embeddings. It does not erase previous outputs, logs or agent memory. Old snapshots referencing missing files require reassignment. Keep a workflow snapshot before replacing the local draft.
- Assignments control direct retrieval only. Agent outputs can pass excerpts to connected agents and tools. Verify quoted facts, review outbound requests and only use trusted files on this single-user server.

## Tool library

Open **Tool library** (blocks icon) and toggle agents on individual cards. External integrations are read-only and each request needs approval. Enter the following optional credentials in the backend .env file and restart the API. Never paste secrets into agent instructions. Token set means a value is present, not that a provider has validated it.

| Variable | Capability |
| --- | --- |
| RELAY_GMAIL_TOKEN | Gmail OAuth access token with gmail.readonly. Search up to five snippets. Replace expired tokens manually. |
| RELAY_SLACK_TOKEN | Slack bot token with channels:history or groups:history. Invite the bot to the channel and provide its channel ID for the latest ten messages. |
| RELAY_GITHUB_TOKEN | Optional fine-grained token with Issues read access. List open issues for owner/repository. Public repositories work without a token. |

For example, enable GitHub for the researcher and ask it to call github_issues for willblum/Relay. Review the repository name before approving. Provider results are passed to the model and may appear in outputs. Credentials are shared by this local API instance and separate from accounts connected to the chat.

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

Run npx.cmd tsc --noEmit and the virtual environment’s python -m unittest test_engine test_features test_knowledge test_feedback. Set $env:TEST_OLLAMA=1 for the real model test. Set TEST_LOCAL=1 to check PostgreSQL and Docker and TEST_SEARCH=1 for an actual public PostgreSQL documentation search. With both servers running and Chrome installed, node smoke.cjs run tests the editor and simulated approval workflow and saves a run to history.

With the local services and embedding model running, node smoke_knowledge.cjs checks upload, permission assignment, retrieval, citation and deletion with a synthetic handbook. It leaves a sample run in history.

Run node smoke_feedback.cjs with both services and Docker running for a browser test of the feedback example. It verifies the sample scripts before approving them and leaves a test run in history.
