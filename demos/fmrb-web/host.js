// The page that holds the VM: it starts the Service Worker (web/sw.js) and
// the VM's Worker (web/vm-worker.js), copies the PC's folder into the VM,
// answers the requests the Service Worker relays, and writes back what the
// VM changed. The app's own page (its JS, unchanged) runs in an iframe
// opened with iframeUrl(), so its fetch and <img src> reach the VM.
//
//   const host = new FmrbWebHost({ prefixes: ["/api/"], bundles: ["app.bundle"],
//                                  boot: "require ...", open: (root) => "App.open(...)" });
//   await host.start();
//   await host.pickFolder();        // on a click: showDirectoryPicker
//   frame.src = host.iframeUrl("app/index.html");
//
// The site may sit under any path (/rpg_editor/, /a/b/rpg_editor/): every
// URL here is taken from the site's top, the directory above this module,
// and the Service Worker's scope is that directory only, so it never
// reaches the other pages of the origin. The app's page may still ask for
// absolute paths ("/api/..."): its fetch and <img> go through the Service
// Worker because the page is in the scope; a window it opens on such a path
// (window.open("/guide")) is moved under the site's top (watchFrame), so the
// Service Worker sees that navigation too.
//
// The folder: its files are read once into the VM's file system under
// /work/<name> (MEMFS); after each request the files the VM wrote there are
// written to the folder and the ones it removed are removed. The handle is
// kept in IndexedDB, so a later visit asks only for the permission (one
// click, reconnect()). mountFiles() takes files from the caller instead of
// a folder (tests, where nothing can press the picker); what would have
// been written is then kept in folderFiles().

const DB = "fmrb-web";
const DB_STORE = "handles";
const SKIP = new Set([".git", ".work", "node_modules"]);
const MAX_FILES = 20000;

