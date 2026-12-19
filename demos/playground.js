// The config.ru playground: files edited here are put into a fresh VM at
// /play on each run, and the command (rackup, or a ruby command line) is
// what makes the app: rackup reads config.ru with rack's Rack::Builder,
// `ruby ...` runs the program (FmrbWeb::Program; a Sinatra app in the
// classic form, ruby -run -e httpd .). What was written is kept in this
// browser's localStorage, per example.
import { makeHost, rackCode, programCode, setState, showFrame, firstLine } from "./demo.js";

const $ = (id) => document.getElementById(id);
const KEY = "fmrb-web-playground";
const lang = () => document.documentElement.getAttribute("data-lang") || "en";

const site = await (await fetch("fmrb-site.json")).json();
const root = (site.config && site.config.root) || "/play";
const examples = (await (await fetch("examples.json")).json()).examples;
let saved = {};
try { saved = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (e) { saved = {}; }
let ex = examples.find((e) => e.id === saved.current) || examples[0];
let files = {};
let command = "";
let current = null;

function store() {
  saved.current = ex.id;
  saved[ex.id] = { files, command, current };
  try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch (e) { /* storage may be off */ }
}

function load(e, fresh) {
  ex = e;
  const s = !fresh && saved[e.id];
  files = Object.assign({}, s ? s.files : e.files);
  command = s ? s.command : e.command;
  const names = Object.keys(files);
  current = s && names.includes(s.current) ? s.current : (names.find((n) => /config\.ru$|\.rb$/.test(n)) || names[0]);
  $("command").value = command;
  drawFiles();
}

function drawFiles() {
  $("files").replaceChildren(...Object.keys(files).sort().map((n) => {
    const b = document.createElement("button");
    b.textContent = n;
    b.className = n === current ? "on" : "";
    b.onclick = () => { keep(); current = n; drawFiles(); };
    return b;
  }));
  $("code").value = current ? files[current] : "";
}

function keep() {
  if (current) files[current] = $("code").value;
  command = $("command").value.trim();
  store();
}

function drawExamples() {
  $("example").replaceChildren(...examples.map((e) => {
    const o = document.createElement("option");
    o.value = e.id;
    o.textContent = e.label[lang()] || e.label.en;
    o.selected = e.id === ex.id;
    return o;
  }));
}

// A command line split as a shell would (spaces, '...' and "...")
function words(s) {
  const out = [];
  const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(s))) out.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, "$1") : m[2] !== undefined ? m[2] : m[3]);
  return out;
}

function appCode(cmd) {
  const w = words(cmd);
  if (w[0] === "rackup") {
    const ru = w.slice(1).find((a) => !a.startsWith("-")) || "config.ru";
    return rackCode(root + "/" + ru);
  }
  if (w[0] === "ruby") return programCode(w.slice(1), root, {});
  throw new Error(lang() === "ja" ? "コマンドは rackup か ruby ... で書いてください" : "the command is rackup or ruby ...");
}

const host = await makeHost(site);
let started = false;
let running = Promise.resolve();

async function run() {
  keep();
  const enc = new TextEncoder();
  const bytes = Object.fromEntries(Object.entries(files).map(([n, t]) => [n, enc.encode(t)]));
  setState(lang() === "ja" ? "動かしています…" : "starting...");
  const t = performance.now();
  try {
    const code = appCode(command);
    if (started) await host.restart(); else { await host.start(); started = true; }
    await host.mountFiles("play", bytes, root);
    await host.run(code);
    const ms = Math.round(performance.now() - t);
    window.fmrbWebBootMs = window.fmrbWebBootMs || ms;
    setState(`${lang() === "ja" ? "動いています" : "running"} (${ms} ms): ${command}`);
    showFrame(host, "app/");
  } catch (e) {
    setState(firstLine(e), true);
    $("frame").removeAttribute("src");
    throw e;
  }
}

// One request to the app, its status, headers and the start of its body
async function send() {
  const method = $("method").value;
  let path = $("path").value.trim() || "/";
  if (!path.startsWith("/")) path = "/" + path;
  const url = new URL(host.iframeUrl("app" + path), location.href);
  const t = performance.now();
  try {
    const r = await fetch(url, { method, cache: "no-store", redirect: "manual" });
    const head = [`${method} ${path} -> ${r.status || "(redirect)"} ${r.statusText} (${Math.round(performance.now() - t)} ms)`];
    for (const [k, v] of r.headers) head.push(`${k}: ${v}`);
    const body = method === "HEAD" ? "" : await r.text();
    $("response").textContent = head.join("\n") + "\n\n" + body.slice(0, 2000) + (body.length > 2000 ? "\n..." : "");
  } catch (e) {
    $("response").textContent = String(e);
  }
}

$("example").onchange = () => { keep(); load(examples.find((e) => e.id === $("example").value)); store(); window.fmrbWebReady = running = run().catch(() => {}); };
$("restore").onclick = () => { load(ex, true); store(); window.fmrbWebReady = running = run().catch(() => {}); };
$("run").onclick = () => { window.fmrbWebReady = running = running.then(run, run).catch(() => {}); };
$("send").onclick = send;
$("path").onkeydown = (e) => { if (e.key === "Enter") send(); };
$("code").onkeydown = (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $("run").click(); }
  if (e.key === "Tab") {
    e.preventDefault();
    const el = e.target;
    const a = el.selectionStart;
    el.setRangeText("  ", a, el.selectionEnd, "end");
  }
};
$("command").onkeydown = (e) => { if (e.key === "Enter") $("run").click(); };
$("addfile").onclick = () => {
  keep();
  const n = window.prompt(lang() === "ja" ? "ファイルの名前 (例: public/style.css)" : "File name (e.g. public/style.css)");
  if (!n || /(^|\/)\.\.(\/|$)/.test(n) || n.startsWith("/")) return;
  if (!(n in files)) files[n] = "";
  current = n;
  drawFiles();
  store();
};
$("rmfile").onclick = () => {
  if (!current) return;
  delete files[current];
  current = Object.keys(files)[0] || null;
  drawFiles();
  store();
};
window.fmrbOnLang = drawExamples;
window.fmrbPlayground = { run: () => (window.fmrbWebReady = running = running.then(run, run)), load: (id) => load(examples.find((e) => e.id === id), true) };

load(ex);
drawExamples();
window.fmrbWebReady = running = run();
