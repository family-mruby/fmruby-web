// The trial site as rake pages builds it, served under /fmruby-web/ as
// GitHub Pages serves a project site (rake test:play_web): the entry page
// and its links, the play page sending star_well to the studio and starting
// it, then rpg_demo to the same tab (the game before stopped), the studio
// refused when older than the games need, and the editor's VM booting.
//
//   node test/browser/play.mjs PAGES_DIR WORK_DIR
//
// Prints one JSON line; the studio's pictures go to WORK_DIR. CHROME names
// the browser binary.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const [pagesDir, workDir] = process.argv.slice(2);
const PREFIX = "/fmruby-web/";
const types = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".json": "application/json",
                ".css": "text/css", ".png": "image/png", ".txt": "text/plain", ".md": "text/plain" };
let studioMode = "real"; // real | old (says it is 3.4.0)

const web = http.createServer((req, res) => {
  const [p0, q] = req.url.split("?");
  let p = decodeURIComponent(p0);
  if (!p.startsWith(PREFIX)) { res.writeHead(404); return res.end("not found"); }
  p = p.slice(PREFIX.length);
  let f = path.join(pagesDir, p);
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

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "fmrb-web-play-"));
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
const evaluate = async (s, expression, gesture = false) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: gesture }, s);
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600) + "\n" + logs.slice(-15).join("\n"));
  if (r.error) throw new Error(JSON.stringify(r.error));
  return r.result?.result?.value;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const studios = async () => (await send("Target.getTargets")).result.targetInfos
  .filter((t) => t.type === "page" && t.url.includes(PREFIX + "studio/"));
const closeStudios = async () => { for (const t of await studios()) await send("Target.closeTarget", { targetId: t.targetId }); };
const shot = async (file) => {
  const t = (await studios())[0];
  if (!t) return null;
  const s = await attach(t.targetId);
  const png = await evaluate(s, "(() => { const c = document.getElementById('screen') || document.querySelector('canvas'); return c.toDataURL('image/png').split(',')[1]; })()");
  fs.writeFileSync(path.join(workDir, file), Buffer.from(png, "base64"));
  return { file, bytes: Buffer.from(png, "base64").length };
};
const status = async (p) => new Promise((r) => http.get(base + p, (res) => { res.resume(); r(res.statusCode); }));

const out = {};
try {
  const page = (await send("Target.getTargets")).result.targetInfos.find((t) => t.type === "page");
  const pg = await attach(page.targetId);
  const go = async (url, ready) => {
    await send("Page.navigate", { url }, pg);
    for (let i = 0; i < 300; i++) {
      await wait(100);
      if (await evaluate(pg, ready).catch(() => false)) return true;
    }
    throw new Error("not ready: " + url + "\n" + logs.slice(-15).join("\n"));
  };
  // 1. the entry page and what it links to
  await go(base, "document.readyState === 'complete' && !!document.querySelector('a.card')");
  out.entry = await evaluate(pg, `({ lang: document.documentElement.getAttribute("data-lang"),
    cards: [...document.querySelectorAll("a.card")].map((a) => a.getAttribute("href")),
    text: document.body.innerText.slice(0, 600) })`);
  out.links = {};
  for (const p of ["play/", "rpg_editor/", "studio/", "licenses/", "play/games.json", "licenses/picoruby-LICENSE.txt", ".nojekyll"]) {
    out.links[p] = await status(p);
  }
  // 2. the play page: star_well into a new studio tab
  await go(base + "play/", "!!document.querySelector('button.play')");
  out.buttons = await evaluate(pg, "[...document.querySelectorAll('button.play')].map((b) => b.id + ' ' + b.textContent)");
  const press = async (game) => {
    const t0 = Date.now();
    await evaluate(pg, `document.getElementById("play-${game}").click()`, true);
    let st = null;
    for (let i = 0; i < 1800; i++) {
      await wait(100);
      st = await evaluate(pg, "window.fmrbPlay || null");
      if (st && st.state !== "running") break;
    }
    return Object.assign({}, st, { ms: Date.now() - t0, log: await evaluate(pg, "document.getElementById('log').textContent") });
  };
  out.play1 = await press("star_well");
  await wait(6000); // the title drawn
  out.play1.shot = await shot("play1.png");
  out.play1.tabs = (await studios()).length;
  // 3. rpg_demo to the same tab
  out.play2 = await press("rpg_demo");
  await wait(6000);
  out.play2.shot = await shot("play2.png");
  out.play2.tabs = (await studios()).length;
  // 4. a studio older than the games need
  await closeStudios();
  studioMode = "old";
  await wait(5500); // the page stops counting the closed tab as open
  out.old = await press("star_well");
  out.old.tabs = (await studios()).length;
  await closeStudios();
  studioMode = "real";
  // 5. the editor's VM boots under the path
  await go(base + "rpg_editor/", "!!window.fmrbWebBootMs");
  out.editor = { boot_ms: await evaluate(pg, "window.fmrbWebBootMs"),
                 sw_scope: await evaluate(pg, "navigator.serviceWorker.getRegistration().then((r) => new URL(r.scope).pathname)") };
  out.logs = logs.filter((l) => /error|EXC/i.test(l)).slice(-12);
  fs.writeFileSync(path.join(workDir, "play_web.json"), JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out));
  finish(0);
} catch (e) {
  console.log("play_web: " + e.message + "\nconsole:\n" + logs.slice(-30).join("\n"));
  finish(1);
}
