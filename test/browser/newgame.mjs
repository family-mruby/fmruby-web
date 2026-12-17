// A game made in an empty folder from the editor's page (POST /api/new_here).
// Run by rake test:newgame_web with the site rake publish:build made.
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
  await send("Page.navigate", { url: base + "rpg_editor/" }, ed);
  let ready = null;
  for (let i = 0; i < 240 && !ready; i++) { await wait(100); ready = await evaluate(ed, "window.fmrbWebBootMs || null").catch(() => null); }
  if (!ready) throw new Error("the editor's VM did not boot\n" + logs.join("\n"));
  // an empty folder: the form, not the editor
  await evaluate(ed, "window.fmrbWebMount('rpg', {})");
  out.form = await evaluate(ed, "!document.getElementById('newgame').hidden && document.getElementById('frame').hidden");
  const H = "{'x-rpg-editor':'1'}";
  out.bad_id = (await evaluate(ed, `window.fmrbWebHost.request('POST','/api/new_here',{id:'Bad Id',title:'x'},${H})`)).status;
  // the form's own button
  const t0 = Date.now();
  await evaluate(ed, "document.getElementById('ng_id').value='my_rpg'; document.getElementById('ng_title').value='はじめての冒険'; document.getElementById('newgame').requestSubmit()");
  for (let i = 0; i < 300; i++) { await wait(100); if (await evaluate(ed, "!document.getElementById('frame').hidden")) break; }
  out.ms = Date.now() - t0;
  out.state = await evaluate(ed, "document.getElementById('state').textContent");
  const keys = await evaluate(ed, "[...window.fmrbWebHost.folderFiles().keys()]");
  out.files = keys.length;
  out.has = ["my_rpg/my_rpg.app.rb", "my_rpg/my_rpg.app.toml", "my_rpg/scenario/game.json", "my_rpg/scenario/maps/field.rdb"].filter((k) => keys.includes(k)).length;
  await evaluate(ed, `new Promise((res) => { const go = () => { const d = document.getElementById("frame").contentDocument;
    if (d && d.readyState === "complete" && d.defaultView.eval('typeof S !== "undefined" && !!S.project')) res(true); else setTimeout(go, 100); }; go(); })`);
  out.project = await evaluate(ed, `document.getElementById("frame").contentWindow.eval("S.project.id || S.project.app")`);
  out.again = (await evaluate(ed, `window.fmrbWebHost.request('POST','/api/new_here',{id:'other',title:'x'},${H})`)).status;
  const ok = out.form && out.bad_id === 422 && out.has === 4 && out.again === 409 && /my_rpg/.test(String(out.project));
  console.log((ok ? "test:newgame_web: ok " : "test:newgame_web: FAIL ") + JSON.stringify(out));
  finish(ok ? 0 : 1);
} catch (e) { console.log("test:newgame_web: FAIL", e.message, logs.slice(-20).join("\n")); finish(1); }
