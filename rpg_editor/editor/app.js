// RPG Editor, the map screen (and the tabs; the database is db.js). Plain JS, no libraries. The server
// (tools/rpg_editor/server.rb) reads and writes the game's own files; this
// page keeps the map being edited and asks the server how it looks.
"use strict";

const $ = (id) => document.getElementById(id);
const T = 16;

const S = {
  project: null,
  sets: {},          // name -> {arts: [{img, pitch}], palette: [...], byChar: {}}
  map: null,         // {name, tiles, border, rows, exits, edge, objects, version}
  cells: null,       // [[ [g spots], [o spots], flags ], ...] by row
  wrong: [],
  moves: {},         // events line -> {line, x, y, to_x, to_y}
  tool: "pen",
  char: null,
  zoom: 2,
  cursor: null,      // {x, y} the square last clicked
  hover: null,
  drag: null,
  undo: [],
  redo: [],
  dirty: false,
  selExit: null,     // index into map.exits
  selWay: null,      // another way selected (edge, warp, outside): see places.js
  enc: null,         // the map's encounters: {version, list: [{index, model, orig}]}
  selEnc: null,      // index into enc.list
  evNames: null,     // the names the events offer (items, looks, ..)
};

// ---- server --------------------------------------------------------------

async function api(method, path, body) {
  const opt = { method, headers: {} };
  if (method !== "GET") opt.headers["X-Rpg-Editor"] = "1";
  if (body !== undefined) {
    opt.headers["Content-Type"] = "application/json";
    opt.body = JSON.stringify(body);
  }
  const r = await fetch(path, opt);
  const t = await r.text();
  let d;
  try { d = JSON.parse(t); } catch (e) { d = { error: t }; }
  if (!r.ok) throw new Error(d.error || r.status + " " + r.statusText);
  return d;
}

function log(text, error) {
  const el = $("log");
  const line = document.createElement("div");
  line.textContent = "[" + new Date().toLocaleTimeString() + "] " + text;
  if (error) line.className = "error";
  el.appendChild(line);
  el.scrollTop = el.scrollHeight;
}
function status(text, error) {
  $("status").textContent = text;
  $("status").className = error ? "error" : "";
}

// ---- loading -------------------------------------------------------------

function loadImage(url) {
  return new Promise((ok, ng) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => ng(new Error("cannot load " + url));
    img.src = url;
  });
}

async function tileset(name) {
  if (S.sets[name]) return S.sets[name];
  const d = await api("GET", "/api/tilesets/" + name);
  const arts = await Promise.all(d.arts.map(async (a) => ({ img: await loadImage(a.url), pitch: a.pitch })));
  const byChar = {};
  d.palette.forEach((p) => { byChar[p.char] = p; });
  S.sets[name] = { arts, palette: d.palette, byChar };
  return S.sets[name];
}

async function start() {
  S.project = await api("GET", "/api/project");
  $("game-title").textContent = S.project.title + " (" + S.project.app + ")";
  const sel = $("map-select");
  S.project.maps.forEach((m) => {
    const o = document.createElement("option");
    o.value = m.name;
    o.textContent = m.name + " (" + m.width + "x" + m.height + ", " + m.tiles + ")";
    sel.appendChild(o);
  });
  const want = location.hash.slice(1);
  const first = S.project.maps.find((m) => m.name === want) ? want : S.project.maps[0].name;
  sel.value = first;
  // What a change that reloads the page left to say (mapAfter).
  const said = sessionStorage.getItem("rpg_editor_log");
  if (said) { sessionStorage.removeItem("rpg_editor_log"); const [e, t] = JSON.parse(said); log(t, e); }
  await openMap(first);
}

async function openMap(name) {
  const m = await api("GET", "/api/maps/" + name);
  const set = await tileset(m.tiles);
  S.map = m;
  S.moves = {};
  S.undo = [];
  S.redo = [];
  S.selExit = null;
  S.selWay = null;
  S.selEnc = null;
  S.cursor = null;
  m.places = m.places || [];
  setDirty(false);
  location.hash = name;
  $("map-title").textContent = "地図 " + name + " (" + m.width + "x" + m.height + ", 外は " + m.border + ")";
  $("tileset-name").textContent = m.tiles;
  buildPalette(set);
  if (!S.char || !set.byChar[S.char]) selectChar(set.palette[0].char);
  await rerender();
  await Promise.all([plLoad(true), encLoad()]).catch((e) => log(e.message, true));
  sideInfo();
  exitPanel();
  edgePanel();
  // The event tab shows the open map's events: another map opened while it
  // is up (from the list of ways, a picker) opens that map's there too.
  if (typeof activeTab !== "undefined" && activeTab === "events" && !EV.common && EV.map !== name) await evOpen(false);
  status(name + " を開きました");
}

// ---- palette -------------------------------------------------------------

function drawSpots(ctx, set, spots, dx, dy, size) {
  spots.forEach(([a, x, y]) => {
    const art = set.arts[a];
    ctx.drawImage(art.img, x * art.pitch, y * art.pitch, T, T, dx, dy, size, size);
  });
}

function buildPalette(set) {
  const pal = $("palette");
  pal.innerHTML = "";
  set.palette.forEach((p) => {
    const d = document.createElement("div");
    d.className = "pal";
    d.dataset.char = p.char;
    d.title = p.char + "  " + (p.layer === "g" ? "地面" : "上") + " / " + p.how + " / " + p.walk;
    const c = document.createElement("canvas");
    c.width = T; c.height = T;
    const ctx = c.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    drawSpots(ctx, set, p.spots, 0, 0, T);
    const s = document.createElement("span");
    s.textContent = p.char;
    d.appendChild(c);
    d.appendChild(s);
    d.onclick = () => selectChar(p.char);
    pal.appendChild(d);
  });
}

function selectChar(ch) {
  S.char = ch;
  document.querySelectorAll(".pal").forEach((d) => d.classList.toggle("sel", d.dataset.char === ch));
  const p = curSet() && curSet().byChar[ch];
  $("char-info").textContent = p
    ? "文字 " + p.char + "  " + (p.layer === "g" ? "地面" : "上 (下は " + p.on + ")") + "\n" +
      "形 " + p.how + (p.how === "stamp" ? " " + p.w + "x" + p.h : "") + "  " + walkName(p.walk)
    : "";
}

function walkName(w) {
  return { walk: "通れる", block: "通れない", counter: "カウンタ", door: "扉", lock: "鍵の扉", chest: "宝箱" }[w] || w;
}

const curSet = () => S.map && S.sets[S.map.tiles];

// ---- drawing -------------------------------------------------------------

