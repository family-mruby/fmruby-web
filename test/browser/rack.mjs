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

// One request from the app's frame: what run.rb prints for it (a.mask,
// a.skip, c.nobody and the location as run.rb treats them). A redirect
// (fetch cannot read a 3xx's location) is asked of the VM directly, as the
// Service Worker would relay it, and then followed from the frame: where it
// lands (follow) must be inside the site.
const ASK = `async (c, i, compare, a, app) => {
  const w = document.getElementById("frame").contentWindow;
  const url = new URL("app" + c.path + (c.query ? "?" + c.query : ""), document.baseURI).href;
  const init = { method: c.method, headers: c.headers || {}, redirect: "manual", cache: "no-store" };
  if (c.body !== undefined) init.body = c.body;
  let status, hget, buf, follow = null;
  if (c.redirect) {
    const body = new TextEncoder().encode(c.body || "");
    const headers = Object.assign({ host: location.host }, c.headers || {});
    const raw = { path: "/app" + c.path, query: c.query || "", base: "/" + app, scheme: location.protocol.replace(/:$/, "") };
    const r = await window.fmrbWebHost.post({ t: "call", req: { method: c.method, path: decodeURIComponent(raw.path), query: {}, headers, body, raw } }, [body.buffer]);
    status = r.status;
    const lower = {};
    for (const [k, v] of Object.entries(r.headers)) lower[k.toLowerCase()] = v;
    hget = (k) => (k in lower ? lower[k] : null);
    buf = new Uint8Array(r.body);
    const f = await w.fetch(url, Object.assign({}, init, { redirect: "follow" }));
    const u = new URL(f.url);
    follow = { status: f.status, redirected: f.redirected, path: u.pathname + u.search, text: (await f.text()).slice(0, 200) };
  } else {
    const r = await w.fetch(url, init);
    status = r.status;
    hget = (k) => r.headers.get(k);
    buf = new Uint8Array(await r.arrayBuffer());
  }
  const sn = "/" + app + "/app";
  let keep = compare.filter((k) => !(a.skip || []).includes(k));
  if (a.mask) {
    const re = new RegExp(a.mask, "g");
    const text = new TextDecoder().decode(buf);
    if (re.test(text)) { buf = new TextEncoder().encode(text.replace(new RegExp(a.mask, "g"), "#")); keep = keep.filter((k) => k !== "content-length"); }
  }
  const headers = {};
  for (const k of keep) {
    let v = hget(k);
    if (v === null) continue;
    if (k === "location") {
      v = v.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\\/\\/[^/?#]*/, "");
      if (v === sn || v.startsWith(sn + "/") || v.startsWith(sn + "?")) v = v.slice(sn.length);
      if (v === "") v = "/";
    }
    headers[k] = v;
  }
  const out = { i, app: c.app, status, headers };
  if (c.nobody) {
    delete out.headers["content-length"];
    const text = new TextDecoder().decode(buf);
    out.contains = Object.fromEntries((c.contains || []).map((w) => [w, text.includes(w)]));
  } else {
    const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map((b) => b.toString(16).padStart(2, "0")).join("");
    out.bytes = buf.length; out.sha256 = sha;
    if ((headers["content-type"] || "").startsWith("text/") && buf.length < 4000) out.body = new TextDecoder().decode(buf);
  }
  return { out, follow };
}`;

const result = { boot: {}, page: {}, follow: [] };
const apps0 = spec.apps || {};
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
      const r = await evaluate(s, `(${ASK})(${JSON.stringify(c)}, ${i}, ${JSON.stringify(spec.compare)}, ${JSON.stringify(apps0[app] || {})}, ${JSON.stringify(app)})`);
      console.log(JSON.stringify(r.out));
      if (r.follow) result.follow.push(Object.assign({ i, app }, r.follow));
    }
    // a redirect followed by the frame itself (a navigation through the Service Worker)
    const nav = { webrick: "app/go", httpd: "app/docs", sinatra_base: "app/old" }[app];
    if (nav) {
      await evaluate(s, `(() => { const f = document.getElementById("frame"); const u = new URL(${JSON.stringify(nav)}, document.baseURI);
        u.searchParams.set("vm", new URL(f.src).searchParams.get("vm")); f.contentWindow.location.href = u.href; })()`);
      let got = null;
      for (let i = 0; i < 100; i++) {
        await wait(100);
        got = await evaluate(s, `(() => { const d = document.getElementById("frame").contentDocument;
          return d && d.readyState === "complete" && d.body ? { path: d.location.pathname, text: d.body.innerText.slice(0, 120) } : null; })()`).catch(() => null);
        if (got && got.path !== "/" + app + "/" + nav && got.text) break;
      }
      result.page[app + "_redirect"] = got;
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
  console.log("RESULT " + JSON.stringify({ boot: result.boot, page: result.page, follow: result.follow, browser: result.browser }));
  finish(0);
} catch (e) { console.log("FAIL " + e.message + "\n" + logs.slice(-20).join("\n")); finish(1); }
