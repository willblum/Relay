const fs = require("node:fs");
const dir = "public/relay-editor";
fs.mkdirSync(dir, { recursive: true });
fs.cpSync("node_modules/monaco-editor/min/vs", dir + "/vs", {
  recursive: true,
});
fs.copyFileSync(
  "node_modules/esbuild-wasm/esbuild.wasm",
  dir + "/esbuild.wasm",
);
require("esbuild").buildSync({
  stdin: {
    contents:
      'window.React=require("react");window.ReactDOM={...require("react-dom"),...require("react-dom/client")};window.jsxRuntime=require("react/jsx-runtime")',
    resolveDir: process.cwd(),
  },
  bundle: true,
  minify: true,
  platform: "browser",
  outfile: dir + "/runtime.js",
});
