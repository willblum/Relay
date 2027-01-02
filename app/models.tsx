import { useEffect, useState } from "react";
import { RefreshCw, ExternalLink } from "lucide-react";
import { signedFetch } from "./auth";

const options: Record<
  string,
  { label: string; models: string[]; key?: string; url?: string }
> = {
  ollama: { label: "Ollama", models: ["llama3.2:3b"] },
  openai: {
    label: "OpenAI",
    models: ["gpt-4.1-mini", "gpt-4.1", "gpt-5-mini"],
    key: "OPENAI_API_KEY",
    url: "https://platform.openai.com/api-keys",
  },
  anthropic: {
    label: "Anthropic",
    models: ["claude-sonnet-4-6", "claude-haiku-4-5"],
    key: "ANTHROPIC_API_KEY",
    url: "https://platform.claude.com/settings/keys",
  },
  gemini: {
    label: "Gemini",
    models: ["gemini-3.5-flash", "gemini-3-flash-preview"],
    key: "GEMINI_API_KEY",
    url: "https://aistudio.google.com/apikey",
  },
  openrouter: {
    label: "OpenRouter",
    models: [
      "openai/gpt-4.1-mini",
      "anthropic/claude-sonnet-4.6",
      "google/gemini-3.5-flash",
    ],
    key: "OPENROUTER_API_KEY",
    url: "https://openrouter.ai/settings/keys",
  },
  simulation: { label: "Simulation", models: ["Simulation"] },
};
export function providerOf(d: any) {
  return d.model === "Simulation" ? "simulation" : d.provider || "ollama";
}
export function label(d: any) {
  const p = providerOf(d);
  if (p === "simulation") return "Simulation";
  return (
    (options[p]?.label || p) +
    " · " +
    (d.model === "llama3.2:3b" ? "Llama 3.2 3B" : d.model)
  );
}
export function Models({
  uid,
  data,
  patch,
  all = false,
}: {
  uid: string;
  data?: any;
  patch: (values: any) => void;
  all?: boolean;
}) {
  const [state, setState] = useState<{
    local: string[];
    configured: Record<string, boolean>;
  } | null>(null);
  const [failed, fail] = useState(false);
  const [batch, setBatch] = useState({
    provider: "ollama",
    model: "llama3.2:3b",
  });
  const current = all ? batch : data;
  const id = providerOf(current),
    provider = options[id] || options.ollama;
  const update = (value: any) =>
    all ? setBatch({ ...batch, ...value }) : patch(value);
  async function refresh() {
    fail(false);
    setState(null);
    try {
      const r = await signedFetch(uid)("http://127.0.0.1:8014/providers");
      if (!r.ok) throw Error();
      setState(await r.json());
    } catch {
      fail(true);
    }
  }
  useEffect(() => {
    refresh();
  }, [uid]);
  const choices = [
    ...new Set([
      ...(id === "ollama" ? state?.local || [] : []),
      ...provider.models,
    ]),
  ];
  return (
    <div className="models">
      <div className="modelHeader">
        <b>{all ? "Set all agent models" : "AI model"}</b>
        <button title="Refresh providers" onClick={refresh}>
          <RefreshCw />
        </button>
      </div>
      <label>
        Provider
        <select
          value={id}
          onChange={(e) => {
            const provider = e.target.value;
            update({
              provider,
              model:
                provider === "ollama" && state?.local.length
                  ? state.local[0]
                  : options[provider].models[0],
            });
          }}
        >
          {Object.entries(options).map(([k, p]) => (
            <option key={k} value={k}>
              {p.label}
              {p.key && state && !state.configured[k] ? " · key needed" : ""}
            </option>
          ))}
        </select>
      </label>
      {id !== "simulation" && (
        <>
          <label>
            Model preset
            <select
              value={choices.includes(current.model) ? current.model : ""}
              onChange={(e) => update({ model: e.target.value })}
            >
              {choices.map((m) => (
                <option key={m}>{m}</option>
              ))}
              <option value="">Custom model…</option>
            </select>
          </label>
          <label>
            Model ID
            <input
              list="models"
              autoComplete="off"
              value={current.model}
              placeholder="Enter a model ID"
              onChange={(e) => {
                if (!/^(sk-|AIza|sb_secret_)/.test(e.target.value.trim()))
                  update({ model: e.target.value.trim() });
              }}
            />
          </label>
          <datalist id="models">
            {choices.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </>
      )}
      {failed ? (
        <small role="alert">Unavailable. Refresh to try again.</small>
      ) : provider.key ? (
        <>
          <small className="keyInfo">
            {!state
              ? "Checking…"
              : state.configured[id]
                ? "Key configured · access checked on run"
                : "Set " + provider.key + " in .env.providers and refresh."}
          </small>
          <a href={provider.url} target="_blank" rel="noreferrer">
            Get a key <ExternalLink size={12} />
          </a>
          <small>
            Runs send prompts, retrieved text and tool results to{" "}
            {provider.label}. Usage may be billed.
          </small>
        </>
      ) : (
        <small>
          {id === "simulation"
            ? "Scripted responses without model requests."
            : "Runs through Ollama on this computer."}
        </small>
      )}
      {all && (
        <button
          className="access"
          disabled={!current.model}
          onClick={() => patch(batch)}
        >
          Apply to all agents
        </button>
      )}
    </div>
  );
}
