"use client";
import dynamic from "next/dynamic";
const Files = dynamic(() => import("./project"), {
  ssr: false,
  loading: () => <p>Loading editor…</p>,
});
import { PluginPanel, reviews } from "./coding";
import { Puzzle, FileCode2 } from "lucide-react";
import { Output, useConsoleSize } from "./console";
import { Automation, ActionSettings, actions, isAgent } from "./automation";
import { Choice } from "./choice";
import { Problem } from "./problem";
import { useState, useEffect, useRef } from "react";
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Handle,
  Position,
  addEdge,
  applyNodeChanges,
  applyEdgeChanges,
  ReactFlowProvider,
  useReactFlow,
  useViewport,
} from "@xyflow/react";
import {
  Workflow,
  History,
  Settings2,
  Plus,
  Minus,
  Maximize,
  Play,
  Square,
  ChevronDown,
  ChevronUp,
  CloudCheck,
  MousePointer2,
  Hand,
  Undo2,
  Redo2,
  Ellipsis,
  Zap,
  Activity,
  Timer,
  X,
  Trash2,
  CircleHelp,
  ShieldCheck,
  Box,
  Terminal,
  LayoutGrid,
  CheckSquare,
} from "lucide-react";

import { checks, TestSettings, Reports } from "./feedback";
import { FlaskConical } from "lucide-react";
import { Models, label as modelLabel } from "./models";
const local = "llama3.2:3b";
const roles: any = {
  Manager: [
    "#c4acff",
    "#35284a",
    "001000100/101111101/111111111/111111111/111111111/011111110/001101100",
  ],
  Researcher: [
    "#8fcfff",
    "#18384b",
    "000010000/000111000/011111110/111111111/111111111/101111101/001000100",
  ],
  Analyst: [
    "#58f7bd",
    "#124738",
    "001000100/000101000/011111110/111111111/111111111/011111110/010101010",
  ],
  Writer: [
    "#ff9ec9",
    "#482739",
    "000011000/001111100/011111110/111111111/111111111/111111111/101010101",
  ],
  Agent: [
    "#ffcb76",
    "#47361c",
    "000010000/011111110/011111110/111111111/111111111/011111110/001000100",
  ],
  Tests: [
    "#5afbd1",
    "#134137",
    "001111100/000101000/000101000/001111100/010000010/100111001/111111111",
  ],
  Trigger: ["#42ffbb", "#154433", ""],
};
function Avatar({ role }: { role: string }) {
  const [color, background, pixels] = roles[role] || roles.Tests;
  return (
    <span className="avatar" style={{ background, color }}>
      {role === "Trigger" ? (
        <Zap fill="currentColor" size={22} />
      ) : (
        <svg width="27" viewBox="0 0 9 7" shapeRendering="crispEdges">
          {pixels
            .split("/")
            .map((s: string, y: number) =>
              s
                .split("")
                .map(
                  (b, x) =>
                    b === "1" && (
                      <rect
                        key={x + "," + y}
                        x={x}
                        y={y}
                        width="1"
                        height="1"
                        fill={
                          y === 3 && (x === 2 || x === 6)
                            ? "white"
                            : "currentColor"
                        }
                      />
                    ),
                ),
            )}
        </svg>
      )}
    </span>
  );
}
function Card({ data: d, selected }: any) {
  let trigger = d.role === "Trigger";
  return (
    <div className={"card " + (selected ? "selected " : "") + d.state}>
      {!trigger && <Handle type="target" position={Position.Left} />}
      <div className="row">
        <Avatar role={d.role} />
        <div className="grow">
          <strong>{d.name}</strong>
          <small>
            {d.role === "Tests"
              ? "Test gate"
              : trigger
                ? "Trigger"
                : actions[d.role]
                  ? "Workflow node"
                  : d.role + " agent"}
          </small>
        </div>
        <Ellipsis className="dots" size={17} />
      </div>
      <div className="foot">
        {trigger ? <MousePointer2 size={15} /> : <Box size={15} />}
        <span className="grow" title={modelLabel(d)}>
          {trigger
            ? "Workflow start"
            : d.state === "blocked"
              ? "Needs review"
              : d.role === "Tests"
                ? "Docker · " + (d.maxFixes ?? 2) + " fixes"
                : actions[d.role]
                  ? d.role
                  : modelLabel(d)}
        </span>
        {d.approval && <ShieldCheck size={15} />}
        {d.attempt > 1 && <b>×{d.attempt}</b>}
        <i />
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
const types = { agent: Card };
function make(
  id: string,
  x: number,
  y: number,
  name: string,
  role: string,
  instructions: string,
) {
  return {
    id,
    type: "agent",
    position: { x, y },
    data: {
      name,
      role,
      instructions,
      model: local,
      shared: false,
      approval: false,
      clock: false,
      ...(role === "Tests" ? checks : {}),
      ...(actions[role]
        ? {
            seconds: 5,
            operation: "read",
            value:
              role === "Python"
                ? "print(inputs[0])"
                : ["Loop", "Transform"].includes(role)
                  ? "{{input}}"
                  : "",
          }
        : {}),
    },
  };
}
function routingExample() {
  const step = (
    id: string,
    x: number,
    y: number,
    name: string,
    role: string,
    value = "",
  ) => {
    const n = make(id, x, y, name, role, "");
    return { ...n, data: { ...n.data, value } };
  };
  return {
    name: "Support triage",
    task: "Urgent request from a customer",
    nodes: [
      step("start", 0, 110, "New request", "Trigger"),
      step("check", 310, 110, "Contains urgent?", "If / Else", "urgent"),
      step(
        "high",
        620,
        0,
        "Priority queue",
        "Transform",
        "Escalate to support",
      ),
      step(
        "normal",
        620,
        220,
        "Standard queue",
        "Transform",
        "Add to regular inbox",
      ),
      step("review", 930, 110, "Review routing", "Human approval"),
    ],
    edges: [
      { id: "start-check", source: "start", target: "check" },
      ...["high", "normal"].flatMap((id, i) => [
        {
          id: "route-" + id,
          source: "check",
          target: id,
          label: i ? "false" : "true",
          data: { op: "equals", term: i ? "false" : "true" },
        },
        { id: id + "-review", source: id, target: "review" },
      ]),
    ],
  };
}
function example() {
  const dev = (
    id: string,
    y: number,
    name: string,
    instructions: string,
    demoOutputs: string[],
  ) => {
    const n = make(id, 319, y, name, "Agent", instructions);
    return { ...n, data: { ...n.data, model: "Simulation", demoOutputs } };
  };
  const reviewer = make(
    "ship",
    968,
    110,
    "Reviewer",
    "Writer",
    "Summarize the verified changes.",
  );
  const gate = make("qa", 643, 110, "Save tests", "Tests", "");
  return {
    name: "Save form · Feedback demo",
    task: "Build a Save button and its success response. Return only the requested artifact.",
    nodes: [
      make("start", 0, 110, "Start", "Trigger", ""),
      dev(
        "ui",
        0,
        "Frontend developer",
        "Return only HTML for a Save button.",
        ["<div>Save</div>", "<button>Save</button>"],
      ),
      dev(
        "api",
        220,
        "Backend developer",
        'Return only JSON with a boolean "saved" field set to true.',
        ['{"saved":true}'],
      ),
      { ...gate, data: { ...gate.data, frontend: "ui", backend: "api" } },
      { ...reviewer, data: { ...reviewer.data, model: "Simulation" } },
    ],
    edges: [
      ["start", "ui"],
      ["start", "api"],
      ["ui", "qa"],
      ["api", "qa"],
      ["qa", "ship"],
    ].map(([source, target]) => ({ source, target, id: source + target })),
  };
}
function containerExample() {
  const w = codingExample();
  w.name = "Full stack · Container lab";
  w.task =
    "Build a real Save button in frontend/index.html and implement save() returning {'saved': True} in backend/app.py. Return only the assigned file.";
  w.files = {
    "relay.json": JSON.stringify(
      { frontend: ["node", "web.cjs"], backend: ["python", "server.py"] },
      null,
      2,
    ),
    "package.json": JSON.stringify({ dependencies: { express: "5.1.0" } }),
    "requirements.txt": "flask==3.1.2",
    "web.cjs": `const express = require("express")
const app = express()
app.use(express.static("frontend"))
app.post("/save", async (_, res) => {
 const result = await fetch("http://127.0.0.1:8000/save", {method:"POST"})
 res.json(await result.json())
})
app.listen(3000,"127.0.0.1")`,
    "server.py": `from flask import Flask
from backend.app import save
app=Flask(__name__)
app.post("/save")(save)
app.run(port=8000)`,
  };
  w.nodes[1].data.demoOutputs = [
    "<div>Save</div>",
    `<button onclick="fetch('/save',{method:'POST'}).then(r=>r.json()).then(data=>this.textContent=data.saved?'Saved':'Retry')">Save</button>`,
  ];
  Object.assign(w.nodes[3].data, {
    devContainer: true,
    frontendTest: `from urllib.request import urlopen
html=urlopen("http://127.0.0.1:3000/").read()
assert b"<button" in html, "Use a real Save button"
print("Save button served")`,
    backendTest: `from urllib.request import urlopen
import json
def saved(port):
    response=urlopen(f"http://127.0.0.1:{port}/save",data=b"")
    return json.load(response)["saved"]
assert saved(8000) is True and saved(3000) is True, "Expected saved=true"
print("Direct and proxied POST passed")`,
  });
  return w;
}
function codingExample() {
  const w: any = example();
  w.name = "Save form · Coding lab";
  w.task =
    "Build an HTML Save button and a Python save() function returning a dictionary with saved set to True. Return just the requested file.";
  Object.assign(w.nodes[1].data, {
    workspace: "write",
    folder: "frontend",
    outputFile: "frontend/index.html",
  });
  Object.assign(w.nodes[2].data, {
    workspace: "write",
    folder: "backend",
    outputFile: "backend/app.py",
    instructions: "Implement save() in Python. Return just Python code.",
    demoOutputs: ["def save():\n    return {'saved': True}"],
  });
  Object.assign(w.nodes[3].data, {
    fileTests: true,
    frontendTest:
      "from pathlib import Path\nhtml = Path('frontend/index.html').read_text()\nassert '<button' in html and 'Save' in html, 'Use a real Save button'",
    backendTest:
      "from backend.app import save\nassert save() == {'saved': True}, 'Return saved as True'",
  });
  return w;
}
const seed = {
  name: "Market research",
  task: "Assess the market for an AI meeting assistant for small businesses. Identify opportunities, risks, and a practical launch recommendation.",
  nodes: [
    make("1", 0, 110, "Start", "Trigger", ""),
    make(
      "2",
      305,
      110,
      "Planner",
      "Manager",
      "Turn the request into a short research plan. Assign separate research and analysis tasks.",
    ),
    make(
      "3",
      625,
      0,
      "Researcher",
      "Researcher",
      "Follow the research plan. Summarize customer needs and competitors from existing knowledge. Flag uncertain claims.",
    ),
    make(
      "4",
      625,
      220,
      "Analyst",
      "Analyst",
      "Follow the plan. Analyze risks, pricing and opportunities. Label assumptions.",
    ),
    make(
      "5",
      945,
      110,
      "Report writer",
      "Writer",
      "Combine both findings into an executive brief with a launch recommendation.",
    ),
  ],
  edges: ["12", "23", "24", "35", "45"].map((id) => ({
    id,
    source: id[0],
    target: id[1],
  })),
};
import { Library, toolNames } from "./library";
import { Blocks, BookOpen } from "lucide-react";
const api = "http://127.0.0.1:8014/runs";
const draftApi = "http://127.0.0.1:8014/drafts";
function Zoom() {
  const f = useReactFlow(),
    { zoom } = useViewport();
  return (
    <div className="zoom bar">
      <button title="Zoom out" onClick={() => f.zoomOut()}>
        <Minus />
      </button>
      {Math.round(zoom * 100)}%
      <button title="Zoom in" onClick={() => f.zoomIn()}>
        <Plus />
      </button>
      <em />
      <button
        title="Fit workflow"
        onClick={() => f.fitView({ padding: 0.09, maxZoom: 1.15 })}
      >
        <Maximize />
      </button>
    </div>
  );
}
import { Auth, Account, signedFetch } from "./auth";
import type { User } from "@supabase/supabase-js";
export default function Page() {
  return (
    <Auth>
      {(user) => (
        <ReactFlowProvider key={user.id}>
          <Studio user={user} />
        </ReactFlowProvider>
      )}
    </Auth>
  );
}
function Studio({ user }: { user: User }) {
  const apiFetch = signedFetch(user.id);
  const [w, set] = useState<any>(seed),
    [panel, show] = useState(""),
    [runs, history] = useState<any[]>([]),
    [view, select] = useState(""),
    [hand, pan] = useState(false),
    [tab, switchTab] = useState("Activity"),
    [open, expand] = useState(true),
    [online, connect] = useState(false),
    [error, warn] = useState(""),
    [ready, init] = useState(false);
  const dock = useConsoleSize(open, expand);
  const [pluginAgent, setPluginAgent] = useState("");
  const [sync, setSync] = useState("Waiting for sync");
  const [drafts, setDrafts] = useState<any[]>([]);
  const queue = useRef(Promise.resolve());
  const past = useRef<any[]>([]),
    future = useRef<any[]>([]),
    f = useReactFlow(),
    area = useRef<HTMLDivElement>(null);
  const r =
      view === "draft" ? undefined : runs.find((a) => a.id === view) || runs[0],
    live = ["Queued", "Running", "Approval", "Paused"].includes(
      runs[0]?.status,
    ),
    active = live ? runs[0] : r;
  const node = w.nodes.find((a: any) => a.id === panel),
    d = node?.data;
  const edge = w.edges.find((e: any) => "route:" + e.id === panel);
  function route(change: any) {
    const data = { ...edge.data, ...change };
    edit({
      edges: w.edges.map((e: any) =>
        e === edge
          ? {
              ...e,
              data,
              label:
                data.op === "always"
                  ? ""
                  : data.op + " " + (data.term || "").slice(0, 18),
            }
          : e,
      ),
    });
  }
  useEffect(() => {
    if (!panel) return;
    function dismiss(event: KeyboardEvent) {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !document.querySelector("dialog[open],.choiceMenu,.accountMenu")
      )
        show("");
    }
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [panel]);
  const review = useRef<HTMLDialogElement>(null);
  const requestVersion = useRef(0);
  async function refresh() {
    const version = ++requestVersion.current;
    try {
      const response = await apiFetch(api);
      if (!response.ok) throw Error();
      const data = await response.json();
      if (version !== requestVersion.current) return;
      history(data);
      if (
        data[0]?.source &&
        ["Queued", "Running", "Approval", "Paused"].includes(data[0].status)
      )
        select(data[0].id);
      connect(true);
    } catch {
      if (version === requestVersion.current) connect(false);
    }
  }
  useEffect(() => {
    let disposed = false;
    apiFetch(draftApi)
      .then(async (res) => {
        if (!res.ok) throw Error();
        const list = await res.json();
        if (disposed) return;
        setDrafts(list);
        set(list[0] ?? { ...seed, memoryId: crypto.randomUUID() });
        select("draft");
        init(true);
      })
      .catch(() => {
        if (!disposed) warn("Could not load your workspace. Refresh to retry.");
      });
    refresh();
    const t = setInterval(refresh, 8000);
    return () => {
      disposed = true;
      clearInterval(t);
    };
  }, []);
  useEffect(() => {
    if (!live) return;
    const t = setInterval(refresh, 1800);
    return () => clearInterval(t);
  }, [live]);
  useEffect(() => {
    if (!ready) return;
    const body = JSON.stringify(w);
    setSync("Saving…");
    let current = true;
    const timer = setTimeout(() => {
      queue.current = queue.current.then(async () => {
        try {
          const response = await apiFetch(draftApi + "/" + w.memoryId, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body,
          });
          if (!response.ok) throw Error();
          setDrafts((prev) => [
            w,
            ...prev.filter((d) => d.memoryId !== w.memoryId),
          ]);
          if (current) setSync("Saved to Supabase");
        } catch {
          if (current) setSync("Unsaved · check connection");
        }
      });
    }, 500);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [w, ready]);
  function remember() {
    past.current = [...past.current.slice(-50), w];
    future.current = [];
  }
  function edit(changes: any) {
    select("draft");
    remember();
    set({ ...w, ...changes });
  }
  function patch(change: any) {
    edit({
      nodes: w.nodes.map((a: any) =>
        a === node ? { ...a, data: { ...d, ...change } } : a,
      ),
    });
  }
  function restore(back: boolean) {
    select("draft");
    const [from, to] = back ? [past, future] : [future, past];
    if (from.current.length) {
      to.current.push(w);
      set(from.current.pop());
      show("");
    }
  }
  function add(role = "Agent", template?: any) {
    let id = crypto.randomUUID(),
      rect = area.current!.getBoundingClientRect();
    let p = f.screenToFlowPosition({
      x: rect.left + rect.width * 0.38,
      y: rect.top + rect.height * 0.73,
    });
    edit({
      nodes: [
        ...w.nodes,
        {
          ...make(
            id,
            p.x,
            p.y,
            template?.name ??
              (actions[role] ? role : "New " + role.toLowerCase()),
            role,
            role === "Tests"
              ? ""
              : "Complete the assigned task based on the incoming messages.",
          ),
          ...(template
            ? {
                data: {
                  ...template,
                  plugins: [],
                  workspace: "off",
                  outputFile: "",
                  folder: "",
                  documents: [],
                  shared: false,
                  remember: false,
                  web_search: false,
                  clock: false,
                  python: false,
                  github_issues: false,
                  gmail_search: false,
                  slack_history: false,
                },
              }
            : {}),
        },
      ],
    });
    show(id);
  }
  const [sending, send] = useState(false);
  async function run(action = "", spec = w) {
    if (sending) return;
    send(true);
    warn("");
    try {
      const response = await apiFetch(
        api + (action ? "/" + active.id + "/" + action : ""),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(action ? { ticket: pending?.ticket } : spec),
        },
      );
      const data = await response.json();
      if (!response.ok) throw Error(data.detail);
      history((previous) => [
        data,
        ...previous.filter((run) => run.id !== data.id),
      ]);
      select(data.id);
      show("");
      expand(true);
      if (tab !== "Files") switchTab("Activity");
      await refresh();
    } catch (e: any) {
      expand(true);
      warn(e.message);
    } finally {
      send(false);
    }
  }
  const events = active?.events || [],
    waiting = active?.waiting[0],
    pending = active?.pending?.[waiting],
    tool = pending && pending.name !== "agent",
    status = active?.status || "Idle";
  const canvasRun =
    active?.workflow.memoryId === w.memoryId ? active : undefined;
  const visibleEvents = events.filter(
    (e: any) => tab === "Activity" || e.kind === "output",
  );
  const nodes = w.nodes.map((n: any) => ({
    ...n,
    data: {
      ...n.data,
      attempt: canvasRun?.attempts?.[n.id],
      state:
        status === "Needs review" &&
        canvasRun?.rounds?.[n.id] &&
        !canvasRun.outputs[n.id]
          ? "blocked"
          : canvasRun?.outputs[n.id]
            ? "done"
            : canvasRun?.working.includes(n.id)
              ? "busy"
              : "",
    },
  }));
  function load(spec: any) {
    edit({ ...spec, memoryId: spec.memoryId || crypto.randomUUID() });
    show("");
    setTimeout(() => f.fitView({ padding: 0.09, maxZoom: 1.15 }), 100);
  }
  if (!ready && error)
    return <Problem code={503} retry={() => location.reload()} />;
  if (!ready)
    return (
      <main className="auth">
        <p>{error || "Opening your workspace…"}</p>
        <Account user={user} />
      </main>
    );
  return (
    <main>
      {tool && (
        <dialog key={pending.ticket} ref={review}>
          <h3>
            Review {pending.name} ·{" "}
            {
              active.workflow.nodes.find((n: any) => n.id === waiting)?.data
                .name
            }
          </h3>
          <p>
            {reviews[pending.name]
              ? reviews[pending.name]
              : pending.name === "approval"
                ? "Review this input before releasing it to the next step."
                : pending.name === "https_get"
                  ? "Send a GET request to this address?"
                  : pending.name === "record"
                    ? "Replace this workflow record?"
                    : pending.name === "subworkflow"
                      ? "Run this saved workflow with the following configuration?"
                      : pending.name === "tests"
                        ? "Run these Python checks in isolated Docker containers against the displayed outputs. Only approve trusted checks."
                        : pending.name === "web_search"
                          ? "This query will be sent to Bing. Check for private information."
                          : pending.name !== "python"
                            ? "Read from " +
                              toolNames[pending.name] +
                              ". The arguments below go to this service. Results enter the model context and may appear in saved outputs."
                            : "Run this Python code in a temporary Docker container with networking disabled."}
          </p>
          {reviews[pending.name] ? (
            Object.entries(pending.args).map(([k, v]: any) => (
              <div key={k}>
                <b>{k}</b>
                {typeof v === "object" && v !== null ? (
                  Object.entries(v).map(([key, text]: any) => (
                    <div key={key}>
                      <small>{key}</small>
                      <pre>
                        {typeof text === "string"
                          ? text
                          : JSON.stringify(text, null, 2)}
                      </pre>
                    </div>
                  ))
                ) : (
                  <pre>{String(v)}</pre>
                )}
              </div>
            ))
          ) : pending.name === "tests" ? (
            Object.entries(pending.args.suites).map(([side, code]: any) => (
              <div key={side}>
                <b>{side} test</b>
                <pre>{code}</pre>
                <b>Current output</b>
                <pre>{pending.args.outputs[side]}</pre>
              </div>
            ))
          ) : (
            <pre>{JSON.stringify(pending.args, null, 2)}</pre>
          )}
          <div className="row">
            <button disabled={sending} onClick={() => run("stop")}>
              Reject and stop
            </button>
            <button
              className="primary"
              disabled={sending}
              onClick={() => {
                review.current?.close();
                run("approve");
              }}
            >
              {pending.name === "tests" ? "Run tests" : "Approve"}
            </button>
          </div>
        </dialog>
      )}
      <header>
        <div className="brand">
          <b className="logo">
            <u />
            <u />
            <u />
          </b>
          Relay
        </div>
        <em />
        <button className="title" onClick={() => show("Workflow")}>
          {w.name}
          <ChevronDown />
        </button>
        <div className="grow" />
        <span className="saved">
          <CloudCheck />
          {sync}
        </span>
        <em />
        <button
          title="Undo"
          disabled={!past.current.length || live || sending}
          onClick={() => restore(true)}
        >
          <Undo2 />
        </button>
        <button
          title="Redo"
          disabled={!future.current.length || live || sending}
          onClick={() => restore(false)}
        >
          <Redo2 />
        </button>
        {live ? (
          <>
            <button disabled={sending} onClick={() => run("stop")} title="Stop">
              <Square />
            </button>
            <button
              className="primary"
              disabled={sending || status === "Queued"}
              onClick={() =>
                tool
                  ? review.current?.showModal()
                  : run(
                      waiting
                        ? "approve"
                        : status === "Paused"
                          ? "resume"
                          : "pause",
                    )
              }
            >
              {status === "Queued"
                ? "Queued"
                : sending
                  ? "Updating..."
                  : tool
                    ? "Review " + pending.name
                    : waiting
                      ? "Approve " +
                        active.workflow.nodes.find((n: any) => n.id === waiting)
                          ?.data.name
                      : status === "Paused"
                        ? "Resume"
                        : "Pause"}
            </button>
          </>
        ) : (
          <button
            className="primary"
            disabled={sending}
            aria-busy={sending}
            onClick={() => run()}
          >
            <Play size={15} fill="currentColor" />
            {sending ? "Starting..." : "Run workflow"}
          </button>
        )}
      </header>
      <div className="body">
        <nav>
          {[
            ["Canvas", Workflow],
            ["Code studio", FileCode2],
            ["Agents", LayoutGrid],
            ["Documents", BookOpen],
            ["Tool library", Blocks],
            ["Plugins", Puzzle],
            ["History", History],
            ["Workflow", Settings2],
            ["Help", CircleHelp],
          ].map(([label, Icon]: any) => (
            <button
              key={label}
              title={label}
              className={(panel || "Canvas") === label ? "on" : ""}
              aria-pressed={(panel || "Canvas") === label}
              onClick={() => {
                if (label === "Code studio") {
                  show("");
                  switchTab("Files");
                  dock.maximize();
                  return;
                }
                if (label === "Canvas" && dock.full) dock.restore();
                if (label === "Plugins") setPluginAgent("");
                show(label === "Canvas" || label === panel ? "" : label);
              }}
            >
              <Icon />
            </button>
          ))}
          <Account user={user} />
        </nav>
        <article>
          <div className="canvas" ref={area} inert={dock.full}>
            {ready && (
              <ReactFlow
                nodes={nodes}
                edges={w.edges}
                nodeTypes={types}
                fitView
                fitViewOptions={{ padding: 0.09, maxZoom: 1.15 }}
                minZoom={0.2}
                nodesDraggable={!hand && !live && !sending}
                nodesConnectable={!live && !sending}
                panOnDrag={hand ? true : [1, 2]}
                selectionOnDrag={!hand}
                deleteKeyCode={live || sending ? null : ["Backspace", "Delete"]}
                onNodeDragStart={remember}
                onNodesChange={(c) =>
                  set((a: any) => ({
                    ...a,
                    nodes: applyNodeChanges(c, a.nodes),
                  }))
                }
                onEdgesChange={(c) =>
                  set((a: any) => ({
                    ...a,
                    edges: applyEdgeChanges(c, a.edges),
                  }))
                }
                onEdgeClick={(_, e) => show("route:" + e.id)}
                onConnect={(c) => edit({ edges: addEdge(c, w.edges) })}
                onNodeClick={(_, n) => !hand && show(n.id)}
                onPaneClick={() => show("")}
                defaultEdgeOptions={{
                  style: { stroke: "#72d4b2", strokeWidth: 1.7 },
                }}
              >
                <Background
                  variant={BackgroundVariant.Lines}
                  gap={48}
                  lineWidth={1}
                  color="#8ffcd315"
                />
                <Zoom />
              </ReactFlow>
            )}
            <div className="toolbar bar">
              <button
                title="Select"
                className={!hand ? "on" : ""}
                onClick={() => pan(false)}
              >
                <MousePointer2 fill="currentColor" />
              </button>
              <button
                title="Pan"
                className={hand ? "on" : ""}
                onClick={() => pan(true)}
              >
                <Hand />
              </button>
              <em />
              <button disabled={live || sending} onClick={() => add()}>
                <Plus />
                Add agent
              </button>
              <button
                title="Add Tests node"
                disabled={live || sending}
                onClick={() => add("Tests")}
              >
                <FlaskConical />
                Tests
              </button>
            </div>
            <button className="task bar" onClick={() => show("Workflow")}>
              <CheckSquare />
              Workflow task
            </button>
          </div>
          <section className="dock" style={dock.style} aria-label="Run console">
            {dock.grip}
            <div className="tabs">
              {["Activity", "Tasks", "Tests", "Output", "Files", "Usage"].map(
                (s, i) => (
                  <button
                    className={s === tab ? "tab" : ""}
                    key={s}
                    onClick={() => {
                      if (s === "Files" && !dock.full) dock.enlarge();
                      switchTab(s);
                      expand(true);
                    }}
                  >
                    {i === 0 && <Activity />}
                    {s}
                  </button>
                ),
              )}
              <div className="grow" />
              <span className="status">
                <i />
                {online ? status : "Offline"}
              </span>
              <em />
              <span>
                <Timer />
                {active
                  ? Math.floor(
                      ((active.end || Date.now()) - active.start) / 1000,
                    )
                  : 0}
                s
              </span>
              {dock.button}
              <button
                title={open ? "Collapse console" : "Open console"}
                aria-expanded={open}
                onClick={() => {
                  dock.restore();
                  expand(!open);
                }}
              >
                {open ? <ChevronDown /> : <ChevronUp />}
              </button>
            </div>
            {open && (
              <div
                className={tab === "Files" ? "logs projectLogs" : "logs"}
                key={
                  tab === "Files" ? tab + w.memoryId : tab + (active?.id || "")
                }
              >
                {tab !== "Files" && active?.source && (
                  <p>
                    <b>{active.workflow.name}</b> Triggered by {active.source} ·{" "}
                    {active.status}
                  </p>
                )}
                {error && <p onClick={() => warn("")}>{error} ×</p>}
                {tab === "Usage" && (
                  <p>
                    <b>{active?.tokens || 0} tokens</b>Check your provider for
                    cloud charges.
                  </p>
                )}
                {tab === "Files" ? (
                  <Files
                    key={active?.workflow?.memoryId || w.memoryId}
                    uid={user.id}
                    run={active}
                    {...{ w, edit, live }}
                  />
                ) : tab === "Usage" ? (
                  Object.keys(active?.usage || {}).length ? (
                    Object.entries(active.usage).map(([model, v]: any) => (
                      <p key={model}>
                        <b>{model}</b>
                        {v.input} input · {v.output} output ·{" "}
                        {v.input + v.output} total tokens
                      </p>
                    ))
                  ) : (
                    <p>No model usage recorded.</p>
                  )
                ) : tab === "Tests" ? (
                  <Reports run={active} />
                ) : tab === "Tasks" ? (
                  (active?.workflow || w).nodes.map((n: any) => (
                    <p key={n.id}>
                      <b>
                        {n.data.name}{" "}
                        {active?.attempts?.[n.id]
                          ? "×" + active.attempts[n.id]
                          : ""}
                      </b>
                      {active?.skipped?.includes(n.id)
                        ? "Skipped"
                        : active?.outputs[n.id]
                          ? "Done"
                          : active?.working.includes(n.id)
                            ? "Running"
                            : status === "Needs review"
                              ? active?.rounds?.[n.id]
                                ? "Needs review"
                                : "Blocked"
                              : "Pending"}{" "}
                      ·{" "}
                      {n.data.role === "Tests"
                        ? "Docker assertions"
                        : n.data.instructions || w.task}
                    </p>
                  ))
                ) : visibleEvents.length ? (
                  [...visibleEvents].reverse().map((e, i) =>
                    tab === "Output" ? (
                      <Output
                        key={visibleEvents.length - i}
                        name={e.name}
                        time={e.at}
                        text={e.msg}
                      />
                    ) : (
                      <p key={visibleEvents.length - i}>
                        <time>
                          {new Date(e.at).toLocaleTimeString("en-GB")}
                        </time>
                        <b>{e.name}</b>
                        {e.msg}
                      </p>
                    ),
                  )
                ) : (
                  <p>
                    <Terminal />
                    <b>
                      {tab === "Activity" ? "Workflow ready" : "No output yet"}
                    </b>
                    {tab === "Activity"
                      ? "Run the workflow to see live agent activity."
                      : "Agent responses will appear here."}
                  </p>
                )}
              </div>
            )}
          </section>
        </article>
      </div>
      {panel && (
        <aside
          key={panel}
          className={
            ["Documents", "Tool library"].includes(panel) ? "library" : ""
          }
        >
          <h3>
            {edge ? "Route condition" : d ? "Configure node" : panel}
            <button title="Close panel" onClick={() => show("")}>
              <X />
            </button>
          </h3>
          {panel === "Plugins" ? (
            <PluginPanel
              uid={user.id}
              initial={pluginAgent}
              w={w}
              edit={edit}
              live={live || sending}
            />
          ) : ["Documents", "Tool library"].includes(panel) ? (
            <Library
              uid={user.id}
              key={panel + w.memoryId}
              mode={panel}
              w={w}
              live={live || sending}
              edit={edit}
            />
          ) : panel === "History" ? (
            <>
              {drafts.length > 0 && (
                <>
                  <h4>My workflows</h4>
                  {drafts.map((draft) => (
                    <button
                      className="entry"
                      key={draft.memoryId}
                      disabled={live || sending}
                      onClick={() => load(draft)}
                    >
                      {draft.name || "Untitled workflow"}
                    </button>
                  ))}
                  <h4>Runs</h4>
                </>
              )}
              {runs.length
                ? runs.map((a) => (
                    <div className="entry" key={a.id}>
                      <strong>
                        {a.workflow.name} · {a.status}{" "}
                        {a.source && " · " + a.source}
                      </strong>
                      <small>
                        {new Date(a.start).toLocaleString()} · {a.tokens} tokens
                      </small>
                      <button
                        disabled={live || sending}
                        onClick={() => {
                          load(a.workflow);
                          select(a.id);
                          expand(true);
                          switchTab("Activity");
                        }}
                      >
                        Restore & inspect
                      </button>
                      <button
                        disabled={live || sending}
                        onClick={() => {
                          load(a.workflow);
                          run("", a.workflow);
                        }}
                      >
                        Replay
                      </button>
                    </div>
                  ))
                : "No runs yet."}
            </>
          ) : panel === "Help" ? (
            <div>
              Click a node to edit it. Drag from its right port to another
              node’s left port. Select an edge and press Delete to disconnect
              it.
              <br />
              <br />
              Use Tests to return failed outputs to their developers. Try
              Workflow task → Load feedback example. Click a connection to set a
              route condition. Enable tools on each agent and ask it to use them
              in its instructions. Simulation skips tools and persistent memory.
              Pause takes effect between model calls. Shared agents can also
              read earlier shared outputs in this run.
              <br />
              <br />
              History restores the saved graph. Replay starts a fresh execution.
              Cloud providers receive the agent context and may bill for usage.
              Local inference has no API charge.
            </div>
          ) : (
            <fieldset disabled={live || sending}>
              {edge ? (
                <>
                  <label>
                    Run destination when source output
                    <Choice
                      value={edge.data?.op || "always"}
                      onChange={(value) => route({ op: value })}
                    >
                      <option value="always">Always pass</option>
                      <option value="contains">Contains</option>
                      <option value="excludes">Does not contain</option>
                      <option value="equals">Equals</option>
                    </Choice>
                  </label>
                  {edge.data?.op && edge.data.op !== "always" && (
                    <label>
                      Match text
                      <input
                        value={edge.data?.term || ""}
                        onChange={(e) => route({ term: e.target.value })}
                      />
                    </label>
                  )}
                  <small>
                    Case insensitive. An agent runs when any incoming route
                    passes. All branches finish before merging.
                  </small>
                </>
              ) : panel === "Agents" ? (
                <>
                  <a className="jump" href="#workflow-nodes">
                    Browse workflow nodes ↓
                  </a>
                  <h4>New agent</h4>
                  {Object.keys(roles)
                    .filter((k) => k !== "Trigger")
                    .map((k) => (
                      <button className="entry" key={k} onClick={() => add(k)}>
                        <Avatar role={k} />
                        {k}
                        <Plus />
                      </button>
                    ))}
                  <h4 id="workflow-nodes">Workflow nodes</h4>
                  {Object.keys(actions).map((k) => (
                    <button key={k} className="entry" onClick={() => add(k)}>
                      <Box />
                      <span className="grow">{k}</span>
                      <Plus />
                    </button>
                  ))}
                  <h4>My agents</h4>
                  <small>
                    Copy an agent from a saved workflow. Documents, memory and
                    tool permissions stay with the original.
                  </small>
                  {drafts.map((draft) =>
                    draft.nodes
                      .filter((n: any) => isAgent(n.data.role))
                      .map((n: any) => (
                        <button
                          className="entry"
                          key={draft.memoryId + n.id}
                          onClick={() => add(n.data.role, n.data)}
                        >
                          <Avatar role={n.data.role} />
                          <span>
                            {n.data.name}
                            <small>{draft.name}</small>
                          </span>
                          <Plus />
                        </button>
                      )),
                  )}
                </>
              ) : d ? (
                <>
                  <label>
                    Name
                    <input
                      value={d.name}
                      onChange={(e) => patch({ name: e.target.value })}
                    />
                  </label>
                  {actions[d.role] ? (
                    <ActionSettings {...{ d, patch, w, drafts }} />
                  ) : d.role === "Tests" ? (
                    <TestSettings w={w} node={node} patch={patch} />
                  ) : (
                    d.role !== "Trigger" && (
                      <>
                        <label>
                          Role
                          <Choice
                            value={d.role}
                            onChange={(value) => patch({ role: value })}
                          >
                            {Object.keys(roles)
                              .filter((k) => k !== "Trigger" && k !== "Tests")
                              .map((k) => (
                                <option key={k}>{k}</option>
                              ))}
                          </Choice>
                        </label>
                        <label>
                          Instructions
                          <textarea
                            value={d.instructions}
                            onChange={(e) =>
                              patch({ instructions: e.target.value })
                            }
                          />
                        </label>
                        {d.demoOutputs && d.model === "Simulation" && (
                          <label>
                            Simulated outputs · one per attempt
                            <textarea
                              value={d.demoOutputs.join("\n")}
                              onChange={(e) =>
                                patch({
                                  demoOutputs: e.target.value.split("\n"),
                                })
                              }
                            />
                            <small>
                              The last line repeats. Switch to an Ollama model
                              for AI corrections.
                            </small>
                          </label>
                        )}
                        <Models uid={user.id} data={d} patch={patch} />
                        <button
                          className="access"
                          onClick={() => {
                            setPluginAgent(node.id);
                            show("Plugins");
                          }}
                        >
                          <Puzzle />
                          Plugins & coding · {d.plugins?.length || 0} tools
                        </button>
                        <label>
                          Retries on temporary model or search errors
                          <Choice
                            value={d.retries ?? 0}
                            onChange={(value) =>
                              patch({ retries: Number(value) })
                            }
                          >
                            {[0, 1, 2, 3].map((x) => (
                              <option key={x}>{x}</option>
                            ))}
                          </Choice>
                        </label>
                        <button
                          className="access"
                          onClick={() => show("Documents")}
                        >
                          <BookOpen /> Documents · {d.documents?.length || 0}
                        </button>
                        <button
                          className="access"
                          onClick={() => show("Tool library")}
                        >
                          <Blocks /> Tool library ·{" "}
                          {Object.keys(toolNames).filter((k) => d[k]).length}{" "}
                          enabled
                        </button>
                        <details className="fold">
                          <summary>Memory and permissions</summary>
                          {Object.entries({
                            shared: "Share memory within this run",
                            remember: "Remember last 3 outputs in PostgreSQL",
                            web_search:
                              "Web search via Bing · review each query",
                            python: "Docker Python · review each script",
                            clock: "Allow local clock access",
                            approval: "Require approval before running",
                          }).map(([k, v]) => (
                            <label key={k}>
                              <input
                                type="checkbox"
                                checked={!!d[k]}
                                onChange={(e) =>
                                  patch({ [k]: e.target.checked })
                                }
                              />
                              {v}
                            </label>
                          ))}
                        </details>
                      </>
                    )
                  )}
                  {d.role !== "Trigger" && (
                    <button
                      onClick={() => {
                        edit({
                          nodes: w.nodes.filter((n: any) => n !== node),
                          edges: w.edges.filter(
                            (e: any) => ![e.source, e.target].includes(panel),
                          ),
                        });
                        show("");
                      }}
                    >
                      <Trash2 />
                      {actions[d.role] ? "Delete node" : "Delete agent"}
                    </button>
                  )}
                </>
              ) : (
                <label>
                  Workflow name
                  <input
                    value={w.name}
                    onChange={(e) => edit({ name: e.target.value })}
                  />
                </label>
              )}
              {!edge && (!d || d.role === "Trigger") && (
                <>
                  <label>
                    Workflow task
                    <textarea
                      value={w.task}
                      onChange={(e) => edit({ task: e.target.value })}
                    />
                  </label>
                  <button
                    className="access"
                    onClick={() => load(codingExample())}
                  >
                    <FileCode2 />
                    Load coding lab
                  </button>
                  <small>
                    Two simulated developers, real files and Docker tests.
                    Switch to live models for AI coding.
                  </small>
                  <button
                    className="access"
                    onClick={() => load(containerExample())}
                  >
                    <FileCode2 />
                    Load container lab
                  </button>
                  <small>
                    Run Express and Flask in Docker. Watch a failed HTTP check
                    return to the frontend developer.
                  </small>
                  <details className="fold">
                    <summary>Schedules & triggers</summary>
                    <Automation key={w.memoryId} w={w} uid={user.id} />
                  </details>
                  <details className="fold">
                    <summary>Models for all agents</summary>
                    <Models
                      all
                      uid={user.id}
                      patch={(change) =>
                        edit({
                          nodes: w.nodes.map((n: any) =>
                            !isAgent(n.data.role)
                              ? n
                              : { ...n, data: { ...n.data, ...change } },
                          ),
                        })
                      }
                    />
                  </details>
                  <button
                    onClick={() =>
                      load({
                        ...seed,
                        name: "Untitled workflow",
                        task: "",
                        nodes: seed.nodes.slice(0, 1),
                        edges: [],
                      })
                    }
                  >
                    New blank workflow
                  </button>
                  <button
                    className="access"
                    onClick={() => load(routingExample())}
                  >
                    <Workflow />
                    Load routing example
                  </button>
                  <small>
                    Try support triage with two branches and a review step. No
                    AI key needed.
                  </small>
                  <button onClick={() => load(seed)}>Load example</button>
                  <button className="access" onClick={() => load(example())}>
                    <FlaskConical />
                    Load feedback example
                  </button>
                  <small>
                    Simulated developers and real Docker tests. Replaces this
                    draft. Undo restores it.
                  </small>
                </>
              )}
            </fieldset>
          )}
        </aside>
      )}
    </main>
  );
}
