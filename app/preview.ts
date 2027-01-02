type Project = Record<string, string>;
export function entries(files: Project) {
  const paths = Object.keys(files);
  return [
    ...paths
      .filter((p) => /\.html?$/i.test(p))
      .sort(
        (a, b) =>
          Number(!a.endsWith("index.html")) - Number(!b.endsWith("index.html")),
      ),
    ...paths.filter((p) => /(^|\/)(main|index|app)\.(jsx?|tsx?)$/i.test(p)),
  ];
}
const root = "/relay-editor/";
let compiler: Promise<typeof import("esbuild-wasm/esm/browser.js")>;
let runtime: Promise<string>;
function resolve(files: Project, from: string, name: string) {
  const parts = name.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const bit of name.split(/[?#]/)[0].split("/")) {
    if (bit === "..") parts.pop();
    else if (bit && bit !== ".") parts.push(bit);
  }
  const base = parts.join("/");
  for (const suffix of [
    "",
    ".tsx",
    ".jsx",
    ".ts",
    ".js",
    ".json",
    "/index.tsx",
    "/index.jsx",
    "/index.ts",
    "/index.js",
  ]) {
    if (Object.hasOwn(files, base + suffix)) return base + suffix;
  }
  throw Error("Missing project file: " + name);
}
async function compile(files: Project, entry: string, source: string) {
  compiler ??= import("esbuild-wasm/esm/browser.js").then(async (es) => {
    await es.initialize({ wasmURL: root + "esbuild.wasm" });
    return es;
  });
  const es = await compiler;
  const result = await es.build({
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    target: "es2020",
    outdir: "out",
    logLevel: "silent",
    stdin: { contents: source, sourcefile: entry, loader: "tsx" },
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "workspace",
        setup(build) {
          build.onResolve({ filter: /.*/ }, (args) => {
            const builtins: Record<string, string> = {
              react: "React",
              "react-dom": "ReactDOM",
              "react-dom/client": "ReactDOM",
              "react/jsx-runtime": "jsxRuntime",
            };
            if (Object.hasOwn(builtins, args.path))
              return { path: builtins[args.path], namespace: "runtime" };
            if (!/^[./]/.test(args.path))
              throw Error("Package unavailable in preview: " + args.path);
            return {
              path: resolve(
                files,
                args.importer && args.importer !== "<stdin>"
                  ? args.importer
                  : entry,
                args.path,
              ),
              namespace: "project",
            };
          });
          build.onLoad({ filter: /.*/, namespace: "runtime" }, (args) => ({
            contents: "module.exports=window." + args.path,
          }));
          build.onLoad({ filter: /.*/, namespace: "project" }, (args) => {
            const ext = args.path.split(".").pop();
            return {
              contents: files[args.path],
              loader:
                ext === "css"
                  ? "css"
                  : ext === "json"
                    ? "json"
                    : ext === "svg"
                      ? "dataurl"
                      : ext === "ts"
                        ? "ts"
                        : ext === "tsx"
                          ? "tsx"
                          : "jsx",
            };
          });
        },
      },
    ],
  });
  return result.outputFiles
    .map((f) => (f.path.endsWith(".css") ? style(f.text) : script(f.text)))
    .join("");
}
function script(s: string) {
  return "<script>" + s.replace(/<\/script/gi, "<\\/script") + "</script>";
}
function style(s: string) {
  return "<style>" + s.replace(/<\/style/gi, "<\\/style") + "</style>";
}
const security = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'; connect-src 'none'; frame-src 'none'"><meta name="referrer" content="no-referrer"><style>body{margin:0;font-family:system-ui;background:white}</style>`;
const errors =
  script(`function showError(message){const el=document.createElement('pre');el.style.cssText='background:#3b121c;color:white;padding:14px;white-space:pre-wrap';el.textContent=String(message);document.documentElement.append(el)}
addEventListener('error',e=>showError(e.message));addEventListener('unhandledrejection',e=>showError(e.reason));document.addEventListener('click',e=>{if(e.target.closest?.('a'))e.preventDefault()},true)`);
export async function render(files: Project, entry: string) {
  let html = "",
    scripts = "",
    react = false;
  if (/\.html?$/i.test(entry)) {
    const template = document.createElement("template");
    template.innerHTML = files[entry];
    const content = template.content;
    content
      .querySelectorAll("base,meta,iframe,object,embed")
      .forEach((n) => n.remove());
    for (const link of content.querySelectorAll("link")) {
      const src = link.getAttribute("href");
      if (src && link.rel === "stylesheet") {
        const css = document.createElement("style");
        css.textContent = files[resolve(files, entry, src)];
        link.replaceWith(css);
      } else link.remove();
    }
    for (const tag of content.querySelectorAll("script")) {
      const src = tag.getAttribute("src");
      if (tag.type === "module" || (src && /\.(tsx?|jsx)$/.test(src))) {
        react = true;
        scripts += await compile(
          files,
          entry,
          src
            ? "import " + JSON.stringify(src.startsWith("/") ? src : "./" + src)
            : tag.textContent || "",
        );
      } else if (!tag.type || tag.type.includes("javascript"))
        scripts += script(
          src ? files[resolve(files, entry, src)] : tag.textContent || "",
        );
      tag.remove();
    }
    html = template.innerHTML;
  } else {
    react = true;
    html = '<div id="root"></div>';
    const path = JSON.stringify("/" + entry);
    scripts = await compile(
      files,
      entry,
      /\/App\.|^App\./i.test(entry) && /export\s+default/.test(files[entry])
        ? "import App from " +
            path +
            ";ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(App))"
        : "import " + path,
    );
  }
  if (react) {
    runtime ??= fetch(root + "runtime.js").then((r) => {
      if (!r.ok) throw Error("Preview runtime unavailable");
      return r.text();
    });
    scripts = script(await runtime) + scripts;
  }
  return security + errors + html + scripts;
}
