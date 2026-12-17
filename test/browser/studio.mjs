// The editor and the studio of one origin, under a path as a host would
// serve them (rake test:studio_web): the editor's "try in the browser" (its
// own webTry, as its button calls it) opens the studio, sends the game and
// starts it; pressed again it sends what changed and starts the game anew;
// the battle balance runs twice with one seed; and the studio refused when
// it is older than the editor needs or has no mouth for it.
//
//   node test/browser/studio.mjs PUB_DIR GAME_DIR WORK_DIR REGISTRY [NO_RECEIVE_DIST]
//
// PUB_DIR holds studio/ and rpg_editor/ (rake publish:build's shape), served
// under /fmrb/dev/. GAME_DIR is the game given to the editor (its test
// mouth). REGISTRY is the store's list served at /fmrb/dev/registry.json.
// NO_RECEIVE_DIST: a studio built without the mouth (an older one), for the
// last case; left out, that case is skipped. Prints one JSON line.
// CHROME names the browser binary.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const [pubDir, gameDir, workDir, registry, noReceiveDist] = process.argv.slice(2);
const PREFIX = "/fmrb/dev/";
const game = path.basename(gameDir);
const types = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".json": "application/json",
                ".css": "text/css", ".png": "image/png" };
let studioMode = "real"; // real | old (says it is 3.4.0) | none (no mouth)

function filesOf(dir, rel = "", out = {}) {
  for (const n of fs.readdirSync(path.join(dir, rel)).sort()) {
    const r = rel ? rel + "/" + n : n;
    const st = fs.lstatSync(path.join(dir, r));
    if (st.isDirectory()) filesOf(dir, r, out); else if (st.isFile()) out[r] = fs.readFileSync(path.join(dir, r));
  }
  return out;
}

