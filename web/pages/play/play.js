// The play page: a game of games.json sent to the studio (the browser build
// of Family mruby beside this page, games.json "studio") and started there.
//
// The studio is opened with ?receive=NAME and takes commands on the
// BroadcastChannel of that name (fmruby-core wasm/web/main.js): {id, cmd}
// in, {re: id, result | error} out. The steps are the RPG editor's "try in
// the browser" (tools/rpg_editor/lib/web_try.rb and web/studio_try.rb in
// family-mruby-apps): hello (the studio's OS version and the version of its
// mouth, checked against the game's studio_min), wait until the machine runs,
// stop the game this page started before (by its pid), put the files of the
// game and the apps it requires where the store puts them
// (/flash/app/usr/ID/, files no longer listed removed), launch the game.
//
// Plain fetch and a BroadcastChannel only (no File System Access), so any
// browser with a BroadcastChannel can play. One studio tab is kept: while
// it answers, the next game goes to the same tab.
"use strict";

const HELLO_MS = 60000;   // a tab just opened: loading, and once more on its first visit (coi-serviceworker)
const BOOT_MS = 120000;   // the machine coming up after hello
const PING_MS = 2000;     // how often the open tab is asked whether it is still there

const T = {
  ja: {
    play: (t) => `${t}で遊ぶ`,
    loading: "一覧を読んでいます…",
    no_list: (e) => `ゲームの一覧が読めません: ${e}`,
    no_channel: "このブラウザには BroadcastChannel が無いので遊べません。BroadcastChannel に対応したブラウザで開いてください。",
    opened: "studio を新しいタブで開きました。読み込みを待っています…",
    reuse: "開いている studio のタブに送ります。",
    blocked: "新しいタブが開けませんでした (ポップアップを止める設定かもしれません)。許可してもう一度押してください。",
    no_answer: "studio が答えません。studio が古くてゲームを受け取る機能が無いか、タブが閉じられています。",
    too_old: (os, rv, need) => `studio が古いので遊べません (この studio: Family mruby ${os || "(バージョン不明)"}、受信機能のバージョン ${rv}。必要なバージョン: Family mruby ${need.os} 以上、受信機能 ${need.receive} 以上)。`,
    booting: (os) => `studio (Family mruby ${os}) の起動を待っています…`,
    no_boot: "studio の Family mruby が起動しませんでした。studio のタブを閉じて、もう一度押してください。",
    stopped: (pid) => `前に起動したゲームを止めました (pid ${pid})。`,
    sending: (id, n) => `${id} を送っています (${n} ファイル)…`,
    sent: (n, kb, s) => `${n} ファイル (${kb} KB) を送りました (${s} 秒)。`,
    launched: (t, pid) => `${t}を起動しました (pid ${pid})。studio のタブに切り替えてください。`,
    failed: (e) => `ゲームを起動できませんでした: ${e}`,
  },
  en: {
    play: (t) => `Play ${t}`,
    loading: "Reading the list...",
    no_list: (e) => `The list of games could not be read: ${e}`,
    no_channel: "This browser has no BroadcastChannel, which the page needs. Open it in a browser that has it.",
    opened: "The studio opened in a new tab. Waiting for it to load...",
    reuse: "Sending to the studio tab already open.",
    blocked: "No new tab could be opened (a pop-up blocker?). Allow it and press again.",
    no_answer: "The studio does not answer: it is an older studio that cannot receive games, or its tab was closed.",
    too_old: (os, rv, need) => `The studio is too old for this game (this one: Family mruby ${os || "of an unknown version"}, receiver version ${rv}; needed: Family mruby ${need.os} or later, receiver version ${need.receive} or later).`,
    booting: (os) => `Waiting for the studio (Family mruby ${os}) to start...`,
    no_boot: "Family mruby did not start in the studio. Close the studio's tab and press again.",
    stopped: (pid) => `Stopped the game started before (pid ${pid}).`,
    sending: (id, n) => `Sending ${id} (${n} files)...`,
    sent: (n, kb, s) => `Sent ${n} files (${kb} KB) in ${s} s.`,
    launched: (t, pid) => `Started ${t} (pid ${pid}). Switch to the studio's tab.`,
    failed: (e) => `The game could not be started: ${e}`,
  },
};
const tr = () => T[window.fmrbLang ? window.fmrbLang() : "en"] || T.en;

const logEl = document.getElementById("log");
function say(text) {
  logEl.textContent += (logEl.textContent ? "\n" : "") + text;
}

let list = null;      // games.json
let studio = null;    // {name, ch, seq, waiting: Map, seen (ms), pid}
let busy = false;

function versionCmp(a, b) {
  const x = String(a).split(".").map((n) => parseInt(n, 10) || 0);
  const y = String(b).split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d;
  }
  return 0;
}

function openChannel(name) {
  const s = { name, ch: new BroadcastChannel(name), seq: 0, waiting: new Map(), seen: 0, pid: null };
  s.ch.onmessage = (ev) => {
    const m = ev.data;
    if (!m || m.re === undefined) return;
    s.seen = Date.now();
    const w = s.waiting.get(m.re);
    if (w) { s.waiting.delete(m.re); w(m); }
  };
  return s;
}

// One command and its answer: the result, an Error for the studio's error,
// null for no answer within ms.
function request(s, cmd, ms) {
  return new Promise((resolve, reject) => {
    const id = ++s.seq;
    const timer = setTimeout(() => { s.waiting.delete(id); resolve(null); }, ms);
    s.waiting.set(id, (m) => {
      clearTimeout(timer);
      if (m.error !== undefined) reject(new Error(m.error)); else resolve(m.result || {});
    });
    s.ch.postMessage({ id, cmd });
  });
}

