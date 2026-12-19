// The VM in a Web Worker: one picoruby.wasm, one VM, requests answered one
// at a time (web/host.js is the page's side, web/ruby/fmrb_web.rb the
// Ruby's).
//
// Messages in (each answered with {t: "done", seq, ...} or {t: "error", seq, error}):
//   {t: "boot", seq, bundles: [url..], run: "ruby"}   the VM made, bundles unpacked, Ruby run
//   {t: "mount", seq, root, files: [[rel, Uint8Array]..]}  a folder's files put under root
//   {t: "run", seq, code}                             Ruby run (its error back)
//   {t: "call", seq, req: {method, path, query, headers, body, raw}}
//       raw (from the Service Worker, may be absent): {path, query, base, scheme}
//       -> {status, headers, body, changes: [[rel, Uint8Array | null]..], ms, heap}
//          changes: the files under the mounted root written or removed by it
// Messages out besides: {t: "log", text, error}.
//
// The VM may ask the outside for something that takes time (FmrbWeb.host in
// web/ruby/fmrb_web.rb): it writes /fmrb/io/host/<n>.call (JSON {op, ..})
// and sleeps until <n>.ret appears ({result} or {error}). Looked at whenever
// every task sleeps. The ops (HOST_OPS):
//   fetch    {url}                      -> {status, body (text)}
//   channel  {name, msg, timeout_ms}    -> {reply} or {timeout: true}
//            a request on a BroadcastChannel of this origin: {id, cmd: msg}
//            posted, the first {re: id, ..} that comes back is the reply
//   helper   {url, token, body}         -> {status, result} or {status, error}
//            a POST of body (JSON) to the PC's helper (web/helper.rb, rake
//            serve) with its token; FmrbWeb.helper in Ruby
import createModule from "./picoruby.js";

const IO = "/fmrb/io";
const HOST = IO + "/host";
const hostBusy = new Set(); // <n> of the calls being answered
const TICK_MS = 4; // MRB_TICK_UNIT of build_config/wasm.rb
let M = null;
let nextId = 1;
let mount = null; // {root, snap: Map rel -> {mtime, size, data}, dirs: Set rel, at}

function log(text, error) { postMessage({ t: "log", text: String(text), error: !!error }); }

function mkdirp(path) {
  const parts = path.split("/").filter(Boolean);
  let p = "";
  for (const part of parts) {
    p += "/" + part;
    try { M.FS.mkdir(p); } catch (e) { /* there already */ }
  }
}

function writeFile(path, data) {
  mkdirp(path.slice(0, path.lastIndexOf("/")));
  M.FS.writeFile(path, data);
}

// A bundle: a 4-byte little-endian length, that many bytes of JSON
// [[path, size]..], then the files' bytes one after another.
function unpack(buf) {
  const u8 = new Uint8Array(buf);
  const n = new DataView(buf).getUint32(0, true);
  const list = JSON.parse(new TextDecoder().decode(u8.subarray(4, 4 + n)));
  let at = 4 + n;
  for (const [path, size] of list) {
    writeFile(path, u8.subarray(at, at + size));
    at += size;
  }
  return list.length;
}

// Run the VM until no task is ready: a task started for a request runs to
// its end (nothing else runs in this VM), ticks given as time passes so a
// sleeping task wakes. A task that sleeps longer than the budget is left.
async function runToIdle(done) {
  let last = performance.now();
  const start = last;
  for (;;) {
    const now = performance.now();
    while (now - last >= TICK_MS) { M._mrb_tick_wasm(); last += TICK_MS; }
    const st = M._mrb_run_step_status();
    if (st === 0) {
      if (done()) return true;
      hostCalls();
      if (performance.now() - start > 600000) return false;
      await new Promise((r) => setTimeout(r, TICK_MS)); // a task asleep
    }
  }
}

// --- the VM's calls to the outside ------------------------------------------