function draw() {
  const m = S.map;
  if (!m || !S.cells) return;
  const z = S.zoom, sz = T * z;
  const cv = $("map");
  cv.width = m.width * sz;
  cv.height = m.height * sz;
  const ctx = cv.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, cv.width, cv.height);
  const set = curSet();
  for (let y = 0; y < m.height; y++) {
    for (let x = 0; x < m.width; x++) {
      const c = S.cells[y][x];
      drawSpots(ctx, set, c[0], x * sz, y * sz, sz);
      drawSpots(ctx, set, c[1], x * sz, y * sz, sz);
      if ($("show-block").checked && (c[2] & 1)) {
        ctx.fillStyle = "rgba(255,0,0,0.8)";
        ctx.fillRect(x * sz + sz / 2 - z, y * sz + sz / 2 - z, 2 * z, 2 * z);
      }
    }
  }
  if ($("show-grid").checked) {
    ctx.strokeStyle = "rgba(255,255,255,0.15)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= m.width; x++) { ctx.beginPath(); ctx.moveTo(x * sz + 0.5, 0); ctx.lineTo(x * sz + 0.5, cv.height); ctx.stroke(); }
    for (let y = 0; y <= m.height; y++) { ctx.beginPath(); ctx.moveTo(0, y * sz + 0.5); ctx.lineTo(cv.width, y * sz + 0.5); ctx.stroke(); }
  }
  // exits: a yellow frame and where it leads
  ctx.font = Math.max(9, 5 * z) + "px monospace";
  m.exits.forEach((e, i) => {
    ctx.strokeStyle = i === S.selExit ? "#ff6daa" : "#ffff00";
    ctx.lineWidth = Math.max(2, z);
    ctx.strokeRect(e.x * sz + 1, e.y * sz + 1, sz - 2, sz - 2);
    ctx.fillStyle = "#ffff00";
    ctx.fillText(">" + e.map, e.x * sz + 2, e.y * sz + sz - 3);
  });
  if ($("show-regions").checked && m.regions) drawRegions(ctx, sz, z);
  plDrawOver(ctx, sz, z);
  if ($("show-objects").checked) {
    const marks = { person: ["#00b6ff", "P"], chest: ["#ffb600", "$"], search: ["#24ff24", "?"], step: ["#ff4900", "!"] };
    objPositions().forEach((o) => {
      const [col, ch] = marks[o.kind] || ["#fff", "*"];
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.75;
      ctx.fillRect(o.x * sz + sz / 4, o.y * sz + sz / 4, sz / 2, sz / 2);
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#000";
      ctx.fillText(ch, o.x * sz + sz / 4 + 1, o.y * sz + sz * 3 / 4 - 2);
    });
  }
  if (S.drag && S.drag.kind === "area" && S.selEnc === null) S.drag = null;
  if (S.drag && (S.drag.kind === "rect" || S.drag.kind === "rrect") && S.hover) {
    const r = rectOf(S.drag.from, S.hover);
    ctx.strokeStyle = "#ff6daa";
    ctx.lineWidth = 2;
    ctx.strokeRect(r.x0 * sz, r.y0 * sz, (r.x1 - r.x0 + 1) * sz, (r.y1 - r.y0 + 1) * sz);
  }
  if (S.cursor) {
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.strokeRect(S.cursor.x * sz + 1, S.cursor.y * sz + 1, sz - 2, sz - 2);
  }
}

// The regions painted (map.regions: a String a row, "." none, "1".."9"):
// each number its own see-through colour, and the number written.
const REGION_COLORS = ["", "255,80,80", "80,160,255", "80,220,80", "255,200,40", "200,90,255", "40,220,220", "255,130,40", "255,110,200", "220,220,220"];
function drawRegions(ctx, sz, z) {
  ctx.font = "bold " + Math.max(9, 6 * z) + "px monospace";
  S.map.regions.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const c = row[x];
      if (c === ".") continue;
      ctx.fillStyle = "rgba(" + REGION_COLORS[+c] + ",0.42)";
      ctx.fillRect(x * sz, y * sz, sz, sz);
      ctx.fillStyle = "#fff";
      ctx.fillText(c, x * sz + sz / 2 - 3 * z / 2, y * sz + sz / 2 + 3 * z / 2);
    }
  });
}

function regionAt(x, y) {
  const r = S.map.regions;
  return r && r[y][x] !== "." ? +r[y][x] : 0;
}

// Paint square (x, y) with region n (0: clear). The layer is made when
// the first square is painted, and goes when the last is cleared.
function setRegion(x, y, n) {
  if (x < 0 || y < 0 || x >= S.map.width || y >= S.map.height) return false;
  const ch = n ? String(n) : ".";
  if (!S.map.regions) {
    if (!n) return false;
    S.map.regions = S.map.rows.map((r) => ".".repeat(r.length));
  }
  const r = S.map.regions[y];
  if (r[x] === ch) return false;
  S.map.regions[y] = r.slice(0, x) + ch + r.slice(x + 1);
  if (S.map.regions.every((row) => /^\.*$/.test(row))) S.map.regions = null;
  return true;
}

const regionNum = () => parseInt($("region-num").value, 10);

// Flood: the squares joined to (x, y) with its tile and its region.
function regionFill(x, y, n) {
  const ch = charAt(x, y), from = regionAt(x, y);
  if (from === n) return false;
  const todo = [[x, y]], seen = {};
  let any = false;
  while (todo.length) {
    const [cx, cy] = todo.pop();
    const k = cx + "," + cy;
    if (seen[k] || cx < 0 || cy < 0 || cx >= S.map.width || cy >= S.map.height) continue;
    seen[k] = true;
    if (charAt(cx, cy) !== ch || regionAt(cx, cy) !== from) continue;
    any = setRegion(cx, cy, n) || any;
    todo.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
  }
  return any;
}

// The things of the events file, where they stand now (moved or not).
function objPositions() {
  return S.map.objects.map((o) => {
    const mv = S.moves[o.line];
    return mv ? Object.assign({}, o, { x: mv.to_x, y: mv.to_y }) : o;
  });
}

let renderTimer = null;
let renderSeq = 0;
function scheduleRender() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(rerender, 120);
}

async function rerender() {
  const seq = ++renderSeq;
  try {
    const r = await api("POST", "/api/maps/" + S.map.name + "/render", { rows: S.map.rows });
    if (seq !== renderSeq) return;
    S.cells = r.cells;
    S.wrong = r.wrong;
    if (r.wrong.length) status("この形は焼けません: " + r.wrong[0] + (r.wrong.length > 1 ? " ほか " + (r.wrong.length - 1) : ""), true);
  } catch (e) {
    status(e.message, true);
  }
  draw();
}

