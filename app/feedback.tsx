import { isAgent } from "./automation";
import { Choice } from "./choice";
const sides = ["frontend", "backend"];
export const checks = {
  frontendTest: `assert "<button" in frontend and "Save" in frontend, "Add a Save button"`,
  backendTest: `import json
assert '"saved"' in backend, "Return a JSON saved field"
assert json.loads(backend)["saved"] is True, "Set saved to true"`,
  maxFixes: 2,
};
export function TestSettings({ w, node, patch }: any) {
  const inputs = w.nodes.filter(
    (n: any) =>
      isAgent(n.data.role) &&
      w.edges.some((e: any) => e.target === node.id && e.source === n.id),
  );
  const d = node.data;
  return (
    <>
      <p>
        Connect one or two developers directly to this node. Each failed
        assertion sends its message back to the selected developer.
      </p>
      <label>
        <input
          type="checkbox"
          checked={!!d.fileTests}
          onChange={(e) => patch({ fileTests: e.target.checked })}
        />{" "}
        Test workspace files
      </label>
      {d.fileTests && (
        <label>
          <input
            type="checkbox"
            checked={!!d.devContainer}
            onChange={(e) => patch({ devContainer: e.target.checked })}
          />{" "}
          Development container
        </label>
      )}
      <label>
        Maximum correction rounds
        <Choice
          value={d.maxFixes ?? 2}
          onChange={(value) => patch({ maxFixes: Number(value) })}
        >
          {[1, 2, 3, 4, 5].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </Choice>
      </label>
      {sides.map((side) => (
        <div className="suite" key={side}>
          <label>
            On {side} failure, return to
            <Choice
              value={d[side] || ""}
              onChange={(value) => patch({ [side]: value })}
            >
              <option value="">No {side} suite</option>
              {inputs.map((n: any) => (
                <option key={n.id} value={n.id}>
                  {n.data.name}
                </option>
              ))}
            </Choice>
          </label>
          {d[side] && (
            <label>
              Python assertions
              <textarea
                spellCheck={false}
                value={d[side + "Test"] || ""}
                onChange={(e) => patch({ [side + "Test"]: e.target.value })}
              />
            </label>
          )}
        </div>
      ))}
      {d.fileTests && d.devContainer ? (
        <small>
          Define commands in relay.json. Both suites share one fresh container
          per round. Use urllib.request to test 127.0.0.1 on port 3000 for
          frontend and 8000 for backend. Pin exact versions in root package.json
          and requirements.txt.
        </small>
      ) : d.fileTests ? (
        <small>
          Use relative paths and imports from the project root. Each suite gets
          a fresh copy in Docker. Failures return to the assigned developer.
        </small>
      ) : (
        <small>
          Use frontend and backend as strings containing the latest outputs.
          Unassigned inputs are empty strings. Each round requires approval and
          runs in Docker, even with simulated developers. Only passing results
          continue downstream.
        </small>
      )}
    </>
  );
}

export function Reports({ run }: any) {
  if (!Object.keys(run?.rounds || {}).length)
    return (
      <p>
        No test results yet. Add a Tests node or load the feedback example under
        Workflow task.
      </p>
    );
  return Object.entries(run.rounds).map(([id, rounds]: any) => {
    const gate = run.workflow.nodes.find((n: any) => n.id === id).data;
    return [...rounds].reverse().map((results: any, i) =>
      Object.entries(results).map(([side, report]: any) => (
        <p className={report.passed ? "passed" : "failed"} key={id + side + i}>
          <b>
            {gate.name} · Round {rounds.length - i}
          </b>
          <strong>{report.passed ? "PASS" : "FAIL"}</strong>
          {side} ·{" "}
          {run.workflow.nodes.find((n: any) => n.id === gate[side]).data.name} ·{" "}
          {report.message}
        </p>
      )),
    );
  });
}
