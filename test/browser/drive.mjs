// Serve the page with build/wasm/bin's picoruby.js and .wasm, open it in
// headless Chromium over CDP and print what check.rb left in
// window.fmrbWebCheck. CHROME names the browser binary.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.resolve(here, "../..");
const files = {
  "/index.html": path.join(here, "index.html"),
  "/check.rb": path.join(here, "check.rb"),
  "/init.iife.js": path.join(root, "picoruby/mrbgems/picoruby-wasm/npm/picoruby/dist/init.iife.js"),
  "/picoruby.js": path.join(root, "build/wasm/bin/picoruby.js"),
  "/picoruby.wasm": path.join(root, "build/wasm/bin/picoruby.wasm"),
};
const types = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".rb": "text/plain" };
const srv = http.createServer((req, res) => {
  const p = files[req.url.split("?")[0]];
  if (!p || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": types[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
});
await new Promise(r => srv.listen(0, "127.0.0.1", r));
const port = srv.address().port;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "fmrb-web-check-"));
const ch = spawn(process.env.CHROME, ["--headless", "--no-sandbox", "--remote-debugging-port=0",
  "--user-data-dir=" + profile, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const finish = (code) => { ch.kill("SIGTERM"); srv.close(); setTimeout(() => { fs.rmSync(profile, { recursive: true, force: true }); process.exit(code); }, 500); };
const wsUrl = await new Promise((res, rej) => {
  let buf = "";
  ch.stderr.on("data", d => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) res(m[1]); });
  setTimeout(() => rej(new Error("no devtools url: " + buf)), 20000);
});
const list = await (await fetch(wsUrl.replace("ws://", "http://").replace(/\/devtools\/browser\/.*/, "/json/list"))).json();
const ws = new WebSocket(list.find(t => t.type === "page").webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener("open", r));
let id = 0; const pending = new Map(); const logs = [];
ws.addEventListener("message", ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === "Runtime.consoleAPICalled") logs.push(m.params.args.map(a => a.value).join(" "));
  if (m.method === "Runtime.exceptionThrown") logs.push("EXC " + JSON.stringify(m.params.exceptionDetails).slice(0, 300));
});
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send("Runtime.enable");
await send("Page.navigate", { url: `http://127.0.0.1:${port}/index.html` });
let result = null;
for (let i = 0; i < 120 && !result; i++) {
  await new Promise(r => setTimeout(r, 250));
  const r = await send("Runtime.evaluate", { expression: "window.fmrbWebCheck || null", returnByValue: true });
  result = r.result?.result?.value;
}
const ver = await send("Browser.getVersion");
console.log("browser " + ver.result?.product);
if (!result) { console.log("no result; console:\n" + logs.slice(-20).join("\n")); finish(1); }
else { console.log(result); finish(0); }