// Paint at once with the palette's picture; the real shape comes from the
// server a moment later.
function paintQuick(x, y, ch) {
  const p = curSet().byChar[ch];
  if (!p || !S.cells) return;
  S.cells[y][x] = [p.spots, [], S.cells[y][x][2]];
}

// ---- editing -------------------------------------------------------------

function snapshot() {
  return JSON.stringify({ rows: S.map.rows, regions: S.map.regions || null, exits: S.map.exits, edge: S.map.edge, places: S.map.places, moves: S.moves });
}
function pushUndo() {
  S.undo.push(snapshot());
  if (S.undo.length > 200) S.undo.shift();
  S.redo = [];
}
function restore(snap) {
  const d = JSON.parse(snap);
  S.map.rows = d.rows;
  S.map.regions = d.regions || null;
  S.map.exits = d.exits;
  S.map.edge = d.edge;
  S.map.places = d.places || [];
  S.moves = d.moves;
  S.selExit = null;
  S.selWay = null;
  setDirty(true);
  exitPanel();
  edgePanel();
  sideInfo();
  scheduleRender();
  draw();
}
// The state before a change, kept once the change is made.
function keepUndo(snap) {
  S.undo.push(snap);
  if (S.undo.length > 200) S.undo.shift();
  S.redo = [];
}
function penAt(q) {
  if (!(S.drag.region !== undefined ? setRegion(q.x, q.y, S.drag.region) : paintAt(q.x, q.y))) return;
  if (!S.drag.pushed) { keepUndo(S.drag.snap); S.drag.pushed = true; }
  changed();
}
function undo() { if (S.undo.length) { S.redo.push(snapshot()); restore(S.undo.pop()); } }
function redo() { if (S.redo.length) { S.undo.push(snapshot()); restore(S.redo.pop()); } }

function setDirty(on) {
  S.dirty = on;
  $("dirty").textContent = on ? "* 保存していない変更があります" : "";
}

function charAt(x, y) { return S.map.rows[y][x]; }
function setChar(x, y, ch) {
  if (x < 0 || y < 0 || x >= S.map.width || y >= S.map.height) return false;
  const r = S.map.rows[y];
  if (r[x] === ch) return false;
  S.map.rows[y] = r.slice(0, x) + ch + r.slice(x + 1);
  paintQuick(x, y, ch);
  return true;
}

// A stamp (a WxH picture) is painted as a whole block from the square.
function paintAt(x, y) {
  const p = curSet().byChar[S.char];
  let changed = false;
  const w = p && p.how === "stamp" ? p.w : 1, h = p && p.how === "stamp" ? p.h : 1;
  for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) changed = setChar(x + dx, y + dy, S.char) || changed;
  return changed;
}

function rectOf(a, b) {
  return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
}

function fillAt(x, y) {
  const from = charAt(x, y);
  if (from === S.char) return false;
  const todo = [[x, y]];
  let n = 0;
  while (todo.length) {
    const [cx, cy] = todo.pop();
    if (cx < 0 || cy < 0 || cx >= S.map.width || cy >= S.map.height || charAt(cx, cy) !== from) continue;
    setChar(cx, cy, S.char);
    n++;
    todo.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
  }
  return n > 0;
}

function changed() {
  setDirty(true);
  draw();
  scheduleRender();
}

function squareOf(ev) {
  const r = $("map").getBoundingClientRect();
  const sz = T * S.zoom;
  const x = Math.floor((ev.clientX - r.left) / sz), y = Math.floor((ev.clientY - r.top) / sz);
  if (x < 0 || y < 0 || x >= S.map.width || y >= S.map.height) return null;
  return { x, y };
}

function onDown(ev) {
  if (!S.map || ev.button !== 0) return;
  const q = squareOf(ev);
  if (!q) return;
  S.cursor = q;
  if (!["pen", "rect", "fill", "rpen", "rrect", "rfill", "rerase"].includes(S.tool)) {
    // a square with a warp on it shows where it leads
    const w = PL.data && PL.data.links.find((l) => l.from === S.map.name && l.kind === "warp" && l.x === q.x && l.y === q.y);
    S.selWay = w ? { key: w.kind + w.line + w.label, kind: "warp", label: "warp (" + w.x + ", " + w.y + ")", src: { x: w.x, y: w.y },
      dest: { map: w.map, place: w.place, x: w.tx, y: w.ty, dir: w.dir } } : null;
    if (w) S.selExit = null;
  }
  switch (S.tool) {
    case "pen":
      S.drag = { kind: "pen", snap: snapshot(), pushed: false };
      penAt(q);
      break;
    case "rect":
      S.drag = { kind: "rect", from: q };
      S.hover = q;
      break;
    case "fill": {
      const snap = snapshot();
      if (fillAt(q.x, q.y)) { keepUndo(snap); changed(); }
      break;
    }
    case "pick":
      selectChar(charAt(q.x, q.y));
      break;
    case "rpen":
    case "rerase":
      S.drag = { kind: "pen", snap: snapshot(), pushed: false, region: S.tool === "rpen" ? regionNum() : 0 };
      penAt(q);
      break;
    case "rrect":
      S.drag = { kind: "rrect", from: q };
      S.hover = q;
      break;
    case "rfill": {
      const snap = snapshot();
      if (regionFill(q.x, q.y, regionNum())) { keepUndo(snap); changed(); }
      break;
    }
    case "area":
      if (S.selEnc === null) { status("右の「敵が出る」で範囲を決めるものを選んでください", true); break; }
      S.drag = { kind: "area", from: q };
      areaDrag(q, q);
      break;
    case "exit": {
      const i = S.map.exits.findIndex((e) => e.x === q.x && e.y === q.y);
      S.selExit = i >= 0 ? i : null;
      exitPanel();
      break;
    }
    case "move": {
      const ei = S.map.exits.findIndex((e) => e.x === q.x && e.y === q.y);
      const ob = objPositions().find((o) => o.x === q.x && o.y === q.y);
      if (ob) S.drag = { kind: "obj", obj: ob, snap: snapshot() };
      else if (ei >= 0) S.drag = { kind: "exit", index: ei, snap: snapshot() };
      break;
    }
  }
  sideInfo();
  if (S.tool !== "pen") exitPanel();
  draw();
}