const web = http.createServer((req, res) => {
  const [p0, q] = req.url.split("?");
  let p = decodeURIComponent(p0);
  if (!p.startsWith(PREFIX)) { res.writeHead(404); return res.end("not found"); }
  p = p.slice(PREFIX.length);
  let f;
  if (p === "registry.json") f = registry;
  else if (p.startsWith("studio/") && studioMode === "none") f = path.join(noReceiveDist, p.slice(7));
  else f = path.join(pubDir, p);
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) {
    if (!p0.endsWith("/")) { res.writeHead(301, { Location: p0 + "/" + (q ? "?" + q : "") }); return res.end(); }
    f = path.join(f, "index.html");
  }
  if (!fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end("not found"); }
  let body = fs.readFileSync(f);
  if (studioMode === "old" && /^studio\/(index\.html)?$/.test(p)) {
    body = Buffer.from(body.toString("utf8").replace(/window\.FMRB_OS_VERSION = '[^']*'/, "window.FMRB_OS_VERSION = '3.4.0'"));
  }
  res.writeHead(200, { "Content-Type": types[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-store" });
  res.end(body);
});
await new Promise((r) => web.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${web.address().port}${PREFIX}`;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "fmrb-web-studio-"));
const ch = spawn(process.env.CHROME, ["--headless", "--no-sandbox", "--disable-popup-blocking", "--remote-debugging-port=0",
  "--user-data-dir=" + profile, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const finish = (code) => { ch.kill("SIGTERM"); web.close(); setTimeout(() => { fs.rmSync(profile, { recursive: true, force: true }); process.exit(code); }, 500); };
const wsUrl = await new Promise((res, rej) => {
  let buf = "";
  ch.stderr.on("data", (d) => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) res(m[1]); });
  setTimeout(() => rej(new Error("no devtools url: " + buf)), 20000);
});
// the browser's own connection: pages are reached by flat sessions
const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0; const pending = new Map(); const logs = [];
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === "Runtime.consoleAPICalled") logs.push((m.sessionId || "").slice(0, 4) + " " + m.params.args.map((a) => a.value).join(" "));
  if (m.method === "Runtime.exceptionThrown") logs.push("EXC " + JSON.stringify(m.params.exceptionDetails).slice(0, 300));
});
const send = (method, params = {}, sessionId) => new Promise((r) => {
  const i = ++id; pending.set(i, r); ws.send(JSON.stringify(Object.assign({ id: i, method, params }, sessionId ? { sessionId } : {})));
});
const attach = async (targetId) => {
  const s = (await send("Target.attachToTarget", { targetId, flatten: true })).result.sessionId;
  await send("Runtime.enable", {}, s);
  return s;
};
const evaluate = async (s, expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, s);
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600) + "\n" + logs.slice(-15).join("\n"));
  if (r.error) throw new Error(JSON.stringify(r.error));
  return r.result?.result?.value;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const studios = async () => (await send("Target.getTargets")).result.targetInfos
  .filter((t) => t.type === "page" && t.url.includes(PREFIX + "studio/"));
const closeStudios = async () => { for (const t of await studios()) await send("Target.closeTarget", { targetId: t.targetId }); };
// the studio's picture, as the page's own drive `screenshot` takes it (the canvas)
const shot = async (file) => {
  const t = (await studios())[0];
  if (!t) return null;
  const s = await attach(t.targetId);
  const png = await evaluate(s, "(() => { const c = document.getElementById('screen') || document.querySelector('canvas'); return c.toDataURL('image/png').split(',')[1]; })()");
  fs.writeFileSync(path.join(workDir, file), Buffer.from(png, "base64"));
  return { file, bytes: Buffer.from(png, "base64").length, url: t.url.replace(/^https?:\/\/[^/]+/, "") };
};

const out = {};
try {
  const page = (await send("Target.getTargets")).result.targetInfos.find((t) => t.type === "page");
  const ed = await attach(page.targetId);
  await send("Page.navigate", { url: base + "rpg_editor/?registry=" + encodeURIComponent(PREFIX + "registry.json") }, ed);
  let ready = null;
  for (let i = 0; i < 240 && !ready; i++) { await wait(100); ready = await evaluate(ed, "window.fmrbWebBootMs || null").catch(() => null); }
  if (!ready) throw new Error("the editor's VM did not boot\n" + logs.join("\n"));
  out.sw_scope = await evaluate(ed, "navigator.serviceWorker.getRegistration().then((r) => new URL(r.scope).pathname)");
  const files = filesOf(gameDir);
  const b64 = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.toString("base64")]));
  await evaluate(ed, `(async () => { const f = ${JSON.stringify(b64)}; const files = {};
    for (const k in f) files[k] = Uint8Array.from(atob(f[k]), (c) => c.charCodeAt(0));
    await window.fmrbWebMount(${JSON.stringify(game)}, files); })()`);
  await evaluate(ed, `new Promise((res) => { const go = () => { const d = document.getElementById("frame").contentDocument;
    const st = d && d.getElementById("status"); if (d && d.readyState === "complete" && st && st.textContent && d.defaultView.eval('typeof S !== "undefined" && !!S.project')) res(true); else setTimeout(go, 100); }; go(); })`);
  // the editor's own button's function, its answer and the last line of its log
  const press = async () => {
    const t0 = Date.now();
    const r = await evaluate(ed, `(async () => { const w = document.getElementById("frame").contentWindow;
      try { await w.webTry(); return { ok: true }; } catch (e) { return { ok: false, error: String(e.message || e) }; } })()`);
    r.ms = Date.now() - t0;
    r.log = await evaluate(ed, `(() => { const d = document.getElementById("frame").contentDocument;
      const l = d.getElementById("log"); return l ? l.textContent.slice(-700) : ""; })()`);
    r.status = await evaluate(ed, `document.getElementById("frame").contentDocument.getElementById("status").textContent`);
    return r;
  };
  const api = (method, p, body) => evaluate(ed, `(async () => { const w = document.getElementById("frame").contentWindow;
    const opt = { method: ${JSON.stringify(method)}, headers: {} };
    if (opt.method !== "GET") opt.headers["X-Rpg-Editor"] = "1";
    ${body ? `opt.headers["Content-Type"] = "application/json"; opt.body = ${JSON.stringify(JSON.stringify(body))};` : ""}
    const r = await w.fetch(${JSON.stringify(p)}, opt); return { status: r.status, body: await r.json() }; })()`);

  // 1. the first press: the studio opened, the game sent and started
  out.try1 = await press();
  await wait(5000); // the title drawn
  out.try1.shot = await shot("try1.png");
  out.try1.tabs = (await studios()).length;
  // 2. a map changed, pressed again: what changed sent, the game stopped and started again
  const pr = (await api("GET", "/api/project")).body;
  const map = pr.maps[0].name;
  const m = (await api("GET", "/api/maps/" + map)).body;
  const rows = m.rows.slice();
  rows[1] = rows[1].slice(0, 1) + rows[1][2] + rows[1].slice(2);
  out.map_save = (await api("PUT", "/api/maps/" + map, { rows, version: m.version })).status;
  out.try2 = await press();
  await wait(5000);
  out.try2.shot = await shot("try2.png");
  out.try2.tabs = (await studios()).length;
  // 3. the battle balance, twice with one seed
  const bl = (await api("GET", "/api/balance")).body;
  const run = async () => {
    const t0 = Date.now();
    let s = (await api("POST", "/api/balance/run", { seed: 7, runs: 200, policy: "basic", streak: 0, expect: bl.expect, keys: [] })).body;
    if (s.error) return { error: s.error };
    let rowsGot = [];
    const answers = [];
    for (;;) {
      await wait(300);
      const t1 = Date.now();
      const r = await api("GET", "/api/balance/job?from=" + rowsGot.length);
      answers.push(Date.now() - t1);
      s = r.body;
      rowsGot = rowsGot.concat(s.rows || []);
      if (s.state !== "running") break;
    }
    return { state: s.state, error: s.error, done: s.done, total: s.total, seconds: (Date.now() - t0) / 1000,
             rows: rowsGot, summary: s.summary, longest_answer_ms: Math.max(...answers), polls: answers.length };
  };
  // a row's ms is the time it took; the rest is the table
  const noMs = (rows) => (rows || []).map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "ms")));
  const b1 = await run();
  const b2 = await run();
  fs.writeFileSync(path.join(workDir, "balance_rows.json"), JSON.stringify({ first: b1.rows, second: b2.rows }, null, 1));
  out.balance = { first: Object.assign({}, b1, { rows: b1.rows?.length }), second: Object.assign({}, b2, { rows: b2.rows?.length }),
                  same: JSON.stringify(noMs(b1.rows)) === JSON.stringify(noMs(b2.rows)), summary: b1.summary };
  // 4. the pre-store check's version against the list
  out.prestore = (await api("GET", "/api/prestore")).body.items.filter((i) => i.key === "version" || /^版/.test(i.label));
  // 5. a studio older than the editor needs, then one with no mouth
  const fresh = async (mode) => {
    await closeStudios();
    studioMode = mode;
    await evaluate(ed, `document.getElementById("frame").contentWindow.sessionStorage.removeItem("rpg-editor-web-token")`);
    const r = await press();
    r.tabs = (await studios()).length;
    return r;
  };
  out.old = await fresh("old");
  if (noReceiveDist) out.none = await fresh("none");
  out.logs = logs.filter((l) => /error|warn|EXC/i.test(l)).slice(-12);
  fs.writeFileSync(path.join(workDir, "studio_web.json"), JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out));
  finish(0);
} catch (e) {
  console.log("studio_web: " + e.message + "\nconsole:\n" + logs.slice(-30).join("\n"));
  finish(1);
}
