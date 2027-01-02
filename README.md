# Relay

A locally hosted workflow editor with Supabase email accounts and private workspaces. Node 22 and Python 3.13 were used for development.

## Start on Windows

Install dependencies once from PowerShell in this folder.

```powershell
npm.cmd ci
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

## Supabase configuration

Enable email and password signup with email confirmation. Add http://127.0.0.1:3000 to the allowed Auth redirect URLs in Supabase. Place NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env.local. Place RELAY_DATABASE_URL in .env using the same project's PostgreSQL session pooler connection with TLS. Keep the database password server-side. Do not commit environment files.

Before starting the servers, run `.\.venv\Scripts\python.exe migrate.py` once with the database owner connection. The migration creates relay_accounts with account-scoped primary keys, foreign keys and row-level security. It archives any old relay_private schema under relay_legacy. Only for upgrades, set RELAY_LEGACY_OWNER_EMAIL in the backend .env to the intended verified email before their first login. The first authenticated request from that verified address copies the archived data once. Other users get separate workspaces. Browser-only data from older versions is never automatically assigned to new accounts.

Start the API, worker and web server in three separate terminals from this folder.

```powershell
.\.venv\Scripts\python.exe -m uvicorn api:app --host 127.0.0.1 --port 8014
```

```powershell
.\.venv\Scripts\python.exe worker.py
```

```powershell
npm.cmd run dev
```

Open http://127.0.0.1:3000. Run Ollama with llama3.2:3b installed, or choose Workflow task → Set all agent models → Simulation and click **Apply to all agents**.

## Development containers

With Docker Desktop running Linux containers, build the local image once on each worker host. Rebuild when Dockerfile.dev changes.

```powershell
Get-Content Dockerfile.dev | docker build -t relay-dev:1 -
```

In a fresh draft open **Workflow task → Load container lab**. Run and review each file and test approval. The simulated developers produce real files. Express serves the frontend and forwards POST /save to Flask. A failed button check goes back to the frontend agent. Open Tests to compare both rounds. This demo downloads public packages on each round.

For your own workspace, place a relay.json file at the root. Include one or both commands. Each command starts in the project root, with PORT set to 3000 for frontend or 8000 for backend and HOST set to 127.0.0.1. Use python, node or npm as the first argument. For npm scripts configure the correct port explicitly if your framework ignores PORT.

```json
{
  "frontend": ["npm", "run", "dev"],
  "backend": ["python", "server.py"]
}
```

Use exact versions in root package.json dependencies and devDependencies (for example "express" with version "5.1.0") and root requirements.txt (for example flask==3.1.2). Maximum 40 direct packages. Lockfiles are ignored, so transitive versions may change. Only approve trusted dependencies. The installer uses Docker bridge networking with npm lifecycle scripts disabled and pip binary wheels only. It receives package coordinates before the workspace is sent. After network disconnection Relay copies the approved snapshot via stdin. No host project mounts, Docker socket or published ports. Code Studio's browser preview remains independent of these temporary servers.

- In a Tests node enable **Test workspace files → Development container**. Assign each suite to a developer. Each Python suite needs a top-level assert. Both suites share one fresh instance per round. A failed assertion follows the existing correction limit. Invalid manifests and installer errors stop that round.
- In Plugins select **Read and test** or **Read, write and test**, leave the fixed output path empty and enable **Allow app server tests**. Tool-capable agents can call test_app with Python checks after writing project files. Each invocation requires approval. Treat results as untrusted diagnostics, since app and tests share a container.
- Each invocation is limited to 150 seconds with 1 CPU, 1 GiB memory, 96 processes and 640 MiB temporary storage. Servers have about 10 seconds to listen and each suite has 10 seconds to finish. No installed dependencies or runtime writes persist.

Example frontend suite

```python
from urllib.request import urlopen
page = urlopen("http://127.0.0.1:3000/", timeout=5)
assert page.status == 200 and b"<button" in page.read()
```

Set TEST_DEVBOX=1 when running Python unittest discovery to include the live npm, pip, loopback and HTTP integration test.

## Code studio

Open **Code studio** in a draft. Use **+** to create a file or **Import** to enter a GitHub URL or owner/repository. Choose a branch, tag or SHA, browse the snapshot, and select files. Review overlapping paths before importing. This copies text into your workflow, with no Git checkout, sync or push. Public repositories work without a token. Private repositories require read access through your GitHub connection or the integration owner's configured GitHub token. Avoid importing secrets. Workflow files may be sent to model providers.

Select **Split** and choose an entry file. Try an index.html with local CSS and JavaScript or an App.tsx with a default React component. **Preview** shows just the result. Use the phone control for a narrow viewport. Return to **Code** to stop. Only preview trusted projects. The sandbox limits privileges and network requests but scripts can still consume browser resources.

Give a developer agent write access and a target path, then run the workflow. Approve proposed changes. **Follow writes** tracks changed files on each run refresh. The preview updates from saved snapshots, not individual generated tokens. Run snapshots are read-only. Download the ZIP or choose **Edit a copy** after the run to continue in the draft.

Monaco, React and esbuild-wasm assets are generated locally by npm run dev and npm run build. The browser bundles local modules with React support. It does not install npm packages, launch Next.js or run backend code. Keep projects to 32 text files, 16,384 characters per file and 128 KiB serialized total. Import lists up to 2,000 eligible files.

## Coding with Relay

1. Start Docker Desktop and ensure the local image is available with `docker pull python:3.13-alpine`. Start the API, worker and web UI above.
2. Choose **Workflow task → Load coding lab**. This example uses scripted developers and real files. Approve the writes, inspect the files and approve the QA checks. The first HTML version fails on purpose. Only the frontend developer receives the error. Approve the corrected file and retest.
3. Open **Tests** for each round and **Files** to inspect the result. **ZIP** downloads this run. **Use as starter files** copies that snapshot to the draft for another iteration. Runs never modify a host repository. Starter files, tool arguments and outputs can appear in saved drafts or run history. Keep secrets out.
4. Select live models in the developer nodes for actual AI authorship. Each agent has its own **Plugins & coding** settings. The coding lab assigns a fixed path to each developer. Relay saves the returned source after review. With a starter file, an approved read shares its contents with the model. Clear the output path for interactive tool calling with supported models.

Each run starts from a fresh file map (32 text files, 16,384 characters each, 128 KiB serialized total). Use **Files** on a draft to create or edit starter files. The folder restriction limits writes only. Readers and Python tests have access to the entire shared project. A separate subworkflow has its own workspace. Copied agents lose tool grants.

For automated QA, connect one or two developers directly and exclusively to a Tests node, choose **Test workspace files**, and assign the developer responsible for each suite. Write Python standard-library assertions using paths such as `open('frontend/index.html').read()` or imports such as `from backend.app import save`. Each suite receives a fresh snapshot on an in-memory filesystem. Docker disables networking, drops capabilities, runs as a non-root user and limits CPU, memory, processes, output and time. No host directory or Docker socket is mounted. Test-side changes are discarded. Review code and generated archives before using them. This runner does not install packages or execute Node or browser tests.

## MCP plugins

**Plugins** in the sidebar selects an agent and its individual tools. Try the bundled **inspector → inspect_source** with a live tool-capable model. Ask it to count lines and TODOs in supplied source. Tool output returns to the model after approval. The inspector receives only the arguments shown for review.

To register a server, install a trusted local Docker image that starts a newline-delimited MCP stdio server. Copy `mcp.example.json` to `mcp.local.json` in the project root. Set a unique lowercase server key, the local image and any non-secret arguments after the entry point. Prefer immutable image digests. Select **Refresh plugins** and enable specific tools. The server registry is shared by local accounts. Grants are stored per workflow node. Do not put private data or credentials in plugin images or arguments.

Relay implements the MCP initialization, tool discovery and tool call subset over Docker stdio. The API discovers tools. The worker rediscovers them, validates arguments, asks for approval and checks the tool definition again before calling. A fresh container runs each request with no network, host files or inherited project credentials. Up to 12 plugin tools per agent, 8 total calls per coding or plugin-enabled agent attempt. Use self-contained object input schemas without references and text or structured results. Remote HTTP servers, long-lived sessions, prompts and resources are outside this implementation.

Run the Docker checks with `$env:TEST_LOCAL=1` followed by `.\.venv\Scripts\python.exe -m unittest test_coding`. Set `TEST_CODING_OLLAMA=1` to include live local generation.

## Automations

Open **Workflow task → Load routing example**, then **Run workflow**. Inspect the branches in Activity. Select **Review approval** and approve or stop. Remove the word urgent from the task to try the other path.

Find these in **Agents → Workflow nodes**. Connect nodes with the canvas handles. Click an edge to change its condition.

| Node | Operation |
| --- | --- |
| If / Else | Case-insensitive text match. Use Equals true and Equals false on the two outgoing edges. |
| Switch | First matching case, one per line. Use Equals on outgoing edges and default for no match. |
| Transform and Loop | Substitute {{input}} into text once or map it over a JSON array of up to 25 items. |
| Merge and Delay | Collect matching parent outputs as a JSON array or wait 1–3600 seconds. |
| Human approval | Review the actual input before allowing it through. |
| Python | Review a script, run in Docker with inputs as a string list, collect stdout. Use the Docker image in the sandbox setup below. |
| HTTP request | Review a fixed HTTPS GET on a trusted exact hostname in RELAY_HTTP_HOSTS (comma-separated in .env). No redirects, arbitrary headers or embedded credentials. Responses capped at 32 KiB. Keep secrets out of URLs. |
| Database | Read or replace an encrypted local key/value record scoped to this user and workflow. Writes require review. |
| Subworkflow | Review and run the latest saved child workflow, passing parent text and returning final outputs. One level deep. |

**Workflow task → Automatic runs** publishes a snapshot. Choose one trigger per workflow. Replace it to include edits. No trigger starts until you publish. Automatic runs can spend model credits. The app checks the registered account before execution. Review gates still wait for you.

- Interval or daily UTC. Missed intervals coalesce into one pending run.
- Document upload passes metadata only. The existing assignment controls still govern retrieval.
- Webhook accepts POST JSON up to 16 KiB at http://127.0.0.1:8014/hooks with Authorization: Bearer TOKEN. Save the token at publish time. Replacing the trigger invalidates it. Only the hash is stored. A busy account returns HTTP 409. Never expose the whole API to the public internet.
- Gmail inbox and public GitHub issue triggers require OAuth. Publishing authorizes a check every minute and a batch of new IDs per run. The polling window covers up to 100 results per check. High volume or delayed indexing can cause missed events. The tools still require approval to fetch content for an agent.

The worker runs independently of the browser. Keep the machine awake. The API and worker must share a Windows account and project configuration. The dispatcher uses a local SQLite queue under %LOCALAPPDATA%/Relay, encrypted job payloads, OAuth tokens and records, and a key in the same private directory. Restrict access to this directory and back it up together with its key. Metadata such as account IDs and due times is readable locally. This is a single-host setup. Queued jobs survive restarts. A worker restart marks in-flight jobs Interrupted for manual replay to avoid duplicating side effects. Finished jobs sync to Supabase history. Use one worker process per installation. Port 8015 is reserved as a local single-worker lock.

## Connect OAuth tools

Keep OAuth secrets in the server .env. Register the redirect shown in Tool library, normally http://127.0.0.1:3000/oauth, and use that same 127.0.0.1 address for the studio. Restart the API and worker after changes. Choose **Connect with OAuth** on the relevant card, consent, then grant individual agents access.

| Provider | Backend settings | Permissions |
| --- | --- | --- |
| [Google](https://console.cloud.google.com/apis/credentials) | RELAY_GOOGLE_CLIENT_ID and RELAY_GOOGLE_CLIENT_SECRET | Web application with Gmail API enabled and gmail.readonly. Add your test account on the consent screen. |
| [GitHub](https://github.com/settings/developers) | RELAY_GITHUB_CLIENT_ID and RELAY_GITHUB_CLIENT_SECRET | OAuth App for public issues. No private repository scope requested. |
| [Slack](https://api.slack.com/apps) | RELAY_SLACK_CLIENT_ID and RELAY_SLACK_CLIENT_SECRET | Bot scopes channels:history and groups:history. Invite the bot to the relevant channels. |

For Slack's HTTPS callback, set RELAY_SLACK_REDIRECT to an HTTPS URL serving only /oauth/return through a trusted reverse proxy. Register the identical URL with Slack. That route forwards the authorization response to the local studio. Keep callback query strings out of logs. Do not share client secrets in chat. Disconnect removes the locally stored token. Revoke the grant separately at the provider if needed. An existing manually configured token can still be used as a fallback.

## Choose AI providers

Select an agent, choose **AI model > Provider**, then select a preset or enter a model ID. Existing local workflows default to Ollama. Simulation and local Ollama require no cloud key.

1. Copy .env.providers.example to .env.providers in the backend root if absent. Set RELAY_PROVIDER_OWNER_EMAIL in the backend .env to the verified account allowed to use plain keys. Restart FastAPI after changing .env.
2. Fill in only the keys you need in .env.providers. For another user, append an underscore and their lowercase Supabase UUID without hyphens to the variable name. These account-specific values take precedence.
3. Save and click **Refresh providers**. The backend reads .env.providers on demand. Access and model availability are checked during execution.

| Provider | Variable |
| --- | --- |
| [OpenAI](https://platform.openai.com/api-keys) | OPENAI_API_KEY |
| [Anthropic](https://platform.claude.com/settings/keys) | ANTHROPIC_API_KEY |
| [Google Gemini](https://aistudio.google.com/apikey) | GEMINI_API_KEY |
| [OpenRouter](https://openrouter.ai/settings/keys) | OPENROUTER_API_KEY |

Keep keys out of workflows, browser variables and Git. Cloud requests can incur charges and send agent instructions, upstream outputs, memory, retrieved passages and tool results to external services. Check **Usage** for reported token counts by provider and model. Check provider dashboards for billing.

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

Install the local embedding model with `ollama pull all-minilm`. In **Documents** (book icon), upload a trusted file and select the agents allowed to use it. Ask a specific question in Workflow task. Use a live model, since Simulation does not retrieve documents. The Activity tab lists retrieved sources independently of any model-generated citations.

- Supports UTF-8 TXT, Markdown and CSV, DOCX paragraphs and tables, and text-based PDF. Limit 5 MiB, 150 PDF pages and 300 passages per document. No OCR. Split large files first.
- Relay stores extracted text and embeddings in PostgreSQL under the workflow ID. Original file bytes are not retained. A local Ollama embedding plus keyword overlap ranks assigned passages. Up to four matches enter the prompt with filename, passage number and PDF page where available. Ranking scans the selected passages, so this is intended for small libraries.
- Removing a document deletes its passages and embeddings. It does not erase previous outputs, logs or agent memory. Old snapshots referencing missing files require reassignment. Keep a workflow snapshot before replacing the local draft.
- Assignments control direct retrieval only. Agent outputs can pass excerpts to connected agents and tools. Verify quoted facts, review outbound requests and only use trusted files on this local server.

## Tool library

Open **Tool library** (blocks icon) and toggle agents on individual cards. External integrations are read-only and each request needs approval. Enter the following optional credentials in the backend .env file and restart the API. Never paste secrets into agent instructions. Token set means a value is present, not that a provider has validated it.

| Variable | Capability |
| --- | --- |
| RELAY_GMAIL_TOKEN | Gmail OAuth access token with gmail.readonly. Search up to five snippets. Replace expired tokens manually. |
| RELAY_SLACK_TOKEN | Slack bot token with channels:history or groups:history. Invite the bot to the channel and provide its channel ID for the latest ten messages. |
| RELAY_GITHUB_TOKEN | Optional fine-grained token with Issues read access. List open issues for owner/repository. Public repositories work without a token. |

For example, enable GitHub for the researcher and ask it to call github_issues for willblum/Relay. Review the repository name before approving. Provider results are passed to the model and may appear in outputs. Private tokens are available only to the account specified by RELAY_INTEGRATION_OWNER_ID (a Supabase user UUID) and separate from accounts connected to the chat.

## Tools, routing and retries

Use a tool-capable model such as llama3.2:3b. Click an agent and enable only the tools it needs under **Memory and permissions**. Simulation skips tools and persistent memory. A model can choose not to call a tool. Check Activity for actual results.

- **Web search** — Try “Call web_search once for PostgreSQL documentation. Report the first URL.” Review the exact query before sending it to Bing. Relay reads up to five RSS results, including links and snippets. It does not open result pages. Results can be inaccurate and the endpoint can rate-limit requests.
- **Docker Python** — Start Docker Desktop and run `docker pull python:3.13-alpine`. Try “Use Python to print the sum of squares from 1 through 100.” Review the script before approving it. Each script runs once with no host mounts, no external network, a read-only container filesystem, an unprivileged UID, dropped capabilities, 96 MiB RAM, half a CPU, 12 processes, 8 KiB output and a six-second in-container timeout. There is no host fallback. Only approve code you understand. Containers are not a sufficient boundary for a public, hostile multi-tenant service.
- **Clock** — Allows the model to request the local date and time without a second confirmation.
- **Approvals** — Agent approval is separate from search and Python approval. Rejecting a tool stops the workflow. A maximum of two tool calls per agent applies. Tool results are recorded in local history. Treat web content and previous outputs as untrusted. Do not approve sensitive queries.
- **Conditions** — Click a line to choose always, contains, does not contain or equals. Matching ignores case. For example, route a classifier returning HIGH or LOW to two different reviewers using equals. A join waits for all parents and runs when any route matches. Unmatched branches are skipped. The shared context option still shares earlier shared outputs independently of routes.
- **Retries** — Set 0–3 retries per model or search request for network errors and temporary HTTP failures. Delays are 1, 2 and 4 seconds. Search retries reuse the approved query. Python scripts are never automatically retried.

## Accounts and data

Sign up, confirm the email and sign in. Use the initials button to sign out. History lists your workflows and the latest 50 runs. Agent definitions live in each saved workflow. Agents → My agents can copy a definition without carrying over private document or tool access. The latest saved workflow opens on login. Wait for Saved to Supabase before switching accounts.

FastAPI validates bearer tokens with Supabase Auth and sets a transaction-local role and verified user identifier for PostgreSQL row-level security. PostgreSQL stores drafts, run history, memory and document passages in relay_accounts. The optional private memory setting keeps the latest three outputs per workflow and agent. Document embeddings are generated locally. Set RELAY_INTEGRATION_OWNER_ID only if a trusted user should access the server's configured private integration tokens.

Keep the app on loopback for trusted users. Docker, Ollama and API resources run on this machine. The local worker handles four accounts concurrently with one queued or running workflow per account. Sign-out leaves published triggers and active jobs in place. Disable triggers explicitly. Relay is a local development app without public deployment hardening or rate limits.

## Checks

Run `npx.cmd tsc --noEmit` and `.\.venv\Scripts\python.exe -m unittest discover`. Optional service tests use TEST_OLLAMA, TEST_SEARCH, TEST_LOCAL and RELAY_TEST_USER_ID (a dedicated test user's UUID). Browser tests smoke.cjs, smoke_feedback.cjs and smoke_knowledge.cjs use RELAY_TEST_EMAIL and RELAY_TEST_PASSWORD from the process environment and save example workflows. Use only a dedicated test account.

The opt-in test_accounts.py two-user test expects disposable local Supabase GoTrue on port 55477 with email auto-confirmation, and a matching ephemeral PostgreSQL on 55476 with the account migration applied. Set RELAY_TEST_ACCOUNTS=1 only in that environment. The test creates local users and documents. Never enable automatic confirmation for the hosted legacy import.
