// The demos of the development site (web/demos.rb) in headless Chromium
// (rake test:demos_web): each demo's page opened as a visitor would, the
// app's page in its frame looked at, and what the visitor does there:
//   playground  the first example runs; a config.ru typed into the editor
//               runs (Run) and its page shows what it says; the Sinatra
//               example (ruby app.rb); a request sent from the page
//   wiki        a page written and saved in the frame, still there after the
//               page is opened again (kept in IndexedDB)
//   todo        an item added through the page (fetch to the JSON API)
//   webrick     servlet.rb's /simple, then mount_proc.rb picked
// One line "RESULT {json}" at the end; pictures of each into SHOTS.
//
//   node test/browser/demos.mjs SITE_DIR DEMOS_PATH SHOTS
//
// SITE_DIR is served at /, the demos at /DEMOS_PATH (demos/). CHROME names
// the browser binary.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const [siteDir, demosPath, shots] = process.argv.slice(2);
const types = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".json": "application/json",
                ".css": "text/css" };
const web = http.createServer((req, res) => {
  const [p0, q] = req.url.split("?");
  let f = path.join(siteDir, decodeURIComponent(p0));
  if (!f.startsWith(siteDir)) { res.writeHead(404); return res.end("not found"); }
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
const base = `${origin}/${demosPath}`;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "fmrb-web-demos-"));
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
  if (m.method === "Runtime.exceptionThrown") {
    const d = m.params.exceptionDetails;
    logs.push("EXC " + ((d.exception && d.exception.description) || JSON.stringify(d)).slice(0, 600));
  }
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
// until f() (an expression in the page) is truthy: its value
const until = async (s, expr, what, n = 150) => {
  for (let i = 0; i < n; i++) {
    const v = await evaluate(s, expr).catch(() => null);
    if (v) return v;
    await wait(100);
  }
  throw new Error("waited in vain: " + what + "\n" + logs.slice(-20).join("\n"));
};
const FRAME = `document.getElementById("frame").contentDocument`;
const frameText = (s, re, what) => until(s, `(() => { const d = ${FRAME}; const t = d && d.readyState === "complete" && d.body ? d.body.innerText : "";
  return ${re}.test(t) ? t.slice(0, 300) : null; })()`, what);
const shot = async (s, name) => {
  const r = await send("Page.captureScreenshot", { format: "png" }, s);
  const f = path.join(shots, name + ".png");
  fs.writeFileSync(f, Buffer.from(r.result.data, "base64"));
  return f;
};
const open = async (s, url) => {
  await send("Page.navigate", { url }, s);
  await until(s, `document.readyState === "complete" && !!window.fmrbWebReady`, "the page " + url);
  return until(s, `window.fmrbWebReady.then(() => window.fmrbWebBootMs || 1, () => null)`, "the VM of " + url);
};

