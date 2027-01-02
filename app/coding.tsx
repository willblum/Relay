import { useEffect, useState } from "react";
import { RefreshCw, Check, Plus } from "lucide-react";
import { signedFetch } from "./auth";
import { Choice } from "./choice";
import { isAgent } from "./automation";
const api = "http://127.0.0.1:8014";
type Tool = { alias: string; name: string; description: string };
type Server = { server: string; error?: string; tools: Tool[] };
export const reviews: Record<string, string> = {
  MCP: "Run this tool in an offline plugin container? Its response goes back to the model.",
  write_file:
    "Save this change in the current run? Your computer’s project files stay untouched.",
  read_file: "Share this file’s contents with the selected model?",
  test_app:
    "Install dependencies from public registries and run this project? Package names and versions go online. Servers and tests run offline in Docker. Only approve trusted packages and code.",
  run_tests:
    "Run these checks against this snapshot in a temporary offline Python container?",
};
export function PluginPanel({ w, uid, edit, live, initial }: any) {
  const agents = w.nodes.filter((n: any) => isAgent(n.data.role));
  const [id, select] = useState(initial || agents[0]?.id),
    [servers, set] = useState<Server[]>([]),
    [busy, lock] = useState(false),
    [error, warn] = useState("");
  const agent = agents.find((n: any) => n.id === id);
  const d = agent?.data;
  function patch(change: any) {
    edit({
      nodes: w.nodes.map((n: any) =>
        n === agent ? { ...n, data: { ...d, ...change } } : n,
      ),
    });
  }
  async function refresh() {
    lock(true);
    warn("");
    try {
      const res = await signedFetch(uid)(api + "/plugins");
      if (!res.ok) throw Error();
      set(await res.json());
    } catch {
      warn("Cannot discover tools. Check Docker and mcp.local.json.");
    } finally {
      lock(false);
    }
  }
  useEffect(() => {
    refresh();
  }, []);
  if (!agent) return <p>Add an agent to assign plugins.</p>;
  const grants: string[] = d.plugins || [];
  function toggle(alias: string) {
    patch({
      plugins: grants.includes(alias)
        ? grants.filter((x) => x !== alias)
        : [...grants, alias],
    });
  }
  return (
    <fieldset disabled={live}>
      <label>
        Agent
        <Choice value={id} onChange={select}>
          {agents.map((n: any) => (
            <option value={n.id} key={n.id}>
              {n.data.name}
            </option>
          ))}
        </Choice>
      </label>
      <div className="models">
        <b>Coding workspace</b>
        <label>
          File access
          <Choice
            value={d.workspace || "off"}
            onChange={(workspace) =>
              patch({
                workspace,
                ...(!["write", "develop"].includes(workspace)
                  ? { outputFile: "", folder: "" }
                  : {}),
              })
            }
          >
            <option value="off">Off</option>
            <option value="read">Read</option>
            <option value="write">Read and write</option>
            <option value="test">Read and test</option>
            <option value="develop">Read, write and test</option>
          </Choice>
        </label>
        {["write", "develop"].includes(d.workspace) && (
          <>
            <label>
              Write folder
              <input
                value={d.folder || ""}
                placeholder="All folders"
                onChange={(e) => patch({ folder: e.target.value })}
              />
            </label>
            <label>
              Save final response as
              <input
                value={d.outputFile || ""}
                placeholder="Optional · frontend/index.html"
                onChange={(e) => patch({ outputFile: e.target.value })}
              />
            </label>
          </>
        )}
        {["test", "develop"].includes(d.workspace) && !d.outputFile && (
          <label>
            <input
              type="checkbox"
              checked={!!d.devContainer}
              onChange={(e) => patch({ devContainer: e.target.checked })}
            />{" "}
            Allow app server tests
          </label>
        )}
        <small>
          {d.outputFile &&
            "A fixed output file replaces interactive workspace tools. Clear the path to use tools instead. "}
          Each run starts with a separate copy of the project. All readers can
          see the whole workspace. Writes, reads and Python tests require
          approval.
        </small>
      </div>
      <div className="modelHeader">
        <b>MCP tools · {grants.length} enabled</b>
        <button
          title="Refresh plugins"
          disabled={busy}
          aria-busy={busy}
          onClick={refresh}
        >
          <RefreshCw />
        </button>
      </div>
      {busy && <small>Discovering Docker tools…</small>}
      {error && <p role="alert">{error}</p>}
      {servers.map((s) => (
        <div className="models" key={s.server}>
          <b>{s.server}</b>
          {s.error && <p role="alert">{s.error}</p>}
          {s.tools.map((t) => (
            <div key={t.alias}>
              <button
                className="access"
                aria-pressed={grants.includes(t.alias)}
                onClick={() => toggle(t.alias)}
              >
                {grants.includes(t.alias) ? <Check /> : <Plus />}
                {t.name}
              </button>
              <small>{t.description}</small>
            </div>
          ))}
        </div>
      ))}
      {!busy &&
        grants
          .filter(
            (x) => !servers.some((s) => s.tools.some((t) => t.alias === x)),
          )
          .map((x) => (
            <button key={x} className="access" onClick={() => toggle(x)}>
              Remove unavailable tool · {x}
            </button>
          ))}
      <details className="fold">
        <summary>Add an MCP server</summary>
        <p>
          Install a trusted Docker image locally. Copy mcp.example.json to
          mcp.local.json in Relay’s project folder, enter the image and its
          stdio arguments, then refresh here. Servers run offline without host
          mounts.
        </p>
      </details>
    </fieldset>
  );
}
