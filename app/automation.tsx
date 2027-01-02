import { useState, useEffect } from "react";
import { Choice } from "./choice";
import { signedFetch } from "./auth";
import { Clock3, Save, Unplug } from "lucide-react";
export const actions: Record<string, string> = {
  "If / Else":
    "Enter text to find. Route outgoing edges with Equals true or Equals false.",
  Switch:
    "Enter cases, one per line. The first case found in the input wins. Use Equals on outgoing edges, including default for no match.",
  Loop: "Map a template over a JSON array of up to 25 items. Use {{input}} for each item.",
  Merge: "Collect matching inputs in workflow order as a JSON array.",
  Delay: "Hold the input, then pass it through.",
  Transform: "Build text using {{input}} for the incoming messages.",
  "Human approval": "Show the incoming text for review before passing it on.",
  Python:
    "Use inputs (a list of strings) and print the result. Requires approval and Docker.",
  "HTTP request":
    "GET a fixed HTTPS URL after approval. The server must allow its host in RELAY_HTTP_HOSTS.",
  Database:
    "Read or replace a local encrypted record by key in this workflow. Writes require approval.",
  Subworkflow:
    "Run another saved workflow with this input after approval. Nested calls are disabled.",
};
export const isAgent = (role: string) =>
  !["Tests", "Trigger", ...Object.keys(actions)].includes(role);
