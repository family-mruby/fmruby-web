// The RPG editor in the browser (rake test:editor_web): the same requests,
// made by the same code, to the CRuby server (server.rb) and to the VM in a
// Worker behind the Service Worker (a built site, rake site), then the game
// folders compared file by file.
//
//   node test/browser/editor.mjs SITE_DIR CHECKOUT GAME_DIR WORK_DIR
//
// CHECKOUT is a clone of the editor's checkout (its server.rb is run; the
// CRuby run writes into its apps/), GAME_DIR the game as it was (copied into
// the clone, and given to the page through its test mouth, fmrbWebMount).
// Prints one JSON line: {cruby: {...}, web: {...}, same: bool, diff: [..]}.
// CHROME names the browser binary.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";

const [siteDir, checkout, gameDir, workDir] = process.argv.slice(2);
const game = path.basename(gameDir);
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");

function filesOf(dir, rel = "", out = {}) {
  for (const n of fs.readdirSync(path.join(dir, rel)).sort()) {
    const r = rel ? rel + "/" + n : n;
    const st = fs.lstatSync(path.join(dir, r));
    if (st.isDirectory()) filesOf(dir, r, out); else if (st.isFile()) out[r] = fs.readFileSync(path.join(dir, r));
  }
  return out;
}

// --- the operations, the same for both ------------------------------------
// req(method, path, body) -> {status, text, sha, ms}
async function operations(req, label) {
  const t = {};
  const j = async (key, method, p, body) => {
    const r = await req(method, p, body);
    t[key] = Math.round(r.ms * 10) / 10;
    if (r.status !== 200) throw new Error(`${label}: ${method} ${p} -> ${r.status} ${r.text.slice(0, 300)}`);
    return JSON.parse(r.text);
  };
  const out = { t };
  const pr = await j("project", "GET", "/api/project");
  const map = pr.maps[0].name;
  const m = await j("map_open", "GET", "/api/maps/" + map);
  await j("map_render", "POST", `/api/maps/${map}/render`, { rows: m.rows });
  // one square painted with its right neighbour's tile
  const rows = m.rows.slice();
  rows[1] = rows[1].slice(0, 1) + rows[1][2] + rows[1].slice(2);
  out.map_save = await j("map_save", "PUT", "/api/maps/" + map, { rows, version: m.version });
  // the events read and saved as they are (the checks, the engine's included)
  const evMap = pr.maps.find((x) => x.name !== map)?.name || map;
  const ev = await j("events_open", "GET", "/api/events/" + evMap);
  out.events_save = await j("events_check", "PUT", "/api/events/" + evMap, {
    version: ev.version, force: true, changes: ev.objects.map((o, i) => ({ index: i, model: o.model })) });
  // a table saved with one number changed
  const db = await j("db_open", "GET", "/api/db");
  const mons = db.tables.monsters.rows.map((row, i) => ({ orig: i, row: Object.assign({}, row) }));
  mons[0].row.hp = (mons[0].row.hp || 0) + 1;
  out.db_save = await j("db_save", "PUT", "/api/db", { version: db.version, monsters: mons });
  out.bake = await j("bake", "POST", "/api/bake");
  out.prestore = await j("prestore", "GET", "/api/prestore");
  const pic = db.tables.monsters.rows[0].pic;
  const img = await req("GET", `/api/art/monsters/${pic}.png`);
  t.monster_png = Math.round(img.ms * 10) / 10;
  out.monster_png = { status: img.status, sha: img.sha, pic };
  out.prestore = out.prestore.items.map((i) => `${i.state} ${i.label}`);
  return out;
}

// --- CRuby: server.rb on a port of its own ----------------------------------
const cgame = path.join(checkout, "apps", game);
fs.rmSync(cgame, { recursive: true, force: true });
fs.cpSync(gameDir, cgame, { recursive: true });
const srv = spawn("ruby", [path.join(checkout, "tools/rpg_editor/server.rb"), cgame, "--port", "0"], { stdio: ["ignore", "pipe", "inherit"] });
const crPort = await new Promise((res, rej) => {
  let buf = "";
  srv.stdout.on("data", (d) => { buf += d; const m = buf.match(/localhost:(\d+)/); if (m) res(Number(m[1])); });
  srv.on("exit", (c) => rej(new Error("server.rb ended (" + c + "): " + buf)));
  setTimeout(() => rej(new Error("server.rb did not start: " + buf)), 30000);
});
const cruby = await operations(async (method, p, body) => {
  const t0 = performance.now();
  const r = await fetch(`http://127.0.0.1:${crPort}${p}`, {
    method, headers: Object.assign(method === "GET" ? {} : { "X-Rpg-Editor": "1" }, body ? { "Content-Type": "application/json" } : {}),
    body: body ? JSON.stringify(body) : undefined });
  const b = Buffer.from(await r.arrayBuffer());
  return { status: r.status, text: b.toString("utf8"), sha: sha(b), ms: performance.now() - t0 };
}, "CRuby");
srv.kill("SIGTERM");

