// The demos' pages (web/demos.rb builds them): a Ruby web app in the VM of
// this tab, its pages in the frame. What the page does comes from its
// fmrb-site.json (config):
//   mode "rack"      config_ru read by rack's Rack::Builder (FmrbWeb::RackApp)
//   mode "program"   one of programs run as `ruby FILE` (FmrbWeb::Program),
//                    env set first; the select #program picks it
//   mode "playground" the playground (playground.js)
// data: the directory in the VM where the app keeps its files. They are
// kept in this browser (IndexedDB, one entry per demo) and put back there
// when the page opens: the one place the demos keep anything.
import { FmrbWebHost } from "./fmrb-web/host.js";

const DB = "fmrb-web-demos";
const STORE = "files";
const $ = (id) => document.getElementById(id);

function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbDo(mode, fn) {
  const db = await idb();
  try {
    return await new Promise((res, rej) => {
      const tx = db.transaction(STORE, mode);
      const rq = fn(tx.objectStore(STORE));
      tx.oncomplete = () => res(rq && rq.result);
      tx.onerror = () => rej(tx.error);
    });
  } finally { db.close(); }
}

// A demo's kept files: {rel: Uint8Array}
export async function loadFiles(key) {
  try { return (await idbDo("readonly", (s) => s.get(key))) || {}; } catch (e) { return {}; }
}
export async function saveFiles(key, map) {
  await idbDo("readwrite", (s) => s.put(Object.fromEntries(map), key));
}
export async function forgetFiles(key) {
  await idbDo("readwrite", (s) => s.delete(key));
}

// A Ruby string literal of s (no interpolation)
export function rubyStr(s) {
  return '"' + String(s).replace(/[\\"#]/g, (c) => "\\" + c).replace(/\n/g, "\\n").replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t").replace(/[\x00-\x1f\x7f]/g, (c) => "\\x" + c.charCodeAt(0).toString(16).padStart(2, "0")) + '"';
}

// The Ruby that makes FmrbWeb.app: a config.ru, or a program (args: a ruby
// command line without "ruby") run from dir with env set
export function rackCode(configRu) {
  return `require "fmrb_web/rack_app"\nFmrbWeb.app = FmrbWeb::RackApp.load(${rubyStr(configRu)}, mount: "/app")\n`;
}
export function programCode(args, dir, env) {
  const sets = Object.entries(env || {}).map(([k, v]) => `ENV[${rubyStr(k)}] = ${rubyStr(v)}\n`).join("");
  return `require "fmrb_web/program"\n${sets}FmrbWeb.app = FmrbWeb::Program.serve([${args.map(rubyStr).join(", ")}], chdir: ${rubyStr(dir)}, mount: "/app")\n`;
}

// The page's log (#log): the VM's output, the last lines kept
export function logger() {
  const lines = [];
  return (text, error) => {
    lines.push((error ? "! " : "") + text);
    if (lines.length > 300) lines.splice(0, lines.length - 300);
    const el = $("log");
    if (el) { el.textContent = lines.join("\n"); el.scrollTop = el.scrollHeight; }
  };
}

export function setState(text, error) {
  const el = $("state");
  el.textContent = text;
  el.className = "state" + (error ? " error" : "");
}

export function firstLine(e) {
  return String((e && e.message) || e).split("\n").find((l) => l.trim() && !/^Error:?\s*$/.test(l.trim())) || String(e);
}

// The host of a demo page: the VM booted with the site's bundles
export async function makeHost(site, extra = {}) {
  const log = logger();
  const host = new FmrbWebHost(Object.assign({
    prefixes: site.prefixes, bundles: site.bundles, key: site.name, boot: site.boot,
    onLog: (t, e) => log(t, e), onState: () => {},
  }, extra));
  window.fmrbWebHost = host;
  host.watchFrame($("frame"));
  return host;
}

export function showFrame(host, path) {
  const url = host.iframeUrl(path || "app/");
  $("frame").src = url;
  const open = $("open");
  if (open) { open.href = url; open.hidden = false; }
}

export async function startDemo(name) {
  const site = await (await fetch("fmrb-site.json")).json();
  const cfg = site.config || {};
  const data = cfg.data || null;
  let saving = Promise.resolve();
  const host = await makeHost(site, {
    onChanges: () => { saving = saving.then(() => saveFiles(name, host.folderFiles())).catch(() => {}); return saving; },
  });
  const pick = $("program");
  const source = $("source");
  const t0 = performance.now();
  let started = false;
  // the app read (again) in a fresh VM, its kept files put back first
  const boot = async () => {
    setState("starting");
    const t = performance.now();
    if (started) await host.restart(); else { await host.start(); started = true; }
    if (data) await host.mountFiles(name, await loadFiles(name), data);
    let code;
    if (cfg.mode === "program") {
      const file = pick ? pick.value : cfg.programs[0];
      code = programCode([file], "/rack", cfg.env);
      if (source && cfg.sources) source.textContent = cfg.sources[file] || "";
      const cmd = $("cmd");
      if (cmd) cmd.textContent = `cd webrick && HOME=$PWD ruby ${file}      # http://localhost:8000/`;
    } else {
      code = rackCode(cfg.config_ru);
    }
    await host.run(code);
    const ms = performance.now() - t;
    window.fmrbWebBootMs = window.fmrbWebBootMs || performance.now() - t0;
    setState(`ready (${Math.round(ms)} ms)`);
    showFrame(host, "app/");
  };
  window.fmrbWebReady = boot().catch((e) => { setState("the app did not start: " + firstLine(e), true); throw e; });
  if (pick) pick.onchange = () => { window.fmrbWebReady = boot().catch((e) => setState(firstLine(e), true)); };
  $("reload").onclick = () => { $("frame").contentWindow.location.reload(); };
  const reset = $("reset");
  if (reset) {
    reset.onclick = async () => {
      if (!window.confirm(document.documentElement.getAttribute("data-lang") === "ja"
        ? "このブラウザに保存したデータを消して、最初から始めますか?" : "Remove what was kept in this browser and start empty?")) return;
      await saving;
      await forgetFiles(name);
      window.fmrbWebReady = boot().catch((e) => setState(firstLine(e), true));
    };
  }
  return host;
}