const result = { boot: {}, shots: [] };
try {
  fs.mkdirSync(shots, { recursive: true });
  const page = (await send("Target.getTargets")).result.targetInfos.find((t) => t.type === "page");
  const s = (await send("Target.attachToTarget", { targetId: page.targetId, flatten: true })).result.sessionId;
  await send("Runtime.enable", {}, s);
  await send("Page.enable", {}, s);
  await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false }, s);

  // the list of the demos
  await send("Page.navigate", { url: base }, s);
  result.list = await until(s, `document.readyState === "complete" && [...document.querySelectorAll("a.card")].map((a) => a.getAttribute("href"))`, "the list");
  result.shots.push(await shot(s, "demos"));
  await evaluate(s, "fmrbSwitchLang(), true");
  result.list_ja = await evaluate(s, `document.querySelector("h1 [lang=ja]").innerText`);
  result.shots.push(await shot(s, "demos_ja"));
  await evaluate(s, "fmrbSwitchLang(), true");

  // the playground: the first example, then a config.ru typed in
  result.boot.playground = Math.round(await open(s, base + "playground/"));
  result.play_first = await frameText(s, "/Hello from config.ru/", "the first example's page");
  const mine = [
    "class Shout",
    "  def initialize(app)",
    "    @app = app",
    "  end",
    "",
    "  def call(env)",
    "    s, h, b = @app.call(env)",
    "    [s, h, b.map(&:upcase)]",
    "  end",
    "end",
    "",
    "use Shout",
    "run ->(env) { [200, { \"content-type\" => \"text/plain\" }, [\"typed here: \" + env[\"PATH_INFO\"]]] }",
    ""].join("\n");
  await evaluate(s, `(() => { const c = document.getElementById("code"); c.value = ${JSON.stringify(mine)}; document.getElementById("run").click(); return true; })()`);
  result.play_typed = await frameText(s, "/TYPED HERE: \\//", "the typed config.ru's page");
  result.shots.push(await shot(s, "playground"));
  // a request from the page: its headers
  await evaluate(s, `(() => { window.fmrbPlayground.load("use"); return window.fmrbPlayground.run(); })()`);
  await frameText(s, "/use and map/", "the use example");
  await evaluate(s, `(() => { document.getElementById("path").value = "/"; document.getElementById("send").click(); return true; })()`);
  result.play_send = await until(s, `(() => { const t = document.getElementById("response").textContent; return /x-stamp/.test(t) ? t.split("\\n").slice(0, 8).join("\\n") : null; })()`, "the response of a request sent");
  result.shots.push(await shot(s, "playground_use"));
  await evaluate(s, `(() => { window.fmrbPlayground.load("sinatra"); return window.fmrbPlayground.run(); })()`);
  result.play_sinatra = await frameText(s, "/Hello world!/", "the Sinatra example");
  await evaluate(s, `(() => { window.fmrbPlayground.load("httpd"); return window.fmrbPlayground.run(); })()`);
  result.play_httpd = await frameText(s, /ruby -run -e httpd/.toString(), "the httpd example");
  await evaluate(s, `(() => { window.fmrbPlayground.load("static"); return window.fmrbPlayground.run(); })()`);
  result.play_static = await frameText(s, "/public\\/index.html/", "the static example (a redirect on the frame's first page)");
  // public/css/site.css took effect: the heading's colour
  result.play_static_css = await until(s, `(() => { const h = ${FRAME}.querySelector("h1"); const c = h && getComputedStyle(h).color; return c === "rgb(43, 94, 167)" ? c : null; })()`, "the static example's CSS");

  // the wiki: a page written in the frame, still there when the page is opened again
  result.boot.wiki = Math.round(await open(s, base + "wiki/"));
  await frameText(s, "/Pages/", "the wiki's list");
  await evaluate(s, `(() => { const d = ${FRAME}; d.querySelector("input[name=name]").value = "Ruby のメモ"; d.forms[0].submit(); return true; })()`);
  await until(s, `(() => { const d = ${FRAME}; return d && d.readyState === "complete" && d.querySelector("textarea"); })()`, "the edit form");
  await evaluate(s, `(() => { const d = ${FRAME}; d.querySelector("textarea").value = "# Ruby のメモ\\n\\nPicoRuby で **Sinatra** が動く。\\n\\n- rack\\n- [[Home]]\\n"; d.forms[0].submit(); return true; })()`);
  result.wiki_saved = await frameText(s, "/Sinatra/", "the saved page");
  result.wiki_html = await evaluate(s, `${FRAME}.querySelector(".text").innerHTML`);
  await wait(300); // the files written back to IndexedDB
  result.boot.wiki_again = Math.round(await open(s, base + "wiki/"));
  result.wiki_kept = await frameText(s, /Ruby のメモ/.toString(), "the page kept after opening again");
  await evaluate(s, `(() => { const a = [...${FRAME}.querySelectorAll("a")].find((x) => /メモ/.test(x.textContent)); a.click(); return true; })()`);
  await frameText(s, "/PicoRuby/", "the kept page");
  result.shots.push(await shot(s, "wiki"));

  // the TODO list: added through its page
  result.boot.todo = Math.round(await open(s, base + "todo/"));
  await frameText(s, "/GET api\\/todos -> 200/", "the TODO page's first GET");
  await evaluate(s, `(() => { const d = ${FRAME}; d.getElementById("title").value = "牛乳を買う"; d.getElementById("add").requestSubmit(); return true; })()`);
  await frameText(s, /牛乳/.toString(), "the item added");
  await evaluate(s, `(() => { const d = ${FRAME}; d.getElementById("title").value = "R3 の報告"; d.getElementById("add").requestSubmit(); return true; })()`);
  await frameText(s, "/R3/", "the second item");
  await evaluate(s, `(() => { const d = ${FRAME}; d.querySelector("li input[type=checkbox]").click(); return true; })()`);
  await until(s, `${FRAME}.querySelector("li.done") ? true : null`, "the ticked item drawn");
  result.todo_items = await evaluate(s, `[...${FRAME}.querySelectorAll("li")].map((l) => (l.className ? "[x] " : "[ ] ") + l.querySelector("span").textContent)`);
  result.shots.push(await shot(s, "todo"));

  // WEBrick: servlet.rb, its /simple, then mount_proc.rb
  result.boot.webrick = Math.round(await open(s, base + "webrick/"));
  result.webrick_page = await frameText(s, "/public_html/", "public_html/index.html");
  result.shots.push(await shot(s, "webrick"));
  await evaluate(s, `(() => { const a = [...${FRAME}.querySelectorAll("a")].find((x) => x.textContent === "simple"); a.click(); return true; })()`);
  result.webrick_simple = await frameText(s, "/you got a page/", "the servlet's page");
  await evaluate(s, `(() => { const p = document.getElementById("program"); p.value = "mount_proc.rb"; p.onchange(); return true; })()`);
  result.webrick_proc = await frameText(s, "/^Hello, world!/", "mount_proc's page");
  result.webrick_source = await evaluate(s, `document.getElementById("source").textContent.split("\\n").find((l) => /mount_proc '/.test(l))`);
  result.shots.push(await shot(s, "webrick_mount_proc"));

  result.browser = (await send("Browser.getVersion")).result?.product;
  console.log("RESULT " + JSON.stringify(result));
  finish(0);
} catch (e) { console.log("FAIL " + e.message + "\n" + logs.slice(-25).join("\n")); finish(1); }