function onMove(ev) {
  if (!S.map) return;
  const q = squareOf(ev);
  S.hover = q;
  $("pos").textContent = q ? "(" + q.x + ", " + q.y + ") " + charAt(q.x, q.y) + (regionAt(q.x, q.y) ? " R" + regionAt(q.x, q.y) : "") : "";
  if (!S.drag || !q) return;
  if (S.drag.kind === "pen") {
    penAt(q);
  } else if (S.drag.kind === "rect" || S.drag.kind === "rrect") {
    draw();
  } else if (S.drag.kind === "area") {
    areaDrag(q, S.drag.from);
    draw();
  } else if (S.drag.kind === "obj" || S.drag.kind === "exit") {
    S.cursor = q;
    draw();
    const sz = T * S.zoom, ctx = $("map").getContext("2d");
    ctx.strokeStyle = "#ff6daa";
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(q.x * sz + 2, q.y * sz + 2, sz - 4, sz - 4);
    ctx.setLineDash([]);
  }
}

function onUp() {
  const d = S.drag;
  S.drag = null;
  if (!d || !S.hover) { draw(); return; }
  const q = S.hover;
  if (d.kind === "area") {
    encPanel();
  } else if (d.kind === "rect") {
    const snap = snapshot();
    const r = rectOf(d.from, q);
    let any = false;
    for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) any = setChar(x, y, S.char) || any;
    if (any) { keepUndo(snap); changed(); }
  } else if (d.kind === "rrect") {
    const snap = snapshot();
    const r = rectOf(d.from, q), n = regionNum();
    let any = false;
    for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) any = setRegion(x, y, n) || any;
    if (any) { keepUndo(snap); changed(); }
  } else if (d.kind === "obj" && (q.x !== d.obj.x || q.y !== d.obj.y)) {
    keepUndo(d.snap);
    const orig = S.map.objects.find((o) => o.line === d.obj.line);
    if (orig.x === q.x && orig.y === q.y) delete S.moves[orig.line];
    else S.moves[orig.line] = { line: orig.line, x: orig.x, y: orig.y, to_x: q.x, to_y: q.y };
    setDirty(true);
    status(d.obj.kind + " " + d.obj.label + " を (" + q.x + ", " + q.y + ") へ");
  } else if (d.kind === "exit") {
    const e = S.map.exits[d.index];
    if (e.x !== q.x || e.y !== q.y) {
      keepUndo(d.snap);
      e.x = q.x; e.y = q.y;
      S.selExit = d.index;
      setDirty(true);
      exitPanel();
    }
  }
  S.cursor = q;
  sideInfo();
  draw();
}

// ---- side panels ---------------------------------------------------------

function sideInfo() {
  const el = $("cell-info");
  const q = S.cursor;
  if (!q || !S.map) { el.textContent = "マスを選んでください"; if (S.map) { wayPanel(); placesPanel(); } return; }
  const ch = charAt(q.x, q.y);
  const p = curSet().byChar[ch];
  const lines = ["(" + q.x + ", " + q.y + ")  文字 " + ch + (p ? "  " + p.how + " / " + walkName(p.walk) : "") +
    (regionAt(q.x, q.y) ? "  リージョン " + regionAt(q.x, q.y) : "")];
  S.map.exits.filter((e) => e.x === q.x && e.y === q.y).forEach((e) => lines.push("出口 → " + plDestText(e)));
  (S.map.places || []).filter((p) => p.x === q.x && p.y === q.y).forEach((p) => lines.push("名前の場所 ◆ " + p.name));
  el.textContent = lines.join("\n");
  wayPanel();
  placesPanel();
  el.style.whiteSpace = "pre-wrap";
  objPositions().filter((o) => o.x === q.x && o.y === q.y).forEach((o) => {
    const b = document.createElement("button");
    b.textContent = o.kind + " " + o.label + " の中身 →";
    b.title = "イベントのタブで開く (地図で物をダブルクリックしても)";
    b.style.display = "block";
    b.onclick = () => openEvent(o).catch((e) => log(e.message, true));
    el.appendChild(b);
  });
}

function exitPanel() {
  const el = $("exit-panel");
  if (!S.map) return;
  el.innerHTML = "";
  S.map.exits.forEach((e, i) => {
    const row = document.createElement("div");
    row.className = "exit-row" + (i === S.selExit ? " sel" : "");
    row.innerHTML =
      "(<input type=number data-k=x value=" + e.x + ">,<input type=number data-k=y value=" + e.y + ">) → " +
      "<button data-pick class=mini title='地図で選ぶ'></button> <button data-del class=mini>消す</button>";
    row.querySelector("[data-pick]").textContent = plDestText(e);
    row.querySelector("[data-pick]").onclick = () => pickExitDest(e, i);
    row.querySelectorAll("[data-k]").forEach((inp) => {
      inp.onchange = () => {
        pushUndo();
        const k = inp.dataset.k;
        e[k] = inp.type === "number" ? parseInt(inp.value, 10) : (inp.value || null);
        S.selExit = i;
        setDirty(true);
        draw();
      };
    });
    row.querySelector("[data-del]").onclick = () => {
      pushUndo();
      S.map.exits.splice(i, 1);
      S.selExit = null;
      setDirty(true);
      exitPanel();
      draw();
    };
    row.onclick = (ev) => { if (ev.target === row) { S.selExit = i; S.selWay = null; S.cursor = { x: e.x, y: e.y }; exitPanel(); sideInfo(); draw(); } };
    el.appendChild(row);
  });
  const add = document.createElement("button");
  add.textContent = S.cursor ? "選んだマス (" + S.cursor.x + ", " + S.cursor.y + ") に出口を置く" : "マスを選ぶと出口を置けます";
  add.disabled = !S.cursor;
  add.onclick = () => {
    pushUndo();
    const other = S.project.maps.find((m) => m.name !== S.map.name) || S.project.maps[0];
    S.map.exits.push({ x: S.cursor.x, y: S.cursor.y, map: other.name, place: null, tx: 0, ty: 0, dir: null });
    S.selExit = S.map.exits.length - 1;
    setDirty(true);
    exitPanel();
    draw();
    pickExitDest(S.map.exits[S.selExit], S.selExit);
  };
  el.appendChild(add);
}

// The small window for where an exit (or the edge) leads.
async function pickExitDest(e, i) {
  const r = await plPick({ map: e.map, place: e.place, x: e.tx, y: e.ty, dir: e.dir },
    { title: i === null ? "地図の端から出る先" : "出口 (" + e.x + ", " + e.y + ") の行き先", dirBlank: "(書かない)" });
  if (!r) return;
  pushUndo();
  e.map = r.map;
  e.place = r.place || null;
  e.tx = r.place ? null : r.x;
  e.ty = r.place ? null : r.y;
  e.dir = r.dir || null;
  if (i !== null) { S.selExit = i; S.selWay = null; }
  setDirty(true);
  exitPanel(); edgePanel(); wayPanel(); draw();
}

