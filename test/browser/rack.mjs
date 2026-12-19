// The Rack examples in the browser (rake test:rack_web): each site of
// web/rack_site.rb opened in headless Chromium, the requests of
// test/rack/cases.json sent from the app's frame (through the Service Worker
// to the VM, as the app's own page would), one JSON line printed per case in
// test/rack/run.rb's shape; then the frame's own page (the app's GET /) and a
// link followed in it, as a person would see them.
//
//   node test/browser/rack.mjs PUB_DIR CASES_JSON
//
// PUB_DIR holds one site per app (PUB_DIR/form/ ...), served at /APP/, so
// SCRIPT_NAME is /APP/app. CHROME names the browser binary.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const [pubDir, casesFile] = process.argv.slice(2);
const spec = JSON.parse(fs.readFileSync(casesFile, "utf8"));
const types = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".json": "application/json" };

const web = http.createServer((req, res) => {
  const [p0, q] = req.url.split("?");
  let f = path.join(pubDir, decodeURIComponent(p0));
  if (!f.startsWith(pubDir)) { res.writeHead(404); return res.end("not found"); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) {
    if (!p0.endsWith("/")) { res.writeHead(301, { Location: p0 + "/" + (q ? "?" + q : "") }); return res.end(); }
    f = path.join(f, "index.html");
  }
  if (!fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end("not found"); }
  res.writeHead(200, { "Content-Type": types[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-store" });
  res.end(fs.readFileSync(f));
});
await new Promise((r) => web.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${web.address().port}`;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "fmrb-web-rack-"));
const ch = spawn(process.env.CHROME, ["--headless", "--no-sandbox", "--remote-debugging-port=0",
  "--user-data-dir=" + profile, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const finish = (code) => { ch.kill("SIGTERM"); web.close(); setTimeout(() => { fs.rmSync(profile, { recursive: true, force: true }); process.exit(code); }, 500); };
const wsUrl = await new Promise((res, rej) => {
  let buf = "";
  ch.stderr.on("data", (d) => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) res(m[1]); });
  setTimeout(() => rej(new Error("no devtools url: " + buf)), 20000);
});
const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0; const pending = new Map(); const logs = [];
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === "Runtime.consoleAPICalled") logs.push(m.params.args.map((a) => a.value).join(" "));
  if (m.method === "Runtime.exceptionThrown") logs.push("EXC " + JSON.stringify(m.params.exceptionDetails).slice(0, 300));
});
const send = (method, params = {}, sessionId) => new Promise((r) => {
  const i = ++id; pending.set(i, r); ws.send(JSON.stringify(Object.assign({ id: i, method, params }, sessionId ? { sessionId } : {})));
});
const evaluate = async (s, expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, s);
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600) + "\n" + logs.slice(-15).join("\n"));
  if (r.error) throw new Error(JSON.stringify(r.error));
  return r.result?.result?.value;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// One request from the app's frame: what run.rb prints for it.
const ASK = `async (c, i, compare) => {
  const w = document.getElementById("frame").contentWindow;
  const url = new URL("app" + c.path + (c.query ? "?" + c.query : ""), document.baseURI).href;
  const init = { method: c.method, headers: c.headers || {}, redirect: "manual", cache: "no-store" };
  if (c.body !== undefined) init.body = c.body;
  const r = await w.fetch(url, init);
  const buf = new Uint8Array(await r.arrayBuffer());
  const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const headers = {};
  for (const k of compare) { const v = r.headers.get(k); if (v !== null) headers[k] = v; }
  const out = { i, app: c.app, status: r.status, headers, bytes: buf.length, sha256: sha };
  if ((headers["content-type"] || "").startsWith("text/") && buf.length < 4000) out.body = new TextDecoder().decode(buf);
  return out;
}`;

const result = { boot: {}, page: {} };
try {
  const page = (await send("Target.getTargets")).result.targetInfos.find((t) => t.type === "page");
  const s = (await send("Target.attachToTarget", { targetId: page.targetId, flatten: true })).result.sessionId;
  await send("Runtime.enable", {}, s);
  const apps = [...new Set(spec.cases.map((c) => c.app))];
  for (const app of apps) {
    await send("Page.navigate", { url: `${origin}/${app}/` }, s);
    let ms = null;
    for (let i = 0; i < 300 && !ms; i++) { await wait(100); ms = await evaluate(s, "window.fmrbWebBootMs || null").catch(() => null); }
    if (!ms) throw new Error(`${app}: the VM did not boot\n` + logs.join("\n"));
    result.boot[app] = Math.round(ms);
    // the frame's own page (its navigation went through the Service Worker too)
    await evaluate(s, `new Promise((res, rej) => { let n = 0; const go = () => { const d = document.getElementById("frame").contentDocument;
      if (d && d.readyState === "complete" && d.body && d.body.innerHTML) res(true); else if (++n > 200) rej(new Error("no frame")); else setTimeout(go, 100); }; go(); })`);
    result.page[app] = await evaluate(s, `(() => { const d = document.getElementById("frame").contentDocument;
      return { url: d.location.pathname + d.location.search.replace(/vm=[^&]*/, "vm=T"), title: d.title, text: d.body.innerText.slice(0, 200),
               css: d.styleSheets.length && d.styleSheets[0].cssRules ? d.styleSheets[0].cssRules.length : 0,
               img: d.images.length ? d.images[0].naturalWidth : null }; })()`);
    for (const [i, c] of spec.cases.entries()) {
      if (c.app !== app) continue;
      const r = await evaluate(s, `(${ASK})(${JSON.stringify(c)}, ${i}, ${JSON.stringify(spec.compare)})`);
      console.log(JSON.stringify(r));
    }
    // the form as a person sends it: typed in and submitted in the frame
    if (app === "form") {
      await evaluate(s, `(() => { const d = document.getElementById("frame").contentDocument; const f = d.forms[0];
        f.elements["name"].value = "\u3042 Ruby"; f.elements["user[city]"].value = "Matsue"; f.submit(); })()`);
      let text = "";
      for (let i = 0; i < 100 && !/name:/.test(text); i++) { await wait(100); text = await evaluate(s, `(() => { const d = document.getElementById("frame").contentDocument; return d && d.body ? d.body.innerText : ""; })()`).catch(() => ""); }
      result.page.form_sent = text.slice(0, 200);
    }
  }
  result.browser = (await send("Browser.getVersion")).result?.product;
  console.log("RESULT " + JSON.stringify({ boot: result.boot, page: result.page, browser: result.browser }));
  finish(0);
} catch (e) { console.log("FAIL " + e.message + "\n" + logs.slice(-20).join("\n")); finish(1); }
