// The editor on this PC (rake test:helper_web): the browser version served
// by web/serve.rb with its helper, as rake serve runs it. The editor's frame
// makes the requests that need the PC (a save's backup kept outside the
// folder, the pre-store check's version from git, try in the runtime, a
// new game where the folder is the game), the bake and the pre-store check
// are timed, and the helper is asked by others (no token, another origin,
// another host, an op it does not have, paths out of its place).
//
//   node test/browser/helper.mjs SERVE_DIR OPS_FILE CHECKOUT GAME_DIR WORK_DIR
//
// SERVE_DIR holds rpg_editor/ (the site of CHECKOUT); OPS_FILE is the
// editor's helper ops; CHECKOUT the clone the helper works in (its .work/);
// GAME_DIR the game given to the page (its test mouth). RUNTIME=1: the
// runtime of CHECKOUT is up (FMRB_APPS_* in the environment), so try runs
// the game there twice; else try must say it is not up. Prints one JSON
// line. CHROME names the browser binary.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";

const [serveDir, opsFile, checkout, gameDir, workDir] = process.argv.slice(2);
const game = path.basename(gameDir);
const runtime = process.env.RUNTIME === "1";

function filesOf(dir, rel = "", out = {}) {
  for (const n of fs.readdirSync(path.join(dir, rel)).sort()) {
    const r = rel ? rel + "/" + n : n;
    const st = fs.lstatSync(path.join(dir, r));
    if (st.isDirectory()) filesOf(dir, r, out); else if (st.isFile()) out[r] = fs.readFileSync(path.join(dir, r));
  }
  return out;
}

// --- the server and its helper ------------------------------------------------
const srv = spawn("ruby", [path.join(path.dirname(new URL(import.meta.url).pathname), "..", "..", "web", "serve.rb"),
  serveDir, "0", "/", "--home", "rpg_editor/", "--helper", opsFile, checkout], { stdio: ["ignore", "pipe", "pipe"] });
let srvLog = "";
srv.stderr.on("data", (d) => { srvLog += d; });
const port = await new Promise((res, rej) => {
  let buf = "";
  srv.stdout.on("data", (d) => { buf += d; const m = buf.match(/localhost:(\d+)/); if (m) res(Number(m[1])); });
  srv.on("exit", (c) => rej(new Error("serve.rb ended (" + c + "): " + buf + srvLog)));
  setTimeout(() => rej(new Error("serve.rb did not start: " + buf)), 30000);
});
const origin = `http://127.0.0.1:${port}`;

// a request made by hand (any Host, any Origin): {status, body}
function raw(method, p, headers = {}, body = "") {
  return new Promise((res, rej) => {
    const rq = http.request({ host: "127.0.0.1", port, method, path: p, headers: Object.assign({ "Content-Length": Buffer.byteLength(body) }, headers) }, (r) => {
      let b = "";
      r.on("data", (d) => { b += d; });
      r.on("end", () => res({ status: r.statusCode, body: b }));
    });
    rq.on("error", rej);
    rq.end(body);
  });
}

// another origin (a page an attacker might show in the same browser)
const evil = http.createServer((req, res) => { res.writeHead(200, { "Content-Type": "text/html" }); res.end("<p>other</p>"); });
await new Promise((r) => evil.listen(0, "127.0.0.1", r));
const evilOrigin = `http://127.0.0.1:${evil.address().port}`;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "fmrb-web-helper-"));
const ch = spawn(process.env.CHROME, ["--headless", "--no-sandbox", "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank"],
                 { stdio: ["ignore", "ignore", "pipe"] });
const finish = (code) => { ch.kill("SIGTERM"); srv.kill("SIGINT"); evil.close(); setTimeout(() => { fs.rmSync(profile, { recursive: true, force: true }); process.exit(code); }, 500); };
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r1 = (x) => Math.round(x * 10) / 10;

// a request from the editor's frame (its fetch, through the Service Worker)
const api = (method, p, body) => evaluate(`(async () => {
  const w = document.getElementById("frame").contentWindow;
  const opt = { method: ${JSON.stringify(method)}, headers: {} };
  if (opt.method !== "GET") opt.headers["X-Rpg-Editor"] = "1";
  ${body ? `opt.headers["Content-Type"] = "application/json"; opt.body = ${JSON.stringify(JSON.stringify(body))};` : ""}
  const t0 = performance.now();
  const r = await w.fetch(${JSON.stringify(p)}, opt);
  const text = await r.text();
  const ms = performance.now() - t0;
  const s = window.fmrbWebHost.stats[window.fmrbWebHost.stats.length - 1];
  let json = null; try { json = JSON.parse(text); } catch (e) {}
  return { status: r.status, json, text: text.slice(0, 400), ms, vm: s && s.vm };
})()`);