export function ActionSettings({ d, patch, drafts, w }: any) {
  const role = d.role;
  return (
    <div className="models">
      <b>{role}</b>
      <p>{actions[role]}</p>
      {role === "Delay" ? (
        <label>
          Seconds
          <input
            type="number"
            min="1"
            max="3600"
            value={d.seconds ?? ""}
            onChange={(e) => patch({ seconds: +e.target.value })}
          />
        </label>
      ) : role === "Subworkflow" ? (
        <label>
          Saved workflow
          <Choice value={d.value || ""} onChange={(value) => patch({ value })}>
            <option value="">Select workflow</option>
            {drafts
              .filter((x: any) => x.memoryId !== w.memoryId)
              .map((x: any) => (
                <option key={x.memoryId} value={x.memoryId}>
                  {x.name}
                </option>
              ))}
          </Choice>
        </label>
      ) : (
        !["Merge", "Human approval"].includes(role) && (
          <>
            {role === "Database" && (
              <label>
                Operation
                <Choice
                  value={d.operation}
                  onChange={(operation) => patch({ operation })}
                >
                  <option value="read">Read</option>
                  <option value="write">Write</option>
                </Choice>
              </label>
            )}
            <label>
              {(
                {
                  Python: "Python script",
                  Database: "Record key",
                  Switch: "Cases",
                  "If / Else": "Contains",
                  "HTTP request": "HTTPS URL",
                } as Record<string, string>
              )[role] || "Template"}
              <textarea
                spellCheck={false}
                maxLength={4000}
                value={d.value ?? ""}
                onChange={(e) => patch({ value: e.target.value })}
              />
            </label>
          </>
        )
      )}
    </div>
  );
}
const base = "http://127.0.0.1:8014";
export function Automation({ uid, w }: any) {
  const [kind, set] = useState("interval"),
    [repo, repository] = useState(""),
    [minutes, period] = useState(60),
    [at, clock] = useState("09:00"),
    [info, update] = useState<any>(),
    [busy, lock] = useState(false),
    [error, warn] = useState(""),
    [secret, reveal] = useState("");
  const call = signedFetch(uid),
    url = base + "/automation/" + w.memoryId;
  async function refresh() {
    const r = await call(url);
    if (!r.ok) throw Error("Cannot load trigger settings");
    const data = await r.json();
    update(data);
    if (data.trigger) {
      set(data.trigger.kind);
      repository(data.trigger.repo || "");
      if (data.trigger.kind === "interval") period(data.trigger.period / 60);
      if (data.trigger.kind === "daily")
        clock(new Date(data.trigger.due * 1000).toISOString().slice(11, 16));
    }
  }
  useEffect(() => {
    refresh().catch((e) => warn(e.message));
    const timer = setInterval(
      () =>
        call(url)
          .then((r) => (r.ok ? r.json() : null))
          .then((x) => {
            if (x) update(x);
          })
          .catch(() => warn("Unable to check worker")),
      15000,
    );
    return () => clearInterval(timer);
  }, [url]);
  async function save(mode: string) {
    lock(true);
    warn("");
    try {
      const r = await call(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: mode, minutes, at, repo, workflow: w }),
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.detail);
      reveal(data.secret || "");
      await refresh();
    } catch (e: any) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <div className="models automation">
      <div className="modelHeader">
        <b>Automatic runs</b>
        <Clock3 size={16} />
      </div>
      <small>
        {info?.online
          ? "Worker online"
          : info
            ? "Worker offline · runs will queue"
            : "Checking worker…"}
      </small>
      {info && (
        <p role="status">
          {info.trigger
            ? "Published · " + info.trigger.kind
            : "Manual runs only"}
          {info.trigger?.due && (
            <>
              <br />
              Next · {new Date(info.trigger.due * 1000).toLocaleString()}
            </>
          )}
        </p>
      )}
      <label>
        Start when
        <Choice value={kind} onChange={set}>
          <option value="interval">Every interval</option>
          <option value="daily">Daily at a time</option>
          <option value="webhook">Webhook received</option>
          <option value="gmail_search">New Gmail inbox message</option>
          <option value="github_issues">New GitHub issue</option>
          <option value="upload">Document uploaded</option>
        </Choice>
      </label>
      {info?.trigger?.error && <p role="alert">{info.trigger.error}</p>}
      {kind === "github_issues" && (
        <label>
          Public repository
          <input
            placeholder="owner/repository"
            value={repo}
            onChange={(e) => repository(e.target.value)}
          />
        </label>
      )}
      {["github_issues", "gmail_search"].includes(kind) && (
        <p>
          Publishing authorizes a check every minute using your OAuth
          connection. New IDs are batched into one run. Reading content still
          requires tool approval.
        </p>
      )}
      {kind === "interval" && (
        <label>
          Minutes
          <input
            type="number"
            min={1}
            max={43200}
            value={minutes}
            onChange={(e) => period(+e.target.value)}
          />
        </label>
      )}
      {kind === "daily" && (
        <label>
          Time (UTC)
          <input
            type="time"
            value={at}
            onChange={(e) => clock(e.target.value)}
          />
        </label>
      )}
      {kind === "webhook" && (
        <p>
          POST JSON to {base}/hooks with Authorization: Bearer TOKEN. Publishing
          rotates the token.
        </p>
      )}
      {kind === "upload" && (
        <p>
          Pass file metadata only. Document access stays under your control.
        </p>
      )}
      <small>
        Publishes a snapshot. Publish again to replace it with your edits.
        Automatic runs can incur charges.
      </small>
      <button
        className="access"
        disabled={busy || !info}
        onClick={() => save(kind)}
      >
        <Save />
        {info?.trigger ? "Replace trigger" : "Publish trigger"}
      </button>
      {info?.trigger && (
        <button disabled={busy} onClick={() => save("off")}>
          <Unplug />
          Disable trigger
        </button>
      )}
      {secret && (
        <label>
          Copy token now · shown once
          <input readOnly value={secret} onFocus={(e) => e.target.select()} />
        </label>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
export function Connect({ service, uid, reload }: any) {
  const [config, set] = useState<any>(),
    [busy, lock] = useState(false),
    [error, warn] = useState("");
  const call = signedFetch(uid);
  async function refresh() {
    const r = await call(base + "/oauth");
    if (!r.ok) throw Error("Connection settings unavailable");
    set((await r.json())[service]);
  }
  useEffect(() => {
    refresh().catch((e) => warn(e.message));
    function done(e: StorageEvent) {
      if (e.key === "relay-linked") {
        refresh().catch((e) => warn(e.message));
        reload();
      }
    }
    window.addEventListener("storage", done);
    return () => window.removeEventListener("storage", done);
  }, []);
  async function change() {
    const popup = config.linked ? null : window.open("about:blank", "_blank");
    lock(true);
    warn("");
    try {
      if (!config.linked && !popup) throw Error("Allow popups to connect.");
      const res = await call(
        base + "/oauth/" + service + (config.linked ? "/disconnect" : "/start"),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        },
      );
      const data = await res.json();
      if (!res.ok) throw Error(data.detail);
      if (popup) {
        popup.opener = null;
        popup.location.replace(data.url);
      } else {
        await refresh();
        reload();
      }
    } catch (e: any) {
      popup?.close();
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  const vendor = (
    {
      gmail_search: "GOOGLE",
      github_issues: "GITHUB",
      slack_history: "SLACK",
    } as Record<string, string>
  )[service];
  return (
    <>
      {config && (
        <>
          <button
            className="access"
            disabled={busy || (!config.ready && !config.linked)}
            onClick={change}
          >
            {config.linked
              ? "Disconnect OAuth"
              : config.ready
                ? "Connect with OAuth"
                : "OAuth setup required"}
          </button>
          {!config.ready && (
            <small>
              Set RELAY_{vendor}_CLIENT_ID and RELAY_{vendor}_CLIENT_SECRET in
              .env. Callback · {config.redirect}
            </small>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