const HOST_OPS = {
  async fetch(a) {
    const r = await fetch(a.url, { cache: "no-store" });
    return { status: r.status, body: await r.text() };
  },
  async helper(a) {
    const r = await fetch(a.url, {
      method: "POST", cache: "no-store",
      headers: { "Content-Type": "application/json", "X-Fmrb-Helper": String(a.token) },
      body: JSON.stringify(a.body || {}),
    });
    const text = await r.text();
    let j = null;
    try { j = JSON.parse(text); } catch (e) { /* not JSON: said as text below */ }
    if (r.ok && j) return { status: r.status, result: j.result === undefined ? null : j.result };
    return { status: r.status, error: (j && j.error) || text.slice(0, 300) || "the helper answered " + r.status };
  },
  channel(a) {
    return new Promise((resolve) => {
      const ch = new BroadcastChannel(String(a.name));
      const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
      const end = (v) => { clearTimeout(timer); ch.close(); resolve(v); };
      const timer = setTimeout(() => end({ timeout: true }), a.timeout_ms || 10000);
      ch.onmessage = (ev) => { if (ev.data && ev.data.re === id) end({ reply: ev.data }); };
      ch.postMessage({ id, cmd: a.msg });
    });
  },
};

function hostCalls() {
  let names;
  try { names = M.FS.readdir(HOST); } catch (e) { return; }
  for (const name of names) {
    if (!name.endsWith(".call")) continue;
    const n = name.slice(0, -5);
    if (hostBusy.has(n)) continue;
    hostBusy.add(n);
    let a;
    try { a = JSON.parse(M.FS.readFile(HOST + "/" + name, { encoding: "utf8" })); } catch (e) { a = {}; }
    const op = HOST_OPS[a.op];
    const p = op ? op(a) : Promise.reject(new Error("no such host op: " + a.op));
    Promise.resolve(p).then((result) => ({ result }), (e) => ({ error: String(e && e.message || e) })).then((r) => {
      try { M.FS.unlink(HOST + "/" + name); } catch (e) { /* gone */ }
      writeFile(HOST + "/" + n + ".ret", new TextEncoder().encode(JSON.stringify(r)));
      hostBusy.delete(n);
    });
  }
}

function startTask(code) {
  if (M.ccall("picorb_create_task", "number", ["string"], [code]) !== 0) throw new Error("the task did not start: " + code);
}

function exists(path) {
  try { M.FS.stat(path); return true; } catch (e) { return false; }
}

async function runRuby(code) {
  const id = nextId++;
  const out = `${IO}/${id}.run.json`;
  startTask(`FmrbWeb.run(${id}) do\n${code}\nend`);
  if (!(await runToIdle(() => exists(out)))) throw new Error("the Ruby did not finish");
  const r = JSON.parse(M.FS.readFile(out, { encoding: "utf8" }));
  M.FS.unlink(out);
  if (r.error) throw new Error(r.error);
}

// Every file and directory under the mount's root, without following links.
function walk(root) {
  const files = new Map();
  const dirs = new Set();
  const go = (rel) => {
    const abs = rel ? root + "/" + rel : root;
    for (const name of M.FS.readdir(abs)) {
      if (name === "." || name === "..") continue;
      const r = rel ? rel + "/" + name : name;
      const st = M.FS.lstat(root + "/" + r);
      if (M.FS.isDir(st.mode)) { dirs.add(r); go(r); }
      else if (M.FS.isFile(st.mode)) files.set(r, { mtime: st.mtime.getTime(), size: st.size });
    }
  };
  go("");
  return { files, dirs };
}

function snapshot(root) {
  const { files, dirs } = walk(root);
  for (const [rel, f] of files) f.data = M.FS.readFile(root + "/" + rel);
  return { root, snap: files, dirs, at: Date.now() };
}