function edgePanel() {
  const el = $("edge-panel");
  if (!S.map) return;
  const e = S.map.edge;
  el.innerHTML = "";
  if (!e) {
    const b = document.createElement("button");
    b.textContent = "端から出る先を決める";
    b.onclick = () => {
      pushUndo();
      S.map.edge = { map: S.project.maps[0].name, place: null, tx: 0, ty: 0, dir: null };
      setDirty(true);
      edgePanel();
      pickExitDest(S.map.edge, null);
    };
    el.appendChild(b);
    return;
  }
  const row = document.createElement("div");
  row.className = "exit-row" + (S.selWay && S.selWay.kind === "edge" ? " sel" : "");
  row.innerHTML = "→ <button data-pick class=mini title='地図で選ぶ'></button> <button data-del class=mini>消す</button>";
  row.querySelector("[data-pick]").textContent = plDestText(e);
  row.querySelector("[data-pick]").onclick = () => pickExitDest(e, null);
  row.onclick = (ev) => {
    if (ev.target !== row) return;
    S.selExit = null;
    S.selWay = { kind: "edge", label: "地図の端", src: null, dest: e };
    exitPanel(); edgePanel(); wayPanel(); draw();
  };
  row.querySelector("[data-del]").onclick = () => { pushUndo(); S.map.edge = null; setDirty(true); edgePanel(); };
  el.appendChild(row);
}

// ---- save, bake, try -----------------------------------------------------

async function save() {
  if (!S.map) return false;
  status("保存の前に make_maps.rb で確かめています...");
  try {
    const r = await api("PUT", "/api/maps/" + S.map.name, {
      rows: S.map.rows, regions: S.map.regions || null, exits: S.map.exits, edge: S.map.edge, places: S.map.places,
      moves: Object.values(S.moves), version: S.map.version,
    });
    const name = S.map.name, cur = S.cursor;
    log(r.written.length ? "保存: " + r.written.join(", ") + (r.backup ? " (前の版は " + r.backup + ")" : "") : "保存: 変更なし");
    if (r.warnings && r.warnings.length) log("確かめ (書きました、知らせるだけ):\n" + r.warnings.join("\n"));
    plForget(name);
    await openMap(name);
    S.cursor = cur;
    sideInfo();
    exitPanel();
    draw();
    status("保存しました");
    return true;
  } catch (e) {
    log("保存できませんでした: " + e.message, true);
    status("保存できませんでした (結果を見てください)", true);
    return false;
  }
}

async function bake() {
  status("焼いています...");
  const r = await api("POST", "/api/bake");
  log("焼く: " + (r.ok ? "できました" : "失敗") + "\n" + r.output, !r.ok);
  status(r.ok ? "焼きました" : "焼けませんでした", !r.ok);
  if (r.ok) {
    // The tile sets may have changed (the tiles tab): draw the map again with them.
    S.sets = {};
    if (S.map && !S.dirty) { const cur = S.cursor; await openMap(S.map.name); S.cursor = cur; sideInfo(); draw(); }
    if (typeof TL !== "undefined" && TL.part === "looks" && TL.gfx) document.querySelectorAll(".tl-look-img").forEach((i) => { i.src = i.src.split("?")[0] + "?" + Date.now(); });
  }
  return r.ok;
}

async function tryRun() {
  if (!S.cursor) { status("始める場所のマスを選んでください", true); return; }
  if (S.dirty && !(await save())) return;
  try {
    if (!(await bake())) return;
    status("ランタイムで起動しています...");
    const r = await api("POST", "/api/try", {
      map: S.map.name, x: S.cursor.x, y: S.cursor.y, dir: $("try-dir").value,
      level: parseInt($("try-level").value, 10) || 1, flags: $("try-flags").value, items: $("try-items").value,
    });
    log("試す: " + S.map.name + " (" + S.cursor.x + ", " + S.cursor.y + ") pid " + r.pid + (r.running ? " 動いています" : " 止まりました") +
        (r.previous_save ? "\n前のセーブは " + r.previous_save + " に残しました" : "") +
        (r.level_asked ? "\nレベル " + r.level_asked + " はレベルの表の上限を超えるので、上限の " + r.save.level + " で作りました" : "") +
        (r.errors && r.errors.length ? "\n" + r.errors.join("\n") : ""), !r.running);
    status(r.running ? "ランタイムで動いています" : "起動しましたが止まりました", !r.running);
  } catch (e) {
    log("試せませんでした: " + e.message, true);
    status("試せませんでした", true);
  }
}

// ---- try in the browser ---------------------------------------------------
//
// The browser build of Family mruby, served by this server (lib/web_try.rb),
// in a tab of its own: the saved files baked, then the game and rd_engine
// written into it (only the files changed since) and the game started from
// its title, or from the square chosen (a save put in its /home). A tab still open is
// booted again and filled again (the game cannot be stopped from outside);
// otherwise a new one is opened.

const WEB_TOKEN_KEY = "rpg-editor-web-token";

