"use client";
import { useState, useEffect, useRef } from "react";
import Editor, { loader } from "@monaco-editor/react";
import {
  Download,
  Plus,
  Trash2,
  GitBranch,
  Smartphone,
  Monitor,
  RefreshCw,
  X,
  Square,
  Columns2,
  Code2,
  Eye,
} from "lucide-react";
import { signedFetch } from "./auth";
import { Choice } from "./choice";
import { entries, render } from "./preview";
loader.config({ paths: { vs: location.origin + "/relay-editor/vs" } });
type Project = Record<string, string>;
const api = "http://127.0.0.1:8014";
function Importer({ uid, files, apply, close }: any) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [repo, setRepo] = useState(""),
    [ref, setRef] = useState(""),
    [query, search] = useState(""),
    [tree, setTree] = useState<any>(),
    [paths, pick] = useState<string[]>([]),
    [busy, lock] = useState(false),
    [error, warn] = useState("");
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const collisions = paths.filter((p) => Object.hasOwn(files, p));
  async function submit() {
    lock(true);
    warn("");
    try {
      const res = await signedFetch(uid)(api + "/github/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repo,
          ref: tree?.ref || ref,
          paths: tree ? paths : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.detail);
      if (!tree) {
        setTree(data);
        return;
      }
      const next = { ...files, ...data.files };
      validate(next);
      apply(next, paths[0]);
    } catch (e: any) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <dialog ref={dialog} className="repo" onCancel={close}>
      <h3>
        Import from GitHub
        <button title="Close import" onClick={close}>
          <X />
        </button>
      </h3>
      <p>
        Copy selected text files into this draft. Your repository stays
        unchanged. Leave out secrets and review code before previewing.
      </p>
      {!tree ? (
        <>
          <label>
            Repository
            <input
              placeholder="owner/repository or GitHub URL"
              value={repo}
              onChange={(e) => setRepo(e.target.value)}
            />
          </label>
          <label>
            Branch, tag or commit
            <input
              placeholder="Default branch"
              value={ref}
              onChange={(e) => setRef(e.target.value)}
            />
          </label>
        </>
      ) : (
        <>
          <b>
            {repo} · {tree.ref.slice(0, 8)}
          </b>
          <input
            placeholder="Filter files"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <div className="repoList">
            {tree.items
              .filter((x: any) =>
                x.path.toLowerCase().includes(query.toLowerCase()),
              )
              .map((x: any) => (
                <label key={x.path}>
                  <input
                    type="checkbox"
                    checked={paths.includes(x.path)}
                    disabled={
                      busy || (!paths.includes(x.path) && paths.length >= 32)
                    }
                    onChange={(e) =>
                      pick(
                        e.target.checked
                          ? [...paths, x.path]
                          : paths.filter((p) => p !== x.path),
                      )
                    }
                  />
                  {x.path}
                  <small>{(x.size / 1024).toFixed(1)} KB</small>
                </label>
              ))}
            {!tree.items.length && "No supported text files."}
          </div>
          <small>
            {tree.truncated ? "Partial tree · " : ""}
            {paths.length} selected · 32 files and 128 KiB per project
          </small>
          {collisions.length > 0 && (
            <p role="alert">Will replace {collisions.join(", ")}</p>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="row">
        {tree && (
          <button
            disabled={busy}
            onClick={() => {
              setTree(null);
              pick([]);
              search("");
              warn("");
            }}
          >
            Back
          </button>
        )}
        <button
          className="primary"
          disabled={busy || !repo.trim() || (!!tree && !paths.length)}
          onClick={submit}
        >
          {busy ? "Loading…" : tree ? "Import selected" : "Browse files"}
        </button>
      </div>
    </dialog>
  );
}
function validate(files: Project) {
  const paths = Object.keys(files);
  if (paths.length > 32) throw Error("Use at most 32 files.");
  const seen: string[] = [];
  for (const p of paths) {
    const lower = p.toLowerCase();
    if (
      p.length > 120 ||
      p
        .split("/")
        .some(
          (s) =>
            !/^\w[\w.-]*$/.test(s) ||
            s.endsWith(".") ||
            /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s),
        ) ||
      seen.some(
        (x) =>
          x === lower || x.startsWith(lower + "/") || lower.startsWith(x + "/"),
      )
    )
      throw Error("Invalid or conflicting file path: " + p);
    if (files[p].length > 16384 || files[p].includes("\0"))
      throw Error(p + " exceeds text limits.");
    seen.push(lower);
  }
  if (
    JSON.stringify(files).replace(/[^\x20-\x7e]/g, "xxxxxx").length +
      paths.length * 2 >
    131073
  )
    throw Error("Project exceeds 128 KiB.");
}
function Preview({ files, stop }: any) {
  const [selected, set] = useState(""),
    [mobile, phone] = useState(false),
    [tick, reload] = useState(0),
    [html, write] = useState(""),
    [error, warn] = useState("");
  const candidates = entries(files),
    entry = candidates.includes(selected) ? selected : candidates[0];
  const snapshot = JSON.stringify(files);
  useEffect(() => {
    if (!entry) {
      write("");
      return;
    }
    let current = true;
    const timer = setTimeout(
      () =>
        render(JSON.parse(snapshot), entry)
          .then((result) => {
            if (current) {
              write(result);
              warn("");
            }
          })
          .catch((e) => {
            if (current) warn(e.message);
          }),
      350,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [snapshot, entry, tick]);
  return (
    <div className="viewer">
      <div className="viewTop">
        <i />
        Live{" "}
        {entry && (
          <Choice value={entry} onChange={set}>
            {candidates.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </Choice>
        )}
        <button
          title={mobile ? "Desktop width" : "Phone width"}
          onClick={() => phone(!mobile)}
        >
          {mobile ? <Monitor /> : <Smartphone />}
        </button>
        <button title="Reload preview" onClick={() => reload(tick + 1)}>
          <RefreshCw />
        </button>
        <button title="Stop preview" onClick={stop}>
          <Square />
        </button>
      </div>
      {!entry ? (
        <p>Add index.html, main.tsx or App.jsx to see a web app.</p>
      ) : error ? (
        <pre role="alert">{error}</pre>
      ) : html ? (
        <iframe
          key={tick}
          title="Live preview"
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          style={{ maxWidth: mobile ? 375 : "100%" }}
          srcDoc={html}
        />
      ) : (
        <p>Building preview…</p>
      )}
    </div>
  );
}
export default function Files({ uid, run, w, edit, live }: any) {
  const files: Project = run ? run.files || {} : w.files || {};
  const [selected, choose] = useState(""),
    [name, setName] = useState(""),
    [error, warn] = useState(""),
    [importing, open] = useState(false),
    [adding, add] = useState(false),
    [mode, setMode] = useState("Code"),
    [follow, track] = useState(true);
  const paths = Object.keys(files);
  const path = paths.includes(selected)
    ? selected
    : entries(files)[0] || paths[0];
  const editorRef = useRef<
    import("monaco-editor").editor.IStandaloneCodeEditor | null
  >(null);
  const previous = useRef<Project>({});
  const readonly = !!run || live;
  useEffect(() => {
    if (run && follow) {
      const changed = Object.keys(files).filter(
        (p) => previous.current[p] !== files[p],
      );
      if (changed.length) choose(changed.at(-1)!);
    }
    previous.current = files;
  }, [files, run, follow]);
  function change(next: Project) {
    try {
      validate(next);
      warn("");
      edit({ files: next });
      return true;
    } catch (e: any) {
      warn(e.message);
      return false;
    }
  }
  async function download() {
    try {
      const res = await signedFetch(uid)(api + "/runs/" + run.id + "/files");
      if (!res.ok) throw Error();
      const url = URL.createObjectURL(await res.blob()),
        a = document.createElement("a");
      a.href = url;
      a.download = "relay-workspace.zip";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch {
      warn("Could not download files.");
    }
  }
  function create() {
    if (Object.hasOwn(files, name)) return warn("That file already exists.");
    if (change({ ...files, [name]: "" })) {
      choose(name);
      add(false);
      setName("");
    }
  }
  return (
    <div className="files">
      <div className="fileBar">
        <b>{run ? (live ? "Agent files" : "Run files") : "Project"}</b>
        {path && (
          <Choice
            value={path}
            onChange={(p) => {
              choose(p);
              track(false);
            }}
          >
            {paths.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </Choice>
        )}
        {!readonly && (
          <>
            <button title="New file" onClick={() => add(!adding)}>
              <Plus />
            </button>
            <button title="Import from GitHub" onClick={() => open(true)}>
              <GitBranch />
              Import
            </button>
            {path && (
              <button
                title="Remove file"
                onClick={() => {
                  const next = { ...files };
                  delete next[path];
                  change(next);
                }}
              >
                <Trash2 />
              </button>
            )}
          </>
        )}
        {live && (
          <button aria-pressed={follow} onClick={() => track(!follow)}>
            Follow writes
          </button>
        )}
        {run && path && (
          <>
            <button title="Download ZIP" onClick={download}>
              <Download />
            </button>
            {!live && w.memoryId === run.workflow.memoryId && (
              <button
                onClick={() => {
                  setMode("Code");
                  change({ ...files });
                }}
              >
                Edit a copy
              </button>
            )}
          </>
        )}
        <div className="grow" />
        <div className="modes">
          {["Code", "Split", "Preview"].map((m, i) => {
            const Icon = [Code2, Columns2, Eye][i];
            return (
              <button
                key={m}
                title={m}
                aria-pressed={m === mode}
                onClick={() => setMode(m)}
              >
                <Icon />
                {m}
              </button>
            );
          })}
        </div>
      </div>
      {adding && !readonly && (
        <div className="fileBar">
          <input
            autoFocus
            placeholder="src/App.tsx"
            aria-label="New file path"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") create();
              if (e.key === "Escape") add(false);
            }}
          />
          <button onClick={create}>Create file</button>
        </div>
      )}
      {importing && !readonly && (
        <Importer
          uid={uid}
          files={files}
          close={() => open(false)}
          apply={(next: Project, p: string) => {
            setMode("Code");
            change(next);
            choose(p);
            open(false);
          }}
        />
      )}
      {error && <p role="alert">{error}</p>}
      <div className="panes">
        {mode !== "Preview" && (
          <div className="sourcePane">
            {path ? (
              <Editor
                key={(run?.id || "draft") + path}
                path={
                  "file:///relay/" +
                  w.memoryId +
                  "/" +
                  (run?.id || "draft") +
                  "/" +
                  path
                }
                value={files[path]}
                theme="vs-dark"
                beforeMount={(m) => {
                  m.editor.defineTheme("relay", {
                    base: "vs-dark",
                    inherit: true,
                    rules: [],
                    colors: {
                      "editor.background": "#08130F",
                      "editor.lineHighlightBackground": "#10271F",
                      "editorCursor.foreground": "#38FAC0",
                      "editorLineNumber.foreground": "#56796B",
                    },
                  });
                }}
                onMount={(editor, m) => {
                  editorRef.current = editor;
                  m.editor.setTheme("relay");
                  editor.addCommand(
                    m.KeyMod.CtrlCmd | m.KeyCode.KeyS,
                    () => {},
                  );
                }}
                options={{
                  ariaLabel: "File contents",
                  readOnly: readonly,
                  automaticLayout: true,
                  minimap: { enabled: false },
                  fontSize: 13,
                  lineHeight: 21,
                  scrollBeyondLastLine: false,
                  tabSize: 2,
                  wordWrap: "on",
                  padding: { top: 12 },
                  lineNumbersMinChars: 3,
                  stickyScroll: { enabled: false },
                }}
                onChange={(text) => {
                  if (
                    !readonly &&
                    text !== undefined &&
                    text !== files[path] &&
                    !change({ ...files, [path]: text })
                  )
                    editorRef.current?.setValue(files[path]);
                }}
              />
            ) : (
              <p>
                {run
                  ? "Waiting for agent files…"
                  : "Create a file or import a GitHub project. Preview runs project scripts. Only preview trusted code."}
              </p>
            )}
          </div>
        )}
        {mode !== "Code" && (
          <Preview files={files} stop={() => setMode("Code")} />
        )}
      </div>
    </div>
  );
}