async function must(s, cmd, ms) {
  const r = await request(s, cmd, ms);
  if (r === null) throw new Error(`${cmd.op}: ${tr().no_answer}`);
  return r;
}

const alive = () => studio && Date.now() - studio.seen < PING_MS * 2 + 500;

// The open tab is asked now and then, so a press knows at once (inside the
// click, where a new tab may still be opened) whether to open one.
setInterval(() => {
  if (studio && !busy) request(studio, { op: "hello" }, 1000).catch(() => {});
}, PING_MS);

function base64(buf) {
  const b = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}

// The files under dir in the studio, relative to it, with their sizes.
async function tree(s, dir, rel = "", out = {}) {
  let r;
  try { r = await must(s, { op: "fs", action: "ls", path: dir }, 10000); } catch (e) { return out; }
  for (const e of r.entries || []) {
    if (e.dir) await tree(s, `${dir}/${e.name}`, `${rel}${e.name}/`, out);
    else out[rel + e.name] = e.size;
  }
  return out;
}

async function run(game, s, title) {
  const t = tr();
  // hello until it answers, then the versions
  let h = null;
  const until = Date.now() + HELLO_MS;
  while (!h && Date.now() < until) {
    h = await request(s, { op: "hello" }, 1000).catch(() => null);
  }
  if (!h) throw new Error(t.no_answer);
  const need = game.studio_min;
  if (!h.os_version || versionCmp(h.os_version, need.os) < 0 || (h.receive | 0) < need.receive) {
    throw new Error(t.too_old(h.os_version, h.receive | 0, need));
  }
  // the machine running and drawing
  const boot = Date.now() + BOOT_MS;
  let shown = false;
  for (;;) {
    const st = await request(s, { op: "status" }, 3000).catch(() => null);
    if (st && st.running && st.frame > 0) break;
    if (Date.now() > boot) throw new Error(t.no_boot);
    if (!shown) { say(t.booting(h.os_version)); shown = true; }
    await new Promise((r) => setTimeout(r, 300));
  }
  if (s.pid) {
    const pid = s.pid;
    s.pid = null;
    try {
      await must(s, { op: "kill", pid }, 30000);
      say(t.stopped(pid));
    } catch (e) {
      if (!/no such app/.test(e.message)) throw e;
    }
  }
  const t0 = Date.now();
  let n = 0;
  let bytes = 0;
  for (const app of game.apps) {
    say(t.sending(`${app.id} ${app.version}`, app.files.length));
    const base = `/flash/app/usr/${app.id}`;
    const there = await tree(s, base);
    for (const name of Object.keys(there)) {
      if (!app.files.includes(name)) await must(s, { op: "fs", action: "rm", path: `${base}/${name}` }, 10000);
    }
    for (const name of app.files) {
      const url = `games/${app.id}/${name.split("/").map(encodeURIComponent).join("/")}`;
      const res = await fetch(url, { cache: "no-cache" });
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      const data = await res.arrayBuffer();
      await must(s, { op: "fs", action: "put", path: `${base}/${name}`, base64: base64(data) }, 20000);
      n += 1;
      bytes += data.byteLength;
    }
  }
  say(t.sent(n, Math.round(bytes / 1024), ((Date.now() - t0) / 1000).toFixed(1)));
  const r = await must(s, { op: "launch", path: `/app/usr/${game.id}/${game.id}.app.rb` }, 60000);
  s.pid = r.pid;
  say(t.launched(title, r.pid));
}

function press(game) {
  if (busy) return;
  const t = tr();
  const title = game.title[window.fmrbLang()] || game.title.en;
  logEl.textContent = "";
  if (typeof BroadcastChannel === "undefined") { say(t.no_channel); return; }
  if (alive()) {
    say(t.reuse);
  } else {
    // a new tab, opened inside the click (a pop-up blocker lets that through)
    if (studio) studio.ch.close();
    const name = "fmrb-play-" + Math.random().toString(16).slice(2, 10) + Date.now().toString(16);
    const sep = list.studio.includes("?") ? "&" : "?";
    const w = window.open(`${list.studio}${sep}receive=${encodeURIComponent(name)}&autostart=1`, "_blank");
    if (!w) { say(t.blocked); return; }
    studio = openChannel(name);
    say(t.opened);
  }
  busy = true;
  document.querySelectorAll("button.play").forEach((b) => { b.disabled = true; });
  window.fmrbPlay = { state: "running", game: game.id };
  run(game, studio, title)
    .then(() => { window.fmrbPlay = { state: "done", game: game.id, pid: studio.pid }; })
    .catch((e) => { say(t.failed(e.message || e)); window.fmrbPlay = { state: "failed", game: game.id, error: String(e.message || e) }; })
    .finally(() => {
      busy = false;
      document.querySelectorAll("button.play").forEach((b) => { b.disabled = false; });
    });
}

function render() {
  const el = document.getElementById("games");
  el.textContent = "";
  const lang = window.fmrbLang();
  for (const g of list.games) {
    const card = document.createElement("div");
    card.className = "card";
    const b = document.createElement("button");
    b.className = "play";
    b.id = "play-" + g.id;
    b.textContent = tr().play(g.title[lang] || g.title.en);
    b.disabled = busy;
    b.addEventListener("click", () => press(g));
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = (g.description[lang] || g.description.en || "") +
      " (" + g.apps.map((a) => `${a.id} ${a.version}`).join(", ") + ")";
    card.append(b, p);
    el.append(card);
  }
}

window.fmrbOnLang = () => { if (list) render(); };

say(tr().loading);
fetch("games.json", { cache: "no-cache" })
  .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then((j) => { list = j; logEl.textContent = ""; render(); })
  .catch((e) => say(tr().no_list(e.message || e)));