// What a request changed under the mount: files written (compared by bytes
// when the time or size moved, or the time is not before the last look) and
// files and directories gone. Directories gone are listed with a trailing /.
function changes() {
  if (!mount) return [];
  const { files, dirs } = walk(mount.root);
  const out = [];
  for (const [rel, f] of files) {
    const old = mount.snap.get(rel);
    if (old && old.mtime === f.mtime && old.size === f.size && f.mtime < mount.at - 1) { f.data = old.data; continue; }
    const data = M.FS.readFile(mount.root + "/" + rel);
    f.data = data;
    if (old && old.size === data.length && old.data.every((b, i) => b === data[i])) continue;
    out.push([rel, data]);
  }
  const goneDirs = [...mount.dirs].filter((d) => !dirs.has(d));
  const under = (rel) => goneDirs.some((d) => rel.startsWith(d + "/"));
  for (const d of goneDirs) if (!under(d)) out.push([d + "/", null]);
  for (const rel of mount.snap.keys()) if (!files.has(rel) && !under(rel)) out.push([rel, null]);
  mount = { root: mount.root, snap: files, dirs, at: Date.now() };
  return out;
}

async function call(req) {
  const id = nextId++;
  const base = `${IO}/${id}`;
  const t0 = performance.now();
  const raw = req.raw || {};
  writeFile(base + ".req.json", new TextEncoder().encode(JSON.stringify({
    method: req.method, path: req.path, query: req.query || {}, headers: req.headers || {},
    raw_path: raw.path, query_string: raw.query, base: raw.base, scheme: raw.scheme,
  })));
  if (req.body && req.body.length) writeFile(base + ".req.body", req.body);
  startTask(`FmrbWeb.serve(${id})`);
  const ok = await runToIdle(() => exists(base + ".res.json"));
  const ms = performance.now() - t0;
  let res;
  if (!ok || !exists(base + ".res.json")) {
    res = { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8" }, body: new TextEncoder().encode("the VM gave no answer") };
  } else {
    const meta = JSON.parse(M.FS.readFile(base + ".res.json", { encoding: "utf8" }));
    res = { status: meta.status, headers: meta.headers, body: M.FS.readFile(base + ".res.body") };
  }
  for (const s of [".req.json", ".req.body", ".res.json", ".res.body"]) if (exists(base + s)) M.FS.unlink(base + s);
  res.changes = changes();
  res.ms = ms;
  res.heap = M.HEAPU8.length;
  return res;
}

const handlers = {
  async boot(m) {
    const t0 = performance.now();
    M = await createModule({ print: (s) => log(s), printErr: (s) => log(s, true) });
    if (M.ccall("picorb_init", "number", [], []) !== 0) throw new Error("picorb_init failed");
    const tVm = performance.now();
    mkdirp(IO);
    let files = 0;
    const bufs = await Promise.all(m.bundles.map(async (u) => {
      const r = await fetch(u);
      if (!r.ok) throw new Error(u + ": " + r.status);
      return r.arrayBuffer();
    }));
    for (const b of bufs) files += unpack(b);
    const tFiles = performance.now();
    // FmrbWeb itself, then the app's Ruby
    startTask(`require "/fmrb/ruby/fmrb_web"\nFmrbWeb.write_bytes("${IO}/0.boot", "ok")`);
    if (!(await runToIdle(() => exists(`${IO}/0.boot`)))) throw new Error("fmrb_web.rb did not load");
    if (m.run) await runRuby(m.run);
    return { files, ms: { vm: tVm - t0, files: tFiles - tVm, ruby: performance.now() - tFiles } };
  },
  async mount(m) {
    for (const [rel, data] of m.files) writeFile(m.root + "/" + rel, data);
    mkdirp(m.root);
    mount = snapshot(m.root);
    return { files: m.files.length };
  },
  async run(m) { await runRuby(m.code); return {}; },
  async call(m) { return call(m.req); },
};

// One message at a time, in the order they came.
let queue = Promise.resolve();
onmessage = (ev) => {
  const m = ev.data;
  queue = queue.then(async () => {
    try {
      const r = await handlers[m.t](m);
      const transfer = r && r.body ? [r.body.buffer] : [];
      postMessage(Object.assign({ t: "done", seq: m.seq }, r), transfer);
    } catch (e) {
      postMessage({ t: "error", seq: m.seq, error: String(e && e.stack || e) });
    }
  });
};
