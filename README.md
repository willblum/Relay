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
4. Drag between ports to connect agents. Select an edge and press Delete to remove it. Each root runs automatically, including disconnected nodes. Cycles fail when no remaining node is ready.

## Scope

FastAPI runs one workflow at a time, in dependency layers. Pause gates the next step and publication of results. In-flight model calls may finish. Shared memory adds previous layers' shared outputs to direct inputs. Unshared responses still travel over explicit connections. Context keeps the last 8,000 characters of incoming messages. Clock permission includes the local time in the prompt. Agents have no web access. Verify generated claims independently.

The browser polls every 1.2 seconds and displays up to 50 saved runs. SQLite stores prompts and outputs in plaintext in workflow.db. Browser storage holds one draft. Keep both servers on loopback. There is no authentication, durable worker queue or automatic recovery. Local token counts come from Ollama. The displayed cost is API fees only.

## Checks

Run npx.cmd tsc --noEmit and python -m unittest test_engine. Set $env:TEST_OLLAMA=1 for the real model test. With both servers running and Chrome installed, node smoke.cjs run tests the editor and simulated approval workflow and saves a run to history.