// fromHere: start from the square chosen on the map (a save put in the
// page's /home, as tryRun makes it), not from the title.
async function webTry(fromHere) {
  if (fromHere && !S.cursor) { status("始める場所のマスを選んでください", true); return; }
  const at = fromHere ? {
    map: S.map.name, x: S.cursor.x, y: S.cursor.y, dir: $("try-dir").value,
    level: parseInt($("try-level").value, 10) || 1, flags: $("try-flags").value, items: $("try-items").value,
  } : null;
  let token = sessionStorage.getItem(WEB_TOKEN_KEY) || "";
  const st = await api("GET", "/api/web?token=" + encodeURIComponent(token));
  if (!st.bundle) {
    log("ブラウザ版が見つかりません: " + st.missing + "\n作り方: " + st.how +
        "\n(別の場所なら、エディタを --web DIR か RPG_EDITOR_WEB で起動)", true);
    status("ブラウザ版が見つかりません (結果を見てください)", true);
    return;
  }
  const reload = st.open;
  if (!reload) {
    // Opened now, while the click still counts (a popup blocker lets only
    // that through); the machine boots while the files are baked.
    const s = await api("POST", "/api/web/session");
    token = s.token;
    sessionStorage.setItem(WEB_TOKEN_KEY, token);
    if (!window.open(s.url, "_blank")) {
      log("タブを開けませんでした (ポップアップを許可してください): " + location.origin + s.url, true);
      status("タブを開けませんでした", true);
      return;
    }
  }
  const unsaved = [["データベース", DB.dirty], ["イベント", EV.dirty], ["戦闘バランス", BL.dirty],
    ["タイルと絵", TL.dirty || TL.looksDirty || TL.monDirty], ["ゲームの設定", GS.gameDirty || GS.tomlDirty]]
    .filter((u) => u[1]).map((u) => u[0]);
  if (unsaved.length) log("保存していない変更は入りません: " + unsaved.join("・"));
  if (S.dirty && !(await save())) return;
  if (!(await bake())) return;
  status(reload ? "開いているブラウザ版に書き込んでいます..." : "ブラウザ版の起動を待って書き込んでいます...");
  const r = await api("POST", "/api/web/run", Object.assign({ token, reload }, at ? { at } : {}));
  log("ブラウザで試す: " + r.apps.join(" + ") + " のファイル " + r.files + " 個を送った (" + Math.round(r.bytes / 1024) + " KB)" +
      (r.same ? "、変わっていない " + r.same + " 個は送らない" : r.store !== "persistent" ? " (ブラウザ版の保存先が " + r.store + " なので全部送った)" : "") +
      (r.removed.length ? "、古いファイル " + r.removed.length + " 個を消した" : "") +
      (r.at ? "\n" + r.at.map + " (" + r.at.x + ", " + r.at.y + ") Lv " + r.at.level + " から始めるセーブを " + r.save + " に置いた" +
              (r.previous_save ? " (前のセーブは " + r.previous_save + " に残した)" : "") +
              (r.level_asked ? "\nレベル " + r.level_asked + " はレベルの表の上限を超えるので、上限の " + r.at.level + " で作りました" : "") : "") +
      "、" + r.launched + " を起動 (pid " + r.pid + ", " + r.seconds + " 秒)" +
      (r.killed ? "\n開いていたブラウザ版のゲームを止めて開き直しました" : "") +
      (r.reloaded ? "\n開いていたブラウザ版のタブを起動し直しました" : "") +
      "\n音はそのタブでキーを押すかクリックすると出ます");
  status("ブラウザ版で動いています (" + st.bundle + ")");
}

// ---- wiring --------------------------------------------------------------

function setTool(t) {
  S.tool = t;
  document.querySelectorAll(".tool").forEach((b) => b.classList.toggle("active", b.dataset.tool === t));
  $("map").style.cursor = t === "move" ? "move" : "crosshair";
  if (t === "area") { $("show-areas").checked = true; draw(); }
  if (["rpen", "rrect", "rfill", "rerase"].includes(t)) { $("show-regions").checked = true; draw(); }
}

document.querySelectorAll(".tool").forEach((b) => { b.onclick = () => setTool(b.dataset.tool); });
$("undo").onclick = undo;
$("redo").onclick = redo;
$("zoom").onchange = () => { S.zoom = parseInt($("zoom").value, 10); draw(); };
["show-grid", "show-block", "show-objects", "show-areas", "show-regions"].forEach((id) => { $(id).onchange = draw; });
$("map-select").onchange = async () => {
  const name = $("map-select").value;
  if ((S.dirty || EV.dirty) && !confirm("保存していない変更 (地図・イベント) を捨てて " + name + " を開きますか")) { $("map-select").value = S.map.name; return; }
  evSetDirty(false);
  await openMap(name);
};
// ---- tabs ----------------------------------------------------------------

let activeTab = "map";

async function setTab(t) {
  activeTab = t;
  document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === t));
  ["toolbar", "main"].forEach((id) => $(id).classList.toggle("hidden", t !== "map"));
  ["db-toolbar", "db-main"].forEach((id) => $(id).classList.toggle("hidden", t !== "db"));
  ["ev-toolbar", "ev-main"].forEach((id) => $(id).classList.toggle("hidden", t !== "events"));
  ["bl-toolbar", "bl-main"].forEach((id) => $(id).classList.toggle("hidden", t !== "balance"));
  ["tl-toolbar", "tl-main"].forEach((id) => $(id).classList.toggle("hidden", t !== "tiles"));
  ["gs-toolbar", "gs-main"].forEach((id) => $(id).classList.toggle("hidden", t !== "settings"));
  $("m-try").disabled = t !== "map" && t !== "events";
  if (t === "tiles") await tlShow();
  else if (t === "settings") {
    if (!GS.data || !(GS.gameDirty || GS.tomlDirty)) await gsOpen();
    else gsSetDirty();
  } else if (t === "balance") {
    if (!BL.data || !BL.dirty) await blOpen();
    else blSetDirty(true);
  } else if (t === "db" && !DB.dirty) await dbOpen(true);
  else if (t === "map") setDirty(S.dirty);
  else if (t === "events") {
    if (!EV.dirty || EV.map !== evWanted()) await evOpen(true, eventTarget);
    else evSetDirty(EV.dirty);
    eventTarget = null;
  } else dbSetDirty(DB.dirty);
}

// The map tab's thing to open in the event tab ({line}), or null.
let eventTarget = null;
async function openEvent(obj) {
  if (EV.dirty && EV.common && !confirm("common.rb の保存していない変更を捨てて開きますか")) return;
  if (EV.dirty && EV.map === S.map.name) {
    const i = EV.objs.findIndex((o) => o.line === obj.line);
    if (i >= 0) EV.sel = i;
    await setTab("events");
    evList(); evRender();
    return;
  }
  eventTarget = { line: obj.line };
  EV.dirty = false;
  EV.common = false;
  await setTab("events");
}
const saveActive = () => (activeTab === "db" ? dbSave() : activeTab === "events" ? evSave()
  : activeTab === "balance" ? blSave().catch((e) => log(e.message, true))
  : activeTab === "tiles" ? tlSave().catch((e) => { log("保存できませんでした: " + e.message, true); status("保存できませんでした (結果を見てください)", true); })
  : activeTab === "settings" ? gsSave().catch((e) => { log("保存できませんでした: " + e.message, true); status("保存できませんでした (結果を見てください)", true); })
  : save());

// After a rename wrote the events: the open map again, unless it has changes.
async function reopenMapIfClean() {
  if (S.map && !S.dirty) await openMap(S.map.name);
}

document.querySelectorAll(".tab[data-tab]").forEach((b) => {
  b.onclick = () => setTab(b.dataset.tab).catch((e) => log(e.message, true));
});
$("m-save").onclick = saveActive;
$("m-bake").onclick = () => bake().catch((e) => log(e.message, true));