// --- the browser -------------------------------------------------------------
const types = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".json": "application/json",
                ".css": "text/css", ".png": "image/png" };
// the store's list the CRuby server reads from git, for the page's ?registry=
const registryJson = execFileSync("git", ["-C", checkout, "show", "HEAD:registry.json"]);
const web = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  if (p === "/registry.json") { res.writeHead(200, { "Content-Type": "application/json" }); return res.end(registryJson); }
  if (p.endsWith("/")) p += "index.html";
  const f = path.join(siteDir, p);
  if (!f.startsWith(siteDir) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end("not found"); }
  res.writeHead(200, { "Content-Type": types[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-store" });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => web.listen(0, "127.0.0.1", r));
const port = web.address().port;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "fmrb-web-editor-"));
const ch = spawn(process.env.CHROME, ["--headless", "--no-sandbox", "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank"],
                 { stdio: ["ignore", "ignore", "pipe"] });
const finish = (code) => { ch.kill("SIGTERM"); web.close(); setTimeout(() => { fs.rmSync(profile, { recursive: true, force: true }); process.exit(code); }, 500); };
const wsUrl = await new Promise((res, rej) => {
  let buf = "";
  ch.stderr.on("data", (d) => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) res(m[1]); });
  setTimeout(() => rej(new Error("no devtools url: " + buf)), 20000);
});
const list = await (await fetch(wsUrl.replace("ws://", "http://").replace(/\/devtools\/browser\/.*/, "/json/list"))).json();
const ws = new WebSocket(list.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0; const pending = new Map(); const logs = [];
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === "Runtime.consoleAPICalled") logs.push(m.params.args.map((a) => a.value).join(" "));
  if (m.method === "Runtime.exceptionThrown") logs.push("EXC " + JSON.stringify(m.params.exceptionDetails).slice(0, 400));
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600) + "\n" + logs.slice(-15).join("\n"));
  return r.result?.result?.value;
};
const out = { cruby };
try {
  await send("Runtime.enable");
  const tNav = Date.now();
  await send("Page.navigate", { url: `http://127.0.0.1:${port}/?registry=/registry.json` });
  let boot = null;
  for (let i = 0; i < 240 && !boot; i++) {
    await new Promise((r) => setTimeout(r, 100));
    boot = await evaluate("window.fmrbWebBootMs ? {boot: window.fmrbWebBootMs, ready: window.fmrbWebReadyAt, times: window.fmrbWebHost.times} : null").catch(() => null);
  }
  if (!boot) throw new Error("the VM did not boot");
  // the game's files through the test mouth, then the editor's page in the frame
  const files = filesOf(gameDir);
  const b64 = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.toString("base64")]));
  const mount = await evaluate(`(async () => {
    const f = ${JSON.stringify(b64)};
    const files = {};
    for (const k in f) files[k] = Uint8Array.from(atob(f[k]), (c) => c.charCodeAt(0));
    const t0 = performance.now();
    await window.fmrbWebMount(${JSON.stringify(game)}, files);
    return { mount: performance.now() - t0, at: t0 };
  })()`);
  // the editor's own first request answered (app.js asks /api/project first)
  let first = null;
  for (let i = 0; i < 200 && !first; i++) {
    await new Promise((r) => setTimeout(r, 50));
    first = await evaluate(`(() => { const s = window.fmrbWebHost.stats.find((x) => x.path === "/api/project"); return s ? s : null; })()`);
  }
  const shown = await evaluate(`new Promise((res) => { const go = () => { const d = document.getElementById("frame").contentDocument;
    const st = d && d.getElementById("status"); if (d && d.readyState === "complete" && st && st.textContent) res(st.textContent + " | " + (d.getElementById("log")?.textContent || "").slice(-200)); else setTimeout(go, 100); }; go(); })`);
  const r1 = (x) => Math.round(x * 10) / 10;
  out.web_boot = { ready_from_navigation_ms: r1(boot.ready), boot_ms: r1(boot.boot), sw_ms: r1(boot.times.sw),
                   wasm_ms: r1(boot.times.vm.vm), bundles_ms: r1(boot.times.vm.files), ruby_ms: r1(boot.times.vm.ruby),
                   bundle_files: boot.times.files, mount_ms: r1(mount.mount),
                   first_project_after_mount_ms: first ? r1(first.at - mount.at) : null,
                   first_project_vm_ms: first ? r1(first.vm) : null, editor_status: shown };
  void tNav;
  // the same operations from the editor's frame (its fetch, through the Service Worker)
  const reqs = [];
  const webOps = await operations(async (method, p, body) => {
    const r = await evaluate(`(async () => {
      const w = document.getElementById("frame").contentWindow;
      const opt = { method: ${JSON.stringify(method)}, headers: {} };
      if (opt.method !== "GET") opt.headers["X-Rpg-Editor"] = "1";
      ${body ? `opt.headers["Content-Type"] = "application/json"; opt.body = ${JSON.stringify(JSON.stringify(body))};` : ""}
      const t0 = performance.now();
      const r = await w.fetch(${JSON.stringify(p)}, opt);
      const b = new Uint8Array(await r.arrayBuffer());
      const ms = performance.now() - t0;
      const h = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
      const s = window.fmrbWebHost.stats[window.fmrbWebHost.stats.length - 1];
      return { status: r.status, text: new TextDecoder().decode(b), sha: h, ms, vm: s.vm, writeback: s.writeback, heap: s.heap };
    })()`);
    reqs.push({ path: p, vm: Math.round(r.vm * 10) / 10, writeback: Math.round(r.writeback * 10) / 10, heap_mb: Math.round(r.heap / 1048576) });
    return r;
  }, "web");
  out.web = webOps;
  out.web_vm = reqs;
  // what only the browser answers: the guide (the second prefix) and a
  // refusal of what needs the PC
  out.web_only = await evaluate(`(async () => { const w = document.getElementById("frame").contentWindow;
    const g = await w.fetch("/guide"); const gt = await g.text();
    const t = await w.fetch("/api/try", { method: "POST", headers: { "X-Rpg-Editor": "1" }, body: "{}" });
    return { guide: g.status, guide_html: gt.includes("<h1") || gt.includes("<html"), try: t.status, try_error: (await t.json()).error }; })()`);
  // the monster's picture shown by an <img> of the editor's page
  out.img = await evaluate(`new Promise((res) => { const d = document.getElementById("frame").contentDocument;
    const i = d.createElement("img"); i.onload = () => res({ w: i.naturalWidth, h: i.naturalHeight }); i.onerror = () => res({ error: true });
    i.src = "/api/art/monsters/${cruby.monster_png.pic}.png"; d.body.appendChild(i); })`);
  // the folders compared
  const webFiles = await evaluate(`(async () => { const o = {}; for (const [k, v] of window.fmrbWebHost.folderFiles())
    o[k] = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", v)), (x) => x.toString(16).padStart(2, "0")).join(""); return o; })()`);
  const crFiles = Object.fromEntries(Object.entries(filesOf(cgame)).map(([k, v]) => [k, sha(v)]));
  const orig = Object.fromEntries(Object.entries(filesOf(gameDir)).map(([k, v]) => [k, sha(v)]));
  const keys = [...new Set([...Object.keys(webFiles), ...Object.keys(crFiles)])].sort();
  out.diff = keys.filter((k) => webFiles[k] !== crFiles[k]);
  out.changed = keys.filter((k) => crFiles[k] !== orig[k]);
  out.same = out.diff.length === 0;
  out.logs = logs.filter((l) => /error|warn|EXC/i.test(l)).slice(-10);
  fs.writeFileSync(path.join(workDir, "editor_web.json"), JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out));
  finish(0);
} catch (e) {
  console.log("editor_web: " + e.message + "\nconsole:\n" + logs.slice(-30).join("\n"));
  finish(1);
}