const out = { port };
try {
  await send("Runtime.enable");
  // the top redirects to the editor
  out.home = await raw("GET", "/", { Host: `127.0.0.1:${port}` });
  await send("Page.navigate", { url: `${origin}/` });
  let boot = null;
  for (let i = 0; i < 240 && !boot; i++) {
    await sleep(100);
    boot = await evaluate("window.fmrbWebBootMs ? {boot: window.fmrbWebBootMs, url: location.pathname} : null").catch(() => null);
  }
  if (!boot) throw new Error("the VM did not boot");
  out.boot = { ms: r1(boot.boot), path: boot.url };
  out.page_config = await evaluate(`fetch("fmrb-site.json").then((r) => r.json()).then((s) => ({ helper: !!(s.config.helper && s.config.helper.token), ops: s.config.helper && s.config.helper.ops }))`);
  const files = filesOf(gameDir);
  const b64 = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.toString("base64")]));
  await evaluate(`(async () => {
    const f = ${JSON.stringify(b64)};
    const files = {};
    for (const k in f) files[k] = Uint8Array.from(atob(f[k]), (c) => c.charCodeAt(0));
    await window.fmrbWebMount(${JSON.stringify(game)}, files);
  })()`);
  for (let i = 0; i < 200; i++) {
    await sleep(50);
    if (await evaluate(`!!window.fmrbWebHost.stats.find((x) => x.path === "/api/project")`)) break;
  }

  // a map saved: the copy before it goes to the PC's .work/rpg_editor/backup
  const pr = (await api("GET", "/api/project")).json;
  const map = pr.maps[0].name;
  const m = (await api("GET", "/api/maps/" + map)).json;
  const rows = m.rows.slice();
  rows[1] = rows[1].slice(0, 1) + rows[1][2] + rows[1].slice(2);
  const saved = await api("PUT", "/api/maps/" + map, { rows, version: m.version });
  const bdir = saved.json && saved.json.backup && path.join(checkout, saved.json.backup);
  const kept = bdir && path.join(bdir, "scenario", "src", "maps", map + ".txt");
  out.backup = { status: saved.status, backup: saved.json && saved.json.backup, on_pc: !!kept && fs.existsSync(kept),
                 same_as_before: !!kept && fs.existsSync(kept) && fs.readFileSync(kept).equals(files[`scenario/src/maps/${map}.txt`]) };

  // bake and the pre-store check, timed: twice each (the second with the pictures decoded)
  out.times = {};
  for (const k of ["bake_1", "prestore_1", "bake_2", "prestore_2"]) {
    const r = k.startsWith("bake") ? await api("POST", "/api/bake") : await api("GET", "/api/prestore");
    if (r.status !== 200) throw new Error(k + ": " + r.status + " " + r.text);
    out.times[k] = { ms: r1(r.ms), vm: r1(r.vm) };
    if (k.startsWith("bake")) out.bake_ok = r.json.ok;
    else out.prestore = r.json.items.map((i) => `${i.state} ${i.label}: ${String(i.detail).split("\n")[0]}`);
  }
  // the version as git has it (what server.rb compares with)
  out.version_item = out.prestore.find((s) => / (版|バージョン) /.test(s));   // the old label too (wording:ok)

  // a new game beside the game: refused (the folder is the game)
  const ng = await api("POST", "/api/new_game", { id: "w6_new", title: "W6" });
  out.new_game = { status: ng.status, error: ng.json && ng.json.error };

  // try in the runtime
  const at = { map, x: 3, y: 3, dir: "down", level: 1, flags: "", items: "" };
  const t1 = await api("POST", "/api/try", at);
  out.try1 = { status: t1.status, ms: r1(t1.ms), error: t1.json && t1.json.error,
               running: t1.json && t1.json.running, pid: t1.json && t1.json.pid, sent_files: t1.json && t1.json.sent_files,
               sent_bytes: t1.json && t1.json.sent_bytes, previous_save: t1.json && t1.json.previous_save,
               installed_with: t1.json && t1.json.installed_with, errors: t1.json && t1.json.errors };
  if (runtime && t1.status === 200) {
    await sleep(2500);
    const shot = path.join(workDir, "try1.png");
    execFileSync("ruby", [path.join(checkout, "tools", "fmrb_dev.rb"), "shot", shot], { stdio: "ignore" });
    out.try1.shot = fs.existsSync(shot) ? shot : null;
    const t2 = await api("POST", "/api/try", at);
    out.try2 = { status: t2.status, ms: r1(t2.ms), error: t2.json && t2.json.error, running: t2.json && t2.json.running,
                 pid: t2.json && t2.json.pid, sent_files: t2.json && t2.json.sent_files, previous_save: t2.json && t2.json.previous_save,
                 stopped_before: t2.json && t2.json.stopped_before };
    await sleep(2500);
    const shot2 = path.join(workDir, "try2.png");
    execFileSync("ruby", [path.join(checkout, "tools", "fmrb_dev.rb"), "shot", shot2], { stdio: "ignore" });
    out.try2.shot = fs.existsSync(shot2) ? shot2 : null;
    out.try2.kept_on_pc = !!out.try2.previous_save && fs.existsSync(path.join(checkout, out.try2.previous_save));
  }

  // --- the helper asked by others ---------------------------------------------
  const site = JSON.parse((await raw("GET", "/rpg_editor/fmrb-site.json", { Host: `127.0.0.1:${port}` })).body);
  const token = site.config.helper.token;
  const good = { Host: `127.0.0.1:${port}`, Origin: origin, "X-Fmrb-Helper": token, "Content-Type": "application/json" };
  const sec = {};
  sec.ok = await raw("POST", "/fmrb-helper/registry", good, "{}");
  sec.no_token = await raw("POST", "/fmrb-helper/registry", Object.assign({}, good, { "X-Fmrb-Helper": "" }), "{}");
  sec.wrong_token = await raw("POST", "/fmrb-helper/registry", Object.assign({}, good, { "X-Fmrb-Helper": "0".repeat(token.length) }), "{}");
  sec.other_origin = await raw("POST", "/fmrb-helper/registry", Object.assign({}, good, { Origin: evilOrigin }), "{}");
  sec.no_origin = await raw("POST", "/fmrb-helper/registry", Object.fromEntries(Object.entries(good).filter(([k]) => k !== "Origin")), "{}");
  sec.cross_site = await raw("POST", "/fmrb-helper/registry", Object.assign({}, good, { "Sec-Fetch-Site": "cross-site" }), "{}");
  sec.other_host = await raw("POST", "/fmrb-helper/registry", Object.assign({}, good, { Host: `evil.example:${port}` }), "{}");
  sec.other_host_site = await raw("GET", "/rpg_editor/fmrb-site.json", { Host: `evil.example:${port}` });
  sec.get = await raw("GET", "/fmrb-helper/registry", good);
  sec.no_op = await raw("POST", "/fmrb-helper/run", good, JSON.stringify({ cmd: "id" }));
  sec.keep_up = await raw("POST", "/fmrb-helper/keep", good, JSON.stringify({ files: { "backup/../../../x.txt": "eA==" } }));
  sec.keep_abs = await raw("POST", "/fmrb-helper/keep", good, JSON.stringify({ files: { "/tmp/x.txt": "eA==" } }));
  sec.keep_other = await raw("POST", "/fmrb-helper/keep", good, JSON.stringify({ files: { "stage/star_well/x.rb": "eA==" } }));
  sec.stage_id = await raw("POST", "/fmrb-helper/stage", good, JSON.stringify({ apps: [{ id: "../../x", files: {} }] }));
  sec.put_up = await raw("POST", "/fmrb-helper/put", good, JSON.stringify({ id: "star_well", files: { "../../../x.rb": "eA==" } }));
  sec.not_json = await raw("POST", "/fmrb-helper/registry", good, "[1]");
  // a page of another origin in the same browser: it can neither read the
  // token nor call the helper
  await send("Page.navigate", { url: evilOrigin + "/" });
  await sleep(500);
  sec.browser_other_origin = await evaluate(`(async () => {
    const o = {};
    try { const r = await fetch(${JSON.stringify(origin + "/rpg_editor/fmrb-site.json")}); o.site = r.status + " " + (await r.text()).slice(0, 40); } catch (e) { o.site = "blocked: " + e.message; }
    try { const r = await fetch(${JSON.stringify(origin + "/fmrb-helper/registry")}, { method: "POST", headers: { "Content-Type": "application/json", "X-Fmrb-Helper": ${JSON.stringify(token)} }, body: "{}" }); o.helper = r.status + " " + (await r.text()).slice(0, 40); } catch (e) { o.helper = "blocked: " + e.message; }
    try { const r = await fetch(${JSON.stringify(origin + "/fmrb-helper/registry")}, { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain" }, body: "{}" }); o.no_cors = "opaque " + r.type; } catch (e) { o.no_cors = "blocked: " + e.message; }
    return o; })()`);
  for (const k of Object.keys(sec)) if (sec[k] && sec[k].body !== undefined) sec[k] = { status: sec[k].status, body: sec[k].body.slice(0, 120) };
  out.security = sec;
  out.logs = logs.filter((l) => /error|warn|EXC/i.test(l)).slice(-10);
  out.server_log = srvLog.slice(-1500);
  fs.writeFileSync(path.join(workDir, "helper_web.json"), JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out));
  finish(0);
} catch (e) {
  console.log("helper_web: " + e.message + "\nconsole:\n" + logs.slice(-30).join("\n") + "\nserver:\n" + srvLog.slice(-2000));
  finish(1);
}