// Another game, or a new one (POST /api/new_game, lib/new_game.rb): the
// server opens it and the page starts again on it.
async function openGame(id) {
  const dirty = S.dirty || (typeof GS !== "undefined" && (GS.gameDirty || GS.tomlDirty));
  if (dirty && !confirm("保存していない変更を捨てて開きますか")) return;
  const r = await api("POST", "/api/open", { id });
  status(r.app + " を開きます");
  location.reload();
}

$("m-open").onclick = async () => {
  try {
    const v = await plForm("ほかのゲームを開く", [
      { key: "id", label: "ゲームの id", value: "", hint: "このゲームの隣か apps/ のディレクトリの名前" }], "開く");
    if (v && v.id && v.id.trim()) await openGame(v.id.trim());
  } catch (e) { log(e.message, true); }
};

$("m-new").onclick = async () => {
  try {
    const v = await plForm("新しいゲーム (雛形から作る)", [
      { key: "id", label: "id", value: "", hint: "a-z・0-9・_ の 31 文字まで。apps/ID と app_id になる" },
      { key: "title", label: "題名", value: "" },
      { key: "name", label: "英名", value: "", hint: "ストアの英語の一覧に出る名前。空なら id から作る (my_game → My Game)" }], "作る");
    if (!v || !v.id || !v.title) { if (v) status("id と題名が要ります", true); return; }
    status("作っています (雛形を写して焼く)…");
    const r = await api("POST", "/api/new_game", { id: v.id.trim(), title: v.title.trim(), name: (v.name || "").trim() });
    log("作った: " + r.app + " (rd_engine で動く。地図 1 枚・仲間 1 人・話す人 1 人)");
    status("作りました: " + r.app);
    if (confirm(r.app + " を作りました。開きますか")) await openGame(r.id);
  } catch (e) { log(e.message, true); }
};
// A new map: its name, tile set, size, the ground it starts as and what
// shows beyond its edge, in one form; the editor opens it.
$("map-new").onclick = async () => {
  try {
    if (S.dirty && !confirm("保存していない変更を捨てて新しい地図を作りますか")) return;
    const sets = S.project.tilesets;
    const pals = {};
    for (const set of sets) pals[set] = (await tileset(set)).palette.filter((p) => p.layer === "g");
    const chars = (vals) => (pals[vals.tiles] || []).map((p) => [p.char, p.char + "  (" + p.walk + ")"]);
    const v = await plForm("新しい地図", [
      { key: "name", label: "名前", value: "", hint: "a-z・0-9・_。出口や warp でこの名前を使う" },
      { key: "tiles", label: "タイルセット", type: "select", options: sets, value: sets[0] },
      { key: "width", label: "幅", type: "number", value: 26, hint: "マスの数。画面は 26x15 マスほど" },
      { key: "height", label: "高さ", type: "number", value: 16 },
      { key: "fill", label: "全体を塗る地面", type: "select", options: chars, value: null },
      { key: "border", label: "地図の外に見える", type: "select", options: chars, value: null }], "作る");
    if (!v || !v.name) return;
    const r = await api("POST", "/api/maps", { name: v.name.trim(), tiles: v.tiles, width: v.width, height: v.height, fill: v.fill, border: v.border });
    log("作った: " + r.written.join(", "));
    location.hash = r.map;
    location.reload();
  } catch (e) { log(e.message, true); }
};
// ---- the map itself: rename, resize, delete (lib/map_ops.rb) -------------
//
// Each asks in a small form, shows what it would change (the server's
// plan), and writes only when told to; the game is baked afterwards.

// A list in the rename dialog: rows [{head, before, after}], a note;
// true when the user says go (okLabel null: only a close button).
function mapListDialog(title, rows, note, okLabel) {
  const dlg = $("rename-dialog");
  $("rename-title").textContent = title;
  const list = $("rename-list");
  list.innerHTML = "";
  rows.forEach((x) => {
    const d = el("div", { className: "edit" });
    d.appendChild(el("div", { className: "where" }, x.head));
    if (x.before !== undefined) d.appendChild(el("div", { className: x.after === undefined ? "use" : "before" }, (x.after === undefined ? "" : "- ") + x.before));
    if (x.after !== undefined) d.appendChild(el("div", { className: "after" }, "+ " + x.after));
    list.appendChild(d);
  });
  $("rename-notes").innerHTML = "";
  (Array.isArray(note) ? note : [note]).filter((n) => n).forEach((n) => $("rename-notes").appendChild(el("div", { className: "error" }, n)));
  const ok = $("rename-ok"), cancel = $("rename-cancel");
  const okText = ok.textContent, cancelText = cancel.textContent;
  ok.style.display = okLabel ? "" : "none";
  if (okLabel) ok.textContent = okLabel;
  cancel.textContent = okLabel ? "やめる" : "閉じる";
  dlg.showModal();
  return new Promise((done) => {
    const end = (v) => { dlg.close(); ok.textContent = okText; cancel.textContent = cancelText; ok.style.display = ""; done(v); };
    ok.onclick = () => end(true);
    cancel.onclick = () => end(false);
  });
}

