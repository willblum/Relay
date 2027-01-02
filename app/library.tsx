import { Connect, isAgent } from "./automation";
import { useEffect, useRef, useState } from "react";
import {
  Mail,
  Hash,
  GitBranch,
  Globe,
  Code2,
  Clock,
  FileText,
  Upload,
  Trash2,
  Check,
  Plus,
} from "lucide-react";

import { signedFetch } from "./auth";
const base = "http://127.0.0.1:8014";
export const toolNames: Record<string, string> = {
  gmail_search: "Gmail",
  slack_history: "Slack",
  github_issues: "GitHub",
  web_search: "Web search",
  python: "Python",
  clock: "Clock",
};
const cards = [
  [
    "gmail_search",
    Mail,
    "#db4938",
    "Search email snippets",
    "RELAY_GMAIL_TOKEN",
    "Gmail OAuth access token with gmail.readonly",
  ],
  [
    "slack_history",
    Hash,
    "#88368b",
    "Read recent channel messages by ID",
    "RELAY_SLACK_TOKEN",
    "Slack bot token with channels:history or groups:history. Invite the bot to the channel.",
  ],
  [
    "github_issues",
    GitBranch,
    "#b6c4be",
    "List open issues by owner/repository",
    "RELAY_GITHUB_TOKEN",
    "Optional fine-grained token with Issues read access for private repositories.",
  ],
  ["web_search", Globe, "#1973d4", "Search Bing for public information"],
  ["python", Code2, "#008973", "Run a script in an isolated Docker container"],
  ["clock", Clock, "#9a6819", "Read local date and time"],
] as const;
type Doc = { name: string; id: string; count: number };
async function send(uid: string, path: string, body?: object) {
  const res = await signedFetch(uid)(
    base + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  if (!res.ok) {
    const error = await res.json().catch(() => null);
    throw Error(
      typeof error?.detail === "string"
        ? error.detail
        : "Check that PostgreSQL and the API are running.",
    );
  }
  return res.json();
}
export function Library({ mode, w, live, edit, uid }: any) {
  const request = (path: string, body?: object) => send(uid, path, body);
  const docs = mode === "Documents",
    path = "/knowledge/" + w.memoryId;
  const [files, setFiles] = useState<Doc[]>([]),
    [status, setStatus] = useState<Record<string, boolean>>({}),
    [busy, setBusy] = useState("Loading…"),
    [error, warn] = useState("");
  const agents = w.nodes.filter((n: any) => isAgent(n.data.role));
  useEffect(() => {
    request(docs ? path : "/integrations")
      .then((data) => (docs ? setFiles(data) : setStatus(data)))
      .catch((e) => warn(e.message))
      .finally(() => setBusy(""));
  }, [docs, path]);
  function access(key: string, blocked = false) {
    return (
      <div className="grants">
        {agents.map((agent: any) => {
          const data = agent.data,
            ids: string[] = data.documents || [],
            enabled = docs ? ids.includes(key) : !!data[key];
          return (
            <button
              key={agent.id}
              disabled={live || !!busy || (blocked && !enabled)}
              aria-pressed={enabled}
              onClick={() => {
                const changes = docs
                  ? {
                      documents: enabled
                        ? ids.filter((i) => i !== key)
                        : [...ids, key],
                    }
                  : { [key]: !enabled };
                edit({
                  nodes: w.nodes.map((a: any) =>
                    a === agent ? { ...a, data: { ...data, ...changes } } : a,
                  ),
                });
              }}
            >
              {enabled ? <Check /> : <Plus />}
              {data.name}
            </button>
          );
        })}
      </div>
    );
  }
  async function add(file: File) {
    warn("");
    setBusy("Extracting text and indexing locally…");
    try {
      if (file.size > 5 * 1024 * 1024) throw Error("Maximum size is 5 MiB.");
      const content = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(Error("Could not read file"));
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.readAsDataURL(file);
      });
      const doc = await request(path, { name: file.name, content });
      if (doc.warning) warn("Uploaded, but trigger skipped. " + doc.warning);
      setFiles((prev) => [doc, ...prev]);
    } catch (e: any) {
      warn(e.message);
    } finally {
      setBusy("");
    }
  }
  const dialog = useRef<HTMLDialogElement>(null);
  const [target, choose] = useState<Doc | null>(null);
  async function remove(file: Doc) {
    dialog.current?.close();
    setBusy("Removing…");
    warn("");
    try {
      await request(path + "/" + file.id + "/remove", {});
      setFiles(files.filter((f) => f.id !== file.id));
      edit({
        nodes: w.nodes.map((n: any) => ({
          ...n,
          data: {
            ...n.data,
            documents: n.data.documents?.filter((i: string) => i !== file.id),
          },
        })),
      });
    } catch (e: any) {
      warn(e.message);
    } finally {
      setBusy("");
    }
  }
  return (
    <>
      <p>
        {agents.length
          ? "Select agents below each " +
            (docs ? "file" : "tool") +
            " to grant access. Select again to remove access."
          : "Add an agent to grant access."}
      </p>
      {docs ? (
        <label className="upload">
          <Upload />
          Upload document<small>PDF, DOCX, TXT, CSV or MD · 5 MiB max</small>
          <input
            type="file"
            disabled={live || !!busy}
            accept=".pdf,.docx,.txt,.csv,.md"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) add(file);
              e.target.value = "";
            }}
          />
        </label>
      ) : (
        <small>
          External reads and Python require approval for every call. Credentials
          stay on the API server.
        </small>
      )}
      <dialog ref={dialog} aria-labelledby="delete-title">
        <h3 id="delete-title">Delete document?</h3>
        <p>
          Remove <strong>{target?.name}</strong> from this workflow? Past runs
          may still contain excerpts.
        </p>
        <div className="row">
          <button autoFocus onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button
            className="danger"
            disabled={!target || live || !!busy}
            onClick={() => target && remove(target)}
          >
            Delete document
          </button>
        </div>
      </dialog>
      {busy && <p role="status">{busy}</p>}
      {error && <p role="alert">{error}</p>}
      {docs ? (
        <>
          {!files.length && !busy && !error && (
            <p>
              No files yet. Upload a document to make it searchable by agents in
              this workflow.
            </p>
          )}
          {files.map((file) => (
            <section key={file.id}>
              <div>
                <FileText />
                <strong>{file.name}</strong>
                <button
                  title="Delete document"
                  disabled={live || !!busy}
                  onClick={() => {
                    choose(file);
                    dialog.current?.showModal();
                  }}
                >
                  <Trash2 />
                </button>
              </div>
              <small>{file.count} passages · Indexed locally</small>
              {access(file.id)}
            </section>
          ))}
          {agents.flatMap((a: any) =>
            (a.data.documents || [])
              .filter((id: string) => !files.some((f) => f.id === id))
              .map(
                (id: string) =>
                  !busy &&
                  !error && (
                    <section key={a.id + id}>
                      Missing document · {a.data.name}
                      <button
                        disabled={live}
                        onClick={() =>
                          edit({
                            nodes: w.nodes.map((n: any) =>
                              n === a
                                ? {
                                    ...n,
                                    data: {
                                      ...n.data,
                                      documents: n.data.documents.filter(
                                        (x: string) => x !== id,
                                      ),
                                    },
                                  }
                                : n,
                            ),
                          })
                        }
                      >
                        Clear assignment
                      </button>
                    </section>
                  ),
              ),
          )}
          <small>
            Agents use relevant passages automatically during real runs. Outputs
            may quote files and flow to other agents. Only upload trusted
            documents.
          </small>
        </>
      ) : (
        cards.map(([key, Icon, color, description, env, hint]) => {
          const missing = !!env && !status[key] && key !== "github_issues";
          return (
            <section key={key}>
              <div>
                <Icon color={color} />
                <strong>{toolNames[key]}</strong>
                <small>
                  {env
                    ? status[key]
                      ? "Token set"
                      : missing
                        ? "Setup needed"
                        : "Public access"
                    : "Built in"}
                </small>
              </div>
              <p>{description}</p>
              {env && (
                <details>
                  <summary>Connection setup</summary>
                  {hint} Set <code>{env}</code> in the server’s .env file,
                  restart the API and reopen this panel.
                </details>
              )}
              {env && (
                <Connect
                  service={key}
                  uid={uid}
                  reload={() =>
                    request("/integrations")
                      .then(setStatus)
                      .catch((e) => warn(e.message))
                  }
                />
              )}
              {access(key, missing)}
            </section>
          );
        })
      )}
    </>
  );
}