function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(DB_STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbDo(mode, fn) {
  const db = await idb();
  try {
    return await new Promise((res, rej) => {
      const tx = db.transaction(DB_STORE, mode);
      const rq = fn(tx.objectStore(DB_STORE));
      tx.oncomplete = () => res(rq && rq.result);
      tx.onerror = () => rej(tx.error);
    });
  } finally { db.close(); }
}

export class FmrbWebHost {
  // opts: base (this directory's URL, default the module's), top (the
  // site's top, default the directory above), sw (the Service Worker's URL
  // from the top; its scope is the top),
  // prefixes, bundles (URLs of Ruby bundles), boot (Ruby run after them),
  // open(root) (Ruby that opens a mounted folder), key (the IndexedDB key of
  // the folder's handle), onLog(text, error), onState(text),
  // onChanges(changes) (after a request changed files of the folder).
  constructor(opts) {
    const top = new URL("..", import.meta.url).href;
    this.o = Object.assign({ base: new URL(".", import.meta.url).href, top, sw: "fmrb-web-sw.js", prefixes: ["/api/"],
                             bundles: [], boot: "", key: "folder", onLog: () => {}, onState: () => {},
                             onChanges: () => {} }, opts);
    this.top = new URL(this.o.top, location.href);
    this.token = Math.random().toString(36).slice(2) + Date.now().toString(36);
    this.seq = 0;
    this.wait = new Map();
    this.dir = null;      // FileSystemDirectoryHandle
    this.virtual = null;  // Map rel -> Uint8Array (mountFiles)
    this.root = null;     // where the folder is in the VM
    this.stats = [];      // {method, path, status, vm, writeback, total, at (performance.now()), heap (the wasm memory's bytes)}
    this.chain = Promise.resolve();
  }

  post(m, transfer) {
    const seq = ++this.seq;
    return new Promise((res, rej) => {
      this.wait.set(seq, { res, rej });
      this.worker.postMessage(Object.assign({ seq }, m), transfer || []);
    });
  }

  // The Service Worker registered and the VM booted. Returns the times (ms).
  async start() {
    const t0 = performance.now();
    if (!("serviceWorker" in navigator)) throw new Error("this browser has no Service Worker");
    navigator.serviceWorker.addEventListener("message", (ev) => this.onRelay(ev));
    navigator.serviceWorker.startMessages();
    const swUrl = new URL(this.o.sw, this.top);
    swUrl.searchParams.set("prefix", this.o.prefixes.join(","));
    await navigator.serviceWorker.register(swUrl.href, { scope: this.top.pathname });
    await navigator.serviceWorker.ready;
    const tSw = performance.now();
    const r = await this.bootWorker(this.o.boot);
    this.times = { sw: tSw - t0, boot: performance.now() - tSw, vm: r.ms, files: r.files };
    return this.times;
  }

  // A new VM in place of the one running: its Worker ended (what it held is
  // gone, the requests it was answering get a 500), a new one booted from
  // the same bundles, with boot (default: the boot given at the start). The
  // token stays, so the frames opened before reach the new VM. The folder is
  // not mounted again (call mountFiles). Returns the boot's times.
  async restart(boot) {
    if (this.worker) this.worker.terminate();
    this.worker = null;
    for (const w of this.wait.values()) w.rej(new Error("the VM was restarted"));
    this.wait.clear();
    this.dir = null;
    this.virtual = null;
    this.root = null;
    const t0 = performance.now();
    const r = await this.bootWorker(boot === undefined ? this.o.boot : boot);
    return { boot: performance.now() - t0, vm: r.ms, files: r.files };
  }

  async bootWorker(run) {
    this.worker = new Worker(new URL("vm-worker.js", this.o.base), { type: "module" });
    this.worker.onmessage = (ev) => {
      const m = ev.data;
      if (m.t === "log") { this.o.onLog(m.text, m.error); return; }
      const w = this.wait.get(m.seq);
      if (!w) return;
      this.wait.delete(m.seq);
      if (m.t === "error") w.rej(new Error(m.error)); else w.res(m);
    };
    const bundles = this.o.bundles.map((u) => new URL(u, this.top).href);
    return this.post({ t: "boot", bundles, run });
  }

  iframeUrl(path) {
    const u = new URL(path, this.top);
    u.searchParams.set("vm", this.token);
    return u.pathname + u.search + u.hash;
  }

  // An absolute path the app's page names ("/guide") as a URL under the
  // site's top, when it is one of the prefixes (others are left alone).
  under(url) {
    if (typeof url !== "string" || !url.startsWith("/") || url.startsWith("//")) return url;
    if (!this.o.prefixes.some((p) => url.startsWith(p))) return url;
    return this.top.pathname + url.slice(1);
  }

  // Call when the app's page in the frame has loaded: its window.open on a
  // prefix goes under the site's top (the Service Worker answers it there).
  watchFrame(frame) {
    const fix = () => {
      const w = frame.contentWindow;
      if (!w || w.__fmrbWebOpen) return;
      const open = w.open.bind(w);
      w.__fmrbWebOpen = true;
      w.open = (url, ...rest) => open(this.under(url), ...rest);
    };
    frame.addEventListener("load", fix);
    fix();
  }

  run(code) { return this.post({ t: "run", code }); }

  // --- the folder -----------------------------------------------------------

  async pickFolder() {
    const h = await window.showDirectoryPicker({ mode: "readwrite" });
    await idbDo("readwrite", (s) => s.put(h, this.o.key));
    return this.adopt(h);
  }

  // The folder of an earlier visit: "granted" (opened), "prompt" (call
  // reconnect(true) on a click), or null (none, or refused).
  async remembered() {
    let h = null;
    try { h = await idbDo("readonly", (s) => s.get(this.o.key)); } catch (e) { return null; }
    if (!h || !h.queryPermission) return null;
    this.pending = h;
    const st = await h.queryPermission({ mode: "readwrite" });
    if (st === "granted") { await this.adopt(h); return "granted"; }
    return st === "prompt" ? "prompt" : null;
  }

  rememberedName() { return this.pending ? this.pending.name : null; }

  async reconnect() {
    const h = this.pending;
    if (!h) return false;
    if (await h.requestPermission({ mode: "readwrite" }) !== "granted") return false;
    await this.adopt(h);
    return true;
  }

  async forget() { await idbDo("readwrite", (s) => s.delete(this.o.key)); }

  async readTree(dir, prefix, out) {
    for await (const [name, h] of dir.entries()) {
      if (SKIP.has(name)) continue;
      const rel = prefix ? prefix + "/" + name : name;
      if (h.kind === "directory") await this.readTree(h, rel, out);
      else {
        if (out.length >= MAX_FILES) throw new Error("more than " + MAX_FILES + " files in the folder");
        out.push([rel, new Uint8Array(await (await h.getFile()).arrayBuffer())]);
      }
    }
    return out;
  }

  async adopt(h) {
    this.o.onState(h.name + ": reading");
    const t0 = performance.now();
    const files = await this.readTree(h, "", []);
    this.dir = h;
    this.virtual = null;
    await this.load(h.name, files);
    this.o.onState(h.name + ": " + files.length + " files (" + Math.round(performance.now() - t0) + " ms)");
    return h.name;
  }

  // Files given here instead of a folder: {rel: Uint8Array}. root: where
  // in the VM (default /work/<name>).
  async mountFiles(name, files, root) {
    this.dir = null;
    this.virtual = new Map(Object.entries(files));
    await this.load(name, [...this.virtual], root);
    return name;
  }

  folderFiles() { return this.virtual; }

  async load(name, files, root) {
    this.root = root || "/work/" + name.replace(/[^\w.-]/g, "_");
    await this.post({ t: "mount", root: this.root, files });
    if (this.o.open) await this.run(this.o.open(this.root));
  }

  async writeBack(changes) {
    for (const [rel, data] of changes) {
      if (this.virtual) {
        if (data) this.virtual.set(rel, data);
        else if (rel.endsWith("/")) for (const k of [...this.virtual.keys()]) { if (k.startsWith(rel)) this.virtual.delete(k); }
        else this.virtual.delete(rel);
        continue;
      }
      if (!this.dir) continue;
      const parts = rel.replace(/\/$/, "").split("/");
      const last = parts.pop();
      let d = this.dir;
      try {
        for (const p of parts) d = await d.getDirectoryHandle(p, { create: !!data });
      } catch (e) { continue; } // removing under a directory already gone
      if (!data) {
        try { await d.removeEntry(last, { recursive: true }); } catch (e) { /* gone already */ }
        continue;
      }
      const fh = await d.getFileHandle(last, { create: true });
      const w = await fh.createWritable();
      await w.write(data);
      await w.close();
    }
    if (changes.length) await this.o.onChanges(changes);
  }

  // A request from this page itself (not relayed by the Service Worker),
  // with its file changes written back like any other: {status, json}.
  async request(method, path, body, extraHeaders = {}) {
    const data = body === undefined ? new Uint8Array(0) : new TextEncoder().encode(JSON.stringify(body));
    const headers = Object.assign({ host: location.host }, extraHeaders);
    if (body !== undefined) headers["content-type"] = "application/json";
    const r = await this.post({ t: "call", req: { method, path, query: {}, headers, body: data } }, [data.buffer]);
    await this.writeBack(r.changes);
    let json = null;
    try { json = JSON.parse(new TextDecoder().decode(r.body)); } catch (e) { /* not JSON */ }
    return { status: r.status, json };
  }

  // --- the Service Worker's requests ------------------------------------------

  onRelay(ev) {
    const m = ev.data;
    if (!m || m.t !== "fmrb-web-fetch") return;
    const port = ev.ports[0];
    if (m.token !== this.token) { port.postMessage({ mine: false }); return; }
    port.postMessage({ ack: true });
    this.chain = this.chain.then(() => this.answer(m.req, port));
  }

  async answer(req, port) {
    const t0 = performance.now();
    let r;
    try {
      r = await this.post({ t: "call", req }, [req.body.buffer]);
    } catch (e) {
      port.postMessage({ mine: true, status: 500, headers: { "Content-Type": "text/plain" }, body: new TextEncoder().encode(String(e)) });
      return;
    }
    const t1 = performance.now();
    let wb = null;
    try { await this.writeBack(r.changes); } catch (e) { wb = e; this.o.onLog("writing back failed: " + e, true); }
    const t2 = performance.now();
    if (wb) {
      r.status = 500;
      r.headers = { "Content-Type": "application/json" };
      r.body = new TextEncoder().encode(JSON.stringify({ error: "written in the VM but not to the folder: " + wb }));
    }
    this.stats.push({ method: req.method, path: req.path, status: r.status, vm: r.ms, writeback: t2 - t1,
                      total: t2 - t0, at: t2, heap: r.heap, changed: r.changes.map((c) => c[0]) });
    port.postMessage({ mine: true, status: r.status, headers: r.headers, body: r.body }, [r.body.buffer]);
  }
}