const relScen = (f) => f.replace(/^.*?scenario\//, "scenario/");

async function mapAfter(r, what, name) {
  const ok = !!(r.bake && r.bake.ok);
  const text = what + ": " + (r.written || []).join(", ") + (r.removed && r.removed.length ? "\n消したファイル: " + r.removed.join(", ") : "") +
      (r.backup ? "\n前の版は " + r.backup : "") + "\n焼く: " + (ok ? "できました" : "失敗\n" + (r.bake ? r.bake.output : ""));
  sessionStorage.setItem("rpg_editor_log", JSON.stringify([!ok, text]));
  if (typeof plForget === "function") plForget();
  location.hash = name;
  location.reload();
}

function mapBusy() {
  const dirty = S.dirty || (typeof EV !== "undefined" && EV.dirty) || (typeof GS !== "undefined" && (GS.gameDirty || GS.tomlDirty));
  if (dirty) status("先に今の変更 (地図・イベント・設定) を保存してください", true);
  return dirty;
}

$("map-rename").onclick = async () => {
  if (!S.map || mapBusy()) return;
  const from = S.map.name;
  try {
    const v = await plForm("地図 " + from + " の名前を変える", [
      { key: "to", label: "新しい名前", value: from, hint: "a-z・0-9・_ (英字で始める)" }], "次へ (書き換える所を見る)");
    if (!v || !v.to || v.to.trim() === from) return;
    const plan = await api("POST", "/api/maps/" + from + "/rename/plan", { to: v.to.trim() });
    const rows = plan.moves.map(([a, b]) => ({ head: "ファイルの名前", before: relScen(a), after: relScen(b) }))
      .concat(plan.edits.map((e) => ({ head: relScen(e.file) + ":" + e.line, before: e.before, after: e.after })));
    const notes = ["古いセーブは地図を名前で覚えています: " + from + " で作ったセーブは「続きから」で始まりません。",
      "書いた後に焼きます (焼いた地図も新しい名前になります)。"];
    if (!(await mapListDialog(from + " → " + v.to.trim() + "  (" + rows.length + " か所)", rows, notes, "この通りに書き換える"))) { status("名前は変えませんでした"); return; }
    const r = await api("POST", "/api/maps/" + from + "/rename", { to: v.to.trim(), version: plan.version });
    await mapAfter(r, "地図の名前を変えました " + from + " → " + r.map, r.map);
  } catch (e) { log("地図の名前を変えられませんでした: " + e.message, true); status("地図の名前を変えられませんでした", true); }
};

$("map-resize").onclick = async () => {
  if (!S.map || mapBusy()) return;
  const name = S.map.name;
  try {
    const pal = (await tileset(S.map.tiles)).palette.filter((p) => p.layer === "g");
    const counts = {};
    S.map.rows.forEach((row) => [...row].forEach((c) => { counts[c] = (counts[c] || 0) + 1; }));
    const ground = pal.map((p) => p.char).sort((a, b) => (counts[b] || 0) - (counts[a] || 0))[0];
    const w0 = S.map.rows[0].length, h0 = S.map.rows.length;
    const v = await plForm("地図 " + name + " の大きさ (今 " + w0 + "x" + h0 + ")", [
      { key: "width", label: "幅", type: "number", value: w0, hint: "右で足す・削る" },
      { key: "height", label: "高さ", type: "number", value: h0, hint: "下で足す・削る" },
      { key: "fill", label: "足す所の地面", type: "select", options: pal.map((p) => [p.char, p.char + "  (" + p.walk + ")"]), value: ground }], "次へ (確かめる)");
    if (!v) return;
    const body = { width: v.width, height: v.height, fill: v.fill };
    const plan = await api("POST", "/api/maps/" + name + "/resize/plan", body);
    if (plan.blocked.length) {
      await mapListDialog("削る所に物があるので変えられません (" + plan.blocked.length + ")", plan.blocked.map((b) => ({ head: b })),
        "先に動かすか消してください。", null);
      status("大きさは変えませんでした", true);
      return;
    }
    const r = await api("POST", "/api/maps/" + name + "/resize", Object.assign(body, { version: plan.version }));
    await mapAfter(r, "地図の大きさを " + r.width + "x" + r.height + " にしました", name);
  } catch (e) { log("大きさを変えられませんでした: " + e.message, true); status("大きさを変えられませんでした", true); }
};

$("map-delete").onclick = async () => {
  if (!S.map || mapBusy()) return;
  const name = S.map.name;
  try {
    const plan = await api("POST", "/api/maps/" + name + "/delete/plan", {});
    if (plan.blocked) {
      const rows = plan.refs.map((r) => ({ head: relScen(r.file) + ":" + r.line + "  " + r.what, before: r.text }));
      await mapListDialog(name + " を消せません: この地図へ来る道や指す所があります (" + rows.length + ")", rows,
        rows.length ? "先にこれらを別の地図へ向けるか消してください。" : "ただ 1 枚の地図は消せません。", null);
      status("地図は消しませんでした", true);
      return;
    }
    const fields = [];
    if (plan.events) fields.push({ key: "events", label: "イベントのファイルも消す", type: "check", value: true, hint: "scenario/events/" + name + ".rb" });
    const v = await plForm("地図 " + name + " を消す", fields, "次へ (消すファイルを見る)");
    if (!v) return;
    const gone = plan.removes.filter((f) => v.events !== false || !f.endsWith("/events/" + name + ".rb"));
    if (!(await mapListDialog(name + " を消します", gone.map((f) => ({ head: "消す", before: relScen(f) })),
      ["消したファイルは .work/rpg_editor/backup/ に残ります。"].concat(plan.notes), "消す"))) { status("地図は消しませんでした"); return; }
    const r = await api("POST", "/api/maps/" + name + "/delete", { version: plan.version, events: v.events !== false });
    await mapAfter(r, "地図 " + name + " を消しました", S.project.maps.find((m) => m.name !== name).name);
  } catch (e) { log("地図を消せませんでした: " + e.message, true); status("地図を消せませんでした", true); }
};

$("m-try").onclick = () => (activeTab === "events" ? evTry() : tryRun());
$("try-web-here").onclick = () => webTry(true).catch((e) => { log("ブラウザで試せませんでした: " + e.message, true); status("ブラウザで試せませんでした", true); });
$("m-web").onclick = () => webTry().catch((e) => { log("ブラウザで試せませんでした: " + e.message, true); status("ブラウザで試せませんでした", true); });
$("log-clear").onclick = () => { $("log").innerHTML = ""; };
const cv = $("map");
cv.addEventListener("mousedown", onDown);
cv.addEventListener("contextmenu", (ev) => plMenu(ev));
cv.addEventListener("dblclick", (ev) => {
  const q = squareOf(ev);
  const ob = q && objPositions().find((o) => o.x === q.x && o.y === q.y);
  if (ob) openEvent(ob).catch((e) => log(e.message, true));
});
window.addEventListener("mousemove", (ev) => { if (S.map && (ev.target === cv || S.drag)) onMove(ev); });
window.addEventListener("mouseup", onUp);
window.addEventListener("keydown", (ev) => {
  const k = ev.key.toLowerCase();
  if (activeTab !== "map") {
    if ((ev.ctrlKey || ev.metaKey) && k === "s") { saveActive(); ev.preventDefault(); }
    return;
  }
  if (ev.target.tagName === "INPUT" || ev.target.tagName === "SELECT") return;
  if (ev.ctrlKey || ev.metaKey) {
    if (k === "z" && !ev.shiftKey) { undo(); ev.preventDefault(); }
    else if (k === "y" || (k === "z" && ev.shiftKey)) { redo(); ev.preventDefault(); }
    else if (k === "s") { saveActive(); ev.preventDefault(); }
    return;
  }
  const tools = { b: "pen", r: "rect", f: "fill", i: "pick", e: "exit", m: "move", a: "area", g: "rpen" };
  if (tools[k]) setTool(tools[k]);
});
window.addEventListener("beforeunload", (ev) => { if (S.dirty || DB.dirty || EV.dirty || BL.dirty || TL.dirty || TL.looksDirty || TL.monDirty || GS.gameDirty || GS.tomlDirty) { ev.preventDefault(); ev.returnValue = ""; } });

start().catch((e) => { status(e.message, true); log(e.message, true); });
