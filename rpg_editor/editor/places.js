// RPG Editor, places and the ways between maps: the small window that picks
// a place on a map (the maps on the left, the map drawn small on the right),
// the named places of the open map, the arrows and "ways here", the
// encounters' areas, the right-click menu and the things often made at once
// (door, chest, move, inn). The server side is lib/places.rb.
"use strict";

const PL = {
  data: null,        // GET /api/places: {maps: {name: {width, height, tiles, places}}, links: [...]}
  maps: {},          // name -> {m (GET /api/maps), set, cells}
};
const DIR_MARK = { down: "↓", up: "↑", left: "←", right: "→" };

async function plLoad(force) {
  if (!PL.data || force) PL.data = await api("GET", "/api/places");
  return PL.data;
}
function plForget(name) {
  if (name) delete PL.maps[name]; else PL.maps = {};
  PL.data = null;
}

async function plMap(name) {
  if (PL.maps[name]) return PL.maps[name];
  const m = await api("GET", "/api/maps/" + name);
  const set = await tileset(m.tiles);
  const r = await api("POST", "/api/maps/" + name + "/render", { rows: m.rows });
  PL.maps[name] = { m, set, cells: r.cells };
  return PL.maps[name];
}

// The places of a map: the open map's as edited, else as saved.
function plPlaces(name) {
  if (S.map && S.map.name === name) return S.map.places || [];
  return (PL.data && PL.data.maps[name] && PL.data.maps[name].places) || [];
}

// Where {map, place | x, y (or tx, ty), dir} lands: [x, y, dir] or null.
function plResolve(d) {
  if (!d || !d.map) return null;
  if (d.place) {
    const p = plPlaces(d.map).find((q) => q.name === d.place);
    return p ? [p.x, p.y, d.dir || p.dir || null] : null;
  }
  const x = d.tx !== undefined && d.tx !== null ? d.tx : d.x, y = d.tx !== undefined && d.tx !== null ? d.ty : d.y;
  return x === undefined || x === null ? null : [x, y, d.dir || null];
}

function plDestText(d) {
  if (!d || !d.map) return "(行き先なし)";
  const to = plResolve(d);
  const dir = d.dir ? " " + (DIR_MARK[d.dir] || d.dir) : "";
  if (d.place) return d.map + " の " + d.place + (to ? " (" + to[0] + ", " + to[1] + ")" : " (無い名前)") + dir;
  return d.map + " (" + to[0] + ", " + to[1] + ")" + dir;
}

// ---- the small window: pick a place on a map ------------------------------

// value: {map, x, y, place, dir} (or {map, area: [x0, y0, x1, y1] | null}).
// opts: title, names (false: a place's name gives its numbers), dir (false:
// no direction), area (true: drag a rectangle on value.map), fixedMap.
// Resolves to the value picked, or null.
function plPick(value, opts) {
  opts = Object.assign({ names: true, dir: true, area: false, fixedMap: false, title: "地図で選ぶ" }, opts || {});
  return new Promise((done) => {
    plLoad().then(() => plPickOpen(value || {}, opts, done)).catch((e) => { log(e.message, true); done(null); });
  });
}

function plPickOpen(value, opts, done) {
  const st = {
    map: value.map || S.map.name,
    sel: null,
    area: opts.area ? (value.area ? value.area.slice() : null) : null,
    dir: value.dir || "",
    drag: null,
    sz: 8,
  };
  const orig = Object.assign({}, value);
  const at0 = opts.area ? null : plResolve(value);
  if (at0) st.sel = value.place ? { place: value.place, x: at0[0], y: at0[1], map: st.map } : { x: at0[0], y: at0[1], map: st.map };
  const back = el("div", { className: "modal", id: "pl-modal" });
  const win = el("div", { className: "window pl-win" });
  const title = el("div", { className: "wtitle" }, opts.title);
  const body = el("div", { className: "pl-body" });
  const list = el("div", { className: "pl-list" });
  const view = el("div", { className: "pl-view" });
  const cv = el("canvas");
  view.appendChild(cv);
  body.appendChild(list);
  body.appendChild(view);
  const foot = el("div", { className: "pl-foot" });
  const selText = el("span", { className: "pl-sel" });
  const dirBox = el("select");
  [["", opts.dirBlank || "(書かない)"]].concat(DIRS.map((d) => [d, d + " " + DIR_MARK[d]])).forEach(([v, l]) => dirBox.appendChild(el("option", { value: v }, l)));
  dirBox.value = st.dir;
  dirBox.onchange = () => { st.dir = dirBox.value; showSel(); };
  const nameIn = el("input", { placeholder: "名前 (a-z 0-9 _)", className: "pl-name" });
  const nameBtn = el("button", {}, "このマスに名前を付ける");
  const numBtn = el("button", {}, "数で書く");
  const ok = el("button", {}, "決める");
  const cancel = el("button", {}, "やめる");
  const hint = el("div", { className: "hint pl-hint" });
  win.appendChild(title);
  win.appendChild(body);
  win.appendChild(foot);
  win.appendChild(hint);
  back.appendChild(win);
  document.body.appendChild(back);

  const close = (v) => { back.remove(); window.removeEventListener("keydown", onKey, true); done(v); };
  const onKey = (ev) => { if (ev.key === "Escape") { ev.stopPropagation(); close(null); } };
  window.addEventListener("keydown", onKey, true);
  cancel.onclick = () => close(null);
  back.onclick = (ev) => { if (ev.target === back) close(null); };
  ok.onclick = () => {
    if (opts.area) return close({ map: st.map, area: st.area });
    if (!st.sel) { hint.textContent = "マスか名前の場所を押してください"; return; }
    const r = { map: st.map, dir: opts.dir ? (st.dir || null) : null };
    if (st.sel.place && opts.names) r.place = st.sel.place;
    else { r.x = st.sel.x; r.y = st.sel.y; }
    close(r);
  };
  numBtn.onclick = () => { if (st.sel && st.sel.place) { st.sel = { x: st.sel.x, y: st.sel.y }; showSel(); draw(); } };
  nameBtn.onclick = () => addName().catch((e) => { hint.textContent = e.message; });

  if (opts.area) {
    foot.appendChild(selText);
    const whole = el("button", {}, "全体にする");
    whole.onclick = () => { st.area = null; showSel(); draw(); };
    foot.appendChild(whole);
  } else {
    foot.appendChild(selText);
    if (opts.names) foot.appendChild(numBtn);
    if (opts.dir) { foot.appendChild(el("span", {}, " 向き ")); foot.appendChild(dirBox); }
    foot.appendChild(el("span", { className: "sep" }));
    foot.appendChild(nameIn);
    foot.appendChild(nameBtn);
  }
  foot.appendChild(el("span", { className: "spacer" }));
  foot.appendChild(ok);
  foot.appendChild(cancel);

  const pls = () => plPlaces(st.map);
  function showSel() {
    if (opts.area) {
      selText.textContent = st.area ? "範囲 [" + st.area.join(", ") + "] (ドラッグで決める)" : "範囲: 地図の全体 (ドラッグで決める)";
      return;
    }
    if (!st.sel) { selText.textContent = st.map + ": マスか名前の場所を押す"; return; }
    const d = Object.assign({ map: st.map, dir: st.dir || null }, st.sel.place && opts.names ? { place: st.sel.place } : { x: st.sel.x, y: st.sel.y });
    selText.textContent = plDestText(d);
    numBtn.disabled = !st.sel.place;
  }
  function buildList() {
    list.innerHTML = "";
    S.project.maps.forEach((m) => {
      const it = el("div", { className: "pl-map" + (m.name === st.map ? " sel" : "") }, m.name);
      const n = (PL.data.maps[m.name] || { places: [] }).places.length;
      it.appendChild(el("span", { className: "hint" }, " " + m.width + "x" + m.height + (n ? " 名前" + n : "")));
      if (opts.fixedMap || opts.area) it.classList.add("off");
      else it.onclick = () => { st.map = m.name; if (!st.sel || st.sel.map !== m.name) st.sel = null; buildList(); open(); };
      list.appendChild(it);
      if (m.name === st.map) {
        pls().forEach((p) => {
          const q = el("div", { className: "pl-place" }, "◆ " + p.name + " (" + p.x + ", " + p.y + ")" + (p.dir ? " " + DIR_MARK[p.dir] : ""));
          q.onclick = () => pickSquare(p.x, p.y, true);
          list.appendChild(q);
        });
      }
    });
  }
  function pickSquare(x, y, preferName) {
    const p = pls().find((q) => q.x === x && q.y === y);
    st.sel = p && opts.names && preferName ? { place: p.name, x, y, map: st.map } : { x, y, map: st.map };
    showSel();
    draw();
  }
  async function open() {
    hint.textContent = "読んでいます...";
    const g = await plMap(st.map);
    if (S.map && S.map.name === st.map && S.cells) g.live = { rows: S.map.rows, cells: S.cells };
    else g.live = null;
    const w = g.m.width, h = g.m.height;
    st.sz = Math.max(4, Math.min(24, Math.floor(Math.min(620 / w, 430 / h))));
    cv.width = w * st.sz;
    cv.height = h * st.sz;
    hint.textContent = opts.area ? "地図の上でドラッグして範囲を決める (Esc でやめる)"
      : "マスを押すと数、◆ の名前の場所を押すと名前が入ります。" + (opts.names ? "" : " (ここでは名前の場所も数で入ります)");
    showSel();
    draw();
  }
  function draw() {
    const g = PL.maps[st.map];
    if (!g) return;
    const ctx = cv.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    const sz = st.sz, cells = g.live ? g.live.cells : g.cells;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, cv.width, cv.height);
    cells.forEach((row, y) => row.forEach((c, x) => {
      drawSpots(ctx, g.set, c[0], x * sz, y * sz, sz);
      drawSpots(ctx, g.set, c[1], x * sz, y * sz, sz);
    }));
    const exits = S.map && S.map.name === st.map ? S.map.exits : g.m.exits;
    ctx.lineWidth = 1;
    exits.forEach((e) => { ctx.strokeStyle = "#ffff00"; ctx.strokeRect(e.x * sz + 1.5, e.y * sz + 1.5, sz - 3, sz - 3); });
    if (opts.area) {
      if (st.area) {
        const [x0, y0, x1, y1] = st.area;
        ctx.fillStyle = "rgba(255,40,120,0.35)";
        ctx.fillRect(x0 * sz, y0 * sz, (x1 - x0 + 1) * sz, (y1 - y0 + 1) * sz);
        ctx.strokeStyle = "#ff6daa";
        ctx.lineWidth = 2;
        ctx.strokeRect(x0 * sz + 1, y0 * sz + 1, (x1 - x0 + 1) * sz - 2, (y1 - y0 + 1) * sz - 2);
      }
      return;
    }
    plDrawPlaces(ctx, pls(), sz);
    const was = orig.map === st.map ? plResolve(orig) : null;
    if (was) {
      ctx.strokeStyle = "#ff6daa";
      ctx.setLineDash([3, 2]);
      ctx.lineWidth = 2;
      ctx.strokeRect(was[0] * sz + 1, was[1] * sz + 1, sz - 2, sz - 2);
      ctx.setLineDash([]);
    }
    if (st.sel) {
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.strokeRect(st.sel.x * sz - 1, st.sel.y * sz - 1, sz + 2, sz + 2);
    }
  }
  const sq = (ev) => {
    const r = cv.getBoundingClientRect();
    const x = Math.floor((ev.clientX - r.left) / st.sz), y = Math.floor((ev.clientY - r.top) / st.sz);
    const g = PL.maps[st.map];
    return g && x >= 0 && y >= 0 && x < g.m.width && y < g.m.height ? { x, y } : null;
  };
  cv.onmousedown = (ev) => {
    const q = sq(ev);
    if (!q) return;
    if (opts.area) { st.drag = q; st.area = [q.x, q.y, q.x, q.y]; showSel(); draw(); return; }
    pickSquare(q.x, q.y, true);
  };
  cv.onmousemove = (ev) => {
    const q = sq(ev);
    if (q && !opts.area) hint.textContent = "(" + q.x + ", " + q.y + ")" + ((p) => (p ? " ◆ " + p.name : ""))(pls().find((p) => p.x === q.x && p.y === q.y));
    if (!st.drag || !q) return;
    st.area = [Math.min(st.drag.x, q.x), Math.min(st.drag.y, q.y), Math.max(st.drag.x, q.x), Math.max(st.drag.y, q.y)];
    showSel();
    draw();
  };
  cv.onmouseup = () => { st.drag = null; };
  // A name for the square picked, on its map: kept with the open map's
  // edits when it is that map, else written at once.
  async function addName() {
    const name = nameIn.value.trim();
    if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error("名前は a-z 0-9 _ で (頭は数字でなく)");
    if (!st.sel) throw new Error("先にマスを押してください");
    if (pls().some((p) => p.name === name)) throw new Error(st.map + " に " + name + " はもうあります");
    const p = { name, x: st.sel.x, y: st.sel.y, dir: st.dir || null };
    if (S.map && S.map.name === st.map) {
      pushUndo();
      S.map.places.push(p);
      setDirty(true);
      placesPanel();
      draw();
      log(st.map + " に名前の場所 " + name + " を足しました (地図の保存で書きます)");
    } else {
      const m = await api("GET", "/api/maps/" + st.map);
      const r = await api("PUT", "/api/maps/" + st.map, { places: m.places.concat([p]), version: m.version });
      log("名前の場所 " + st.map + " の " + name + ": " + r.written.join(", "));
      plForget(st.map);
      await plLoad();
    }
    st.sel = { place: name, x: p.x, y: p.y, map: st.map };
    nameIn.value = "";
    buildList();
    showSel();
    draw();
  }
  buildList();
  open().catch((e) => { hint.textContent = e.message; });
}

function plDrawPlaces(ctx, places, sz) {
  ctx.font = Math.max(9, Math.min(12, sz * 0.8)) + "px monospace";
  places.forEach((p) => {
    const cx = p.x * sz + sz / 2, cy = p.y * sz + sz / 2, r = Math.max(3, sz * 0.32);
    ctx.fillStyle = "#00e5ff";
    ctx.strokeStyle = "#003040";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r, cy); ctx.closePath();
    ctx.fill(); ctx.stroke();
    const label = p.name + (p.dir ? DIR_MARK[p.dir] : "");
    const w = ctx.measureText(label).width + 4;
    ctx.fillStyle = "rgba(0,40,60,0.75)";
    ctx.fillRect(cx + r, cy - r - 10, w, 12);
    ctx.fillStyle = "#bff8ff";
    ctx.fillText(label, cx + r + 2, cy - r);
  });
}

// ---- the open map: places, ways, encounters -----------------------------

// The way selected on the map tab: {kind, label, src: {x, y} | null, dest: {map, place, x, y, dir}}.
function selectedWay() {
  if (S.selExit !== null && S.map.exits[S.selExit]) {
    const e = S.map.exits[S.selExit];
    return { kind: "exit", label: "出口 (" + e.x + ", " + e.y + ")", src: { x: e.x, y: e.y }, dest: e };
  }
  return S.selWay || null;
}

function arrow(ctx, x0, y0, x1, y1, col, w) {
  const a = Math.atan2(y1 - y0, x1 - x0), h = Math.max(8, w * 4);
  ctx.strokeStyle = col;
  ctx.fillStyle = col;
  ctx.lineWidth = w;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1 - Math.cos(a) * h * 0.6, y1 - Math.sin(a) * h * 0.6); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 - Math.cos(a - 0.45) * h, y1 - Math.sin(a - 0.45) * h);
  ctx.lineTo(x1 - Math.cos(a + 0.45) * h, y1 - Math.sin(a + 0.45) * h);
  ctx.closePath(); ctx.fill();
}

// Drawn over the map (app.js draw): the places, the encounters' areas, the
// way selected (an arrow on this map, or a tag naming the other map).
function plDrawOver(ctx, sz, z) {
  // the selected encounter's region: its squares framed
  const selm = S.enc && S.selEnc !== null && S.enc.list[S.selEnc] && S.enc.list[S.selEnc].model;
  if (selm && selm.region && S.map.regions) {
    ctx.strokeStyle = "#ff6daa";
    ctx.lineWidth = 2;
    S.map.regions.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) if (row[x] === String(selm.region)) ctx.strokeRect(x * sz + 2, y * sz + 2, sz - 4, sz - 4);
    });
  }
  if ($("show-areas") && $("show-areas").checked && S.enc) {
    S.enc.list.forEach((o, i) => {
      if (!o.model.area) return;
      const [x0, y0, x1, y1] = o.model.area;
      const sel = i === S.selEnc;
      ctx.fillStyle = sel ? "rgba(255,40,120,0.38)" : "rgba(255,200,0,0.16)";
      ctx.fillRect(x0 * sz, y0 * sz, (x1 - x0 + 1) * sz, (y1 - y0 + 1) * sz);
      ctx.strokeStyle = sel ? "#ff6daa" : "rgba(255,200,0,0.7)";
      ctx.lineWidth = sel ? 3 : 1;
      ctx.strokeRect(x0 * sz + 1, y0 * sz + 1, (x1 - x0 + 1) * sz - 2, (y1 - y0 + 1) * sz - 2);
      ctx.fillStyle = sel ? "#ff6daa" : "#ffd800";
      ctx.fillText("敵" + (i + 1), x0 * sz + 3, y0 * sz + 12);
    });
  }
  if ($("show-objects").checked) plDrawPlaces(ctx, S.map.places || [], sz);
  const w = selectedWay();
  if (!w) return;
  const to = plResolve(w.dest);
  const here = w.dest.map === S.map.name;
  if (here && to) {
    ctx.strokeStyle = "#00e5ff";
    ctx.lineWidth = 3;
    ctx.strokeRect(to[0] * sz + 1, to[1] * sz + 1, sz - 2, sz - 2);
    if (w.src) arrow(ctx, w.src.x * sz + sz / 2, w.src.y * sz + sz / 2, to[0] * sz + sz / 2, to[1] * sz + sz / 2, "#00e5ff", Math.max(2, z));
  }
  if (!here && w.src) {
    const text = "→ " + plDestText(w.dest);
    ctx.font = "bold " + Math.max(11, 6 * z) + "px monospace";
    const tw = ctx.measureText(text).width + 10, th = Math.max(16, 9 * z);
    let tx = w.src.x * sz + sz + 4, ty = w.src.y * sz - th - 4;
    if (ty < 0) ty = w.src.y * sz + sz + 4;
    if (tx + tw > ctx.canvas.width) tx = Math.max(0, w.src.x * sz - tw - 4);
    arrow(ctx, w.src.x * sz + sz / 2, w.src.y * sz + sz / 2, tx + 4, ty + th / 2, "#00e5ff", Math.max(2, z));
    ctx.fillStyle = "rgba(0,30,50,0.88)";
    ctx.fillRect(tx, ty, tw, th);
    ctx.strokeStyle = "#00e5ff";
    ctx.lineWidth = 2;
    ctx.strokeRect(tx, ty, tw, th);
    ctx.fillStyle = "#bff8ff";
    ctx.fillText(text, tx + 5, ty + th - 5);
  }
}

// Open the map a way leads to, the cursor on where it lands.
async function plGoTo(dest) {
  const to = plResolve(dest);
  if (!to) { status("行き先が見つかりません", true); return; }
  if (dest.map !== S.map.name) {
    if (S.dirty && !confirm("保存していない変更を捨てて " + dest.map + " を開きますか")) return;
    $("map-select").value = dest.map;
    await openMap(dest.map);
  }
  S.selExit = null;
  S.selWay = null;
  S.cursor = { x: to[0], y: to[1] };
  sideInfo(); exitPanel(); wayPanel(); draw();
  plScrollTo(to[0], to[1]);
}

function plScrollTo(x, y) {
  const sz = T * S.zoom, box = $("map-scroll");
  box.scrollLeft = Math.max(0, x * sz - box.clientWidth / 2);
  box.scrollTop = Math.max(0, y * sz - box.clientHeight / 2);
}

// The ways that land on (x, y) of the open map: [link] (as saved).
function waysHere(x, y) {
  if (!PL.data) return [];
  return PL.data.links.filter((l) => l.map === S.map.name && l.to && l.to[0] === x && l.to[1] === y);
}

const WAY_JA = { exit: "出口", edge: "地図の端", warp: "warp", outside: "外への道" };

// The way selected, the events' ways from this map, and the ways here.
function wayPanel() {
  const box = $("way-panel");
  if (!box || !S.map) return;
  box.innerHTML = "";
  const w = selectedWay();
  if (w) {
    const r = el("div", { className: "way-sel" });
    r.appendChild(el("div", {}, w.label + " → " + plDestText(w.dest)));
    const go = el("button", { className: "mini" }, "行き先を見る");
    go.onclick = () => plGoTo(w.dest).catch((e) => log(e.message, true));
    r.appendChild(go);
    box.appendChild(r);
  } else {
    box.appendChild(el("div", { className: "hint" }, "出口・地図の端・下の行き先を選ぶと矢印が出ます"));
  }
  const mine = PL.data ? PL.data.links.filter((l) => l.from === S.map.name && (l.kind === "warp" || l.kind === "outside")) : [];
  mine.forEach((l) => {
    const it = el("div", { className: "exit-row" + (S.selWay && S.selWay.key === l.kind + l.line + l.label ? " sel" : "") },
      (WAY_JA[l.kind] || l.kind) + " " + (l.kind === "warp" ? l.label.replace(/: warp$/, "") : "") + " → " + plDestText(l));
    it.onclick = () => {
      S.selExit = null;
      S.selWay = { key: l.kind + l.line + l.label, kind: l.kind, label: WAY_JA[l.kind] + (l.x !== null ? " (" + l.x + ", " + l.y + ")" : ""),
        src: l.x !== null ? { x: l.x, y: l.y } : null, dest: { map: l.map, place: l.place, x: l.tx, y: l.ty, dir: l.dir } };
      if (l.x !== null) S.cursor = { x: l.x, y: l.y };
      exitPanel(); wayPanel(); sideInfo(); draw();
    };
    box.appendChild(it);
  });
  const q = S.cursor;
  if (q) {
    const here = waysHere(q.x, q.y);
    const t = el("div", { className: "hint" }, "(" + q.x + ", " + q.y + ") に来る道: " + (here.length ? here.length : "なし"));
    box.appendChild(t);
    here.forEach((l) => {
      const it = el("div", { className: "exit-row" }, "← " + l.from + " の " + (WAY_JA[l.kind] || l.kind) +
        (l.x !== null ? " (" + l.x + ", " + l.y + ")" : "") + (l.place ? " [" + l.place + "]" : ""));
      it.title = "その地図を開く";
      it.onclick = async () => {
        if (l.from !== S.map.name) {
          if (S.dirty && !confirm("保存していない変更を捨てて " + l.from + " を開きますか")) return;
          $("map-select").value = l.from;
          await openMap(l.from);
        }
        if (l.x !== null) { S.cursor = { x: l.x, y: l.y }; plScrollTo(l.x, l.y); }
        sideInfo(); wayPanel(); draw();
      };
      box.appendChild(it);
    });
  }
}

// The named places of the open map.
function placesPanel() {
  const box = $("places-panel");
  if (!box || !S.map) return;
  box.innerHTML = "";
  const uses = (name) => {
    const saved = PL.data ? PL.data.links.filter((l) => l.map === S.map.name && l.place === name) : [];
    const live = S.map.exits.filter((e) => e.map === S.map.name && e.place === name);
    return saved.map((l) => l.from + " の " + (WAY_JA[l.kind] || l.kind) + (l.x !== null ? " (" + l.x + ", " + l.y + ")" : ""))
      .concat(live.filter((e) => !saved.some((l) => l.from === S.map.name && l.kind === "exit" && l.x === e.x && l.y === e.y))
        .map((e) => "この地図の出口 (" + e.x + ", " + e.y + ")"));
  };
  S.map.places.forEach((p, i) => {
    const r = el("div", { className: "exit-row" });
    const n = el("input", { value: p.name, className: "pl-pname" });
    const used = uses(p.name);
    n.onchange = () => {
      if (used.length) { alert(p.name + " は使われています。名前を変えるなら使っている所も直してください:\n" + used.join("\n")); n.value = p.name; return; }
      if (!/^[a-z_][a-z0-9_]*$/.test(n.value)) { status("名前は a-z 0-9 _ で", true); n.value = p.name; return; }
      pushUndo(); p.name = n.value; setDirty(true); draw();
    };
    const num = (k) => {
      const i2 = el("input", { type: "number", value: p[k] });
      i2.onchange = () => { pushUndo(); p[k] = parseInt(i2.value, 10) || 0; setDirty(true); draw(); };
      return i2;
    };
    const d = el("select");
    ["", "down", "up", "left", "right"].forEach((v) => d.appendChild(el("option", { value: v }, v || "-")));
    d.value = p.dir || "";
    d.onchange = () => { pushUndo(); p.dir = d.value || null; setDirty(true); draw(); };
    const del = el("button", { className: "mini" }, "消す");
    del.onclick = () => {
      if (used.length) { alert(p.name + " を使っている所があるので消せません:\n" + used.join("\n")); return; }
      pushUndo(); S.map.places.splice(i, 1); setDirty(true); placesPanel(); draw();
    };
    r.appendChild(el("span", {}, "◆"));
    r.appendChild(n); r.appendChild(num("x")); r.appendChild(num("y")); r.appendChild(d); r.appendChild(del);
    if (used.length) r.appendChild(el("div", { className: "hint" }, "使う所 " + used.length + ": " + used.join(", ")));
    r.onclick = (ev) => { if (ev.target === r) { S.cursor = { x: p.x, y: p.y }; sideInfo(); wayPanel(); draw(); } };
    box.appendChild(r);
  });
  const add = el("button", {}, S.cursor ? "選んだマス (" + S.cursor.x + ", " + S.cursor.y + ") に名前を付ける" : "マスを選ぶと名前を付けられます");
  add.disabled = !S.cursor;
  add.onclick = () => plAddPlaceHere(S.cursor);
  box.appendChild(add);
}

async function plAddPlaceHere(q) {
  const v = await plForm("名前の場所 (" + q.x + ", " + q.y + ")", [{ key: "name", label: "名前", value: "", hint: "a-z 0-9 _ (頭は数字でなく)" }], "付ける");
  const name = v && v.name ? v.name.trim() : "";
  if (!name) return;
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) { status("名前は a-z 0-9 _ で (頭は数字でなく)", true); return; }
  if (S.map.places.some((p) => p.name === name)) { status(name + " はもうあります", true); return; }
  pushUndo();
  S.map.places.push({ name, x: q.x, y: q.y, dir: null });
  setDirty(true);
  placesPanel();
  draw();
}

// The open map's encounters (its events file), for their areas.
async function encLoad() {
  const d = await api("GET", "/api/events/" + S.map.name);
  S.evNames = d.names;
  S.enc = { version: d.version, list: d.objects.filter((o) => o.model.kind === "encounter").map((o) => ({ index: o.index, model: o.model, orig: JSON.stringify(o.model) })) };
  if (S.selEnc !== null && !S.enc.list[S.selEnc]) S.selEnc = null;
  encPanel();
}

function encPanel() {
  const box = $("enc-panel");
  if (!box || !S.enc) return;
  box.innerHTML = "";
  if (!S.enc.list.length) { box.appendChild(el("div", { className: "hint" }, "この地図に「敵が出る」はありません (イベントのタブで足す)")); return; }
  S.enc.list.forEach((o, i) => {
    const m = o.model;
    const r = el("div", { className: "exit-row" + (i === S.selEnc ? " sel" : "") },
      "敵" + (i + 1) + " " + (m.area ? "[" + m.area.join(", ") + "]" : (m.region ? "" : "(全体)")) +
      (m.region ? " リージョン " + m.region : "") + " " + m.foes.join(" "));
    r.onclick = () => { S.selEnc = i === S.selEnc ? null : i; $("show-areas").checked = true; encPanel(); draw(); };
    box.appendChild(r);
  });
  const changed = S.enc.list.some((o) => JSON.stringify(o.model) !== o.orig);
  const hint = el("div", { className: "hint" }, S.selEnc === null ? "選ぶと「範囲」の道具 (A) で地図の上をドラッグして決められます"
    : "敵" + (S.selEnc + 1) + ": 「範囲」の道具 (A) で地図の上をドラッグ");
  box.appendChild(hint);
  const whole = el("button", { className: "mini" }, "全体にする");
  whole.disabled = S.selEnc === null;
  whole.onclick = () => { S.enc.list[S.selEnc].model.area = null; encPanel(); draw(); };
  const sv = el("button", {}, "範囲を保存");
  sv.disabled = !changed;
  sv.onclick = () => encSave().catch((e) => log("保存できませんでした: " + e.message, true));
  box.appendChild(whole);
  // The selected one's region (src/maps' regions part, painted with the region tools).
  const cur = S.selEnc === null ? null : S.enc.list[S.selEnc].model;
  const reg = el("select", { title: "この敵が出るリージョン (地図に塗った番号のマスだけで出る)" });
  [["", "リージョン: 書かない"]].concat([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [String(n), "リージョン " + n]))
    .forEach(([v, l]) => reg.appendChild(el("option", { value: v }, l)));
  reg.value = cur && cur.region ? String(cur.region) : "";
  reg.disabled = !cur;
  reg.onchange = () => { cur.region = reg.value ? parseInt(reg.value, 10) : null; $("show-regions").checked = true; encPanel(); draw(); };
  box.appendChild(reg);
  box.appendChild(sv);
}

async function encSave() {
  if (typeof EV !== "undefined" && EV.dirty && EV.map === S.map.name) {
    status("イベントのタブに保存していない変更があります。先にそちらを保存してください", true);
    return;
  }
  const changes = S.enc.list.filter((o) => JSON.stringify(o.model) !== o.orig).map((o) => ({ index: o.index, model: o.model }));
  const r = await api("PUT", "/api/events/" + S.map.name, { version: S.enc.version, changes });
  log("敵の範囲を保存: " + r.written.join(", ") + (r.checks && r.checks.length ? "\n" + r.checks.join("\n") : ""));
  await plRefreshVersion();
  await encLoad();
  draw();
}

// After the events file was written from the map tab: the map's version
// (it covers the events) and its things again, keeping the map's edits.
async function plRefreshVersion() {
  const m = await api("GET", "/api/maps/" + S.map.name);
  S.map.version = m.version;
  S.map.objects = m.objects;
  S.moves = {};
  plForget(S.map.name);
  await plLoad();
  wayPanel();
}

function areaDrag(q, from) {
  const o = S.enc && S.enc.list[S.selEnc];
  if (!o) return;
  o.model.area = [Math.min(from.x, q.x), Math.min(from.y, q.y), Math.max(from.x, q.x), Math.max(from.y, q.y)];
}

// ---- right-click: here ---------------------------------------------------

function plMenu(ev) {
  ev.preventDefault();
  const q = squareOf(ev);
  if (!q) return;
  S.cursor = q;
  sideInfo(); exitPanel(); placesPanel(); wayPanel(); draw();
  document.querySelectorAll(".ctx-menu").forEach((m) => m.remove());
  const menu = el("div", { className: "ctx-menu window" });
  menu.style.left = ev.clientX + "px";
  menu.style.top = ev.clientY + "px";
  const item = (label, fn) => {
    const b = el("div", { className: "ctx-item" }, label);
    b.onclick = () => { menu.remove(); Promise.resolve(fn()).catch((e) => log(e.message, true)); };
    menu.appendChild(b);
  };
  const head = (label) => menu.appendChild(el("div", { className: "ctx-head" }, label));
  head("(" + q.x + ", " + q.y + ")");
  item("ここから始める (game.json の start)", () => startHere(q));
  item("ここに出口…", () => exitHere(q));
  item("ここに名前の場所…", () => plAddPlaceHere(q));
  head("ここに物 (イベントのタブで)");
  [["person", "人"], ["chest", "宝箱"], ["search", "調べる所"], ["step", "踏む所"]].forEach(([k, l]) => item(l, () => objectHere(q, k)));
  head("よく使う形を 1 回で");
  item("扉 (出口と扉のタイル)…", () => quickHere(q, "door"));
  item("宝箱 ($ と chest at:)…", () => quickHere(q, "chest"));
  item("移動 (踏む所 + warp)…", () => quickHere(q, "move"));
  item("宿屋 (人 + inn)…", () => quickHere(q, "inn"));
  document.body.appendChild(menu);
  const r = menu.getBoundingClientRect();
  if (r.bottom > innerHeight) menu.style.top = Math.max(0, innerHeight - r.height - 4) + "px";
  if (r.right > innerWidth) menu.style.left = Math.max(0, innerWidth - r.width - 4) + "px";
  setTimeout(() => window.addEventListener("mousedown", function off(e) {
    if (!menu.contains(e.target)) { menu.remove(); window.removeEventListener("mousedown", off); }
  }), 0);
}

async function startHere(q) {
  if (typeof GS !== "undefined" && GS.gameDirty) { status("ゲームの設定のタブに保存していない変更があります", true); return; }
  const s = await api("GET", "/api/settings");
  const g = JSON.parse(JSON.stringify(s.game));
  g.start = { map: S.map.name, x: q.x, y: q.y, dir: (g.start && g.start.dir) || "down" };
  const r = await api("PUT", "/api/settings/game", { version: s.version, game: g });
  log("始まりの場所を " + S.map.name + " (" + q.x + ", " + q.y + ") に: " + r.written.join(", "));
  if (typeof GS !== "undefined") GS.data = null;
  plForget();
  await plLoad();
}

async function exitHere(q) {
  if (S.map.exits.some((e) => e.x === q.x && e.y === q.y)) { status("このマスには出口があります", true); return; }
  const r = await plPick({ map: S.map.name === S.project.maps[0].name && S.project.maps[1] ? S.project.maps[1].name : S.project.maps[0].name }, { title: "出口 (" + q.x + ", " + q.y + ") の行き先" });
  if (!r) return;
  pushUndo();
  S.map.exits.push({ x: q.x, y: q.y, map: r.map, place: r.place || null, tx: r.place ? null : r.x, ty: r.place ? null : r.y, dir: r.dir });
  S.selExit = S.map.exits.length - 1;
  setDirty(true);
  exitPanel(); wayPanel(); draw();
  status("出口を置きました (保存で書きます)");
}

async function objectHere(q, kind) {
  S.cursor = q;
  if (EV.dirty && EV.map !== S.map.name) { status("イベントのタブに別の地図の保存していない変更があります", true); return; }
  await setTab("events");
  evAdd(kind);
}

// A small form in the window style: fields [{key, label, type, options, value, hint}];
// type: text (default), number, select, check, dest, textarea. A select's
// options may be a function of the values so far (vals => options): it is
// filled again when another select changes. okLabel: the button that
// answers (default: the word for "make"). The values, or null.
function plForm(title, fields, okLabel) {
  return new Promise((done) => {
    const back = el("div", { className: "modal" });
    const win = el("div", { className: "window pl-form" });
    win.appendChild(el("div", { className: "wtitle" }, title));
    const body = el("div", { className: "pad" });
    const vals = {};
    const refills = [];
    fields.forEach((f) => {
      vals[f.key] = f.value;
      const row = el("div", { className: "frow" });
      row.appendChild(el("label", {}, f.label));
      let inp;
      if (f.type === "select") {
        inp = el("select");
        const fill = () => {
          const opts = typeof f.options === "function" ? f.options(vals) : f.options;
          inp.innerHTML = "";
          opts.forEach((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; inp.appendChild(el("option", { value: v }, l)); });
          const want = vals[f.key] === null || vals[f.key] === undefined ? "" : vals[f.key];
          inp.value = want;
          if (inp.selectedIndex < 0 && opts.length) { inp.selectedIndex = 0; vals[f.key] = inp.value; }
        };
        fill();
        if (typeof f.options === "function") refills.push(fill);
        inp.onchange = () => { vals[f.key] = inp.value; refills.forEach((r) => { if (r !== fill) r(); }); };
      } else if (f.type === "textarea") {
        inp = el("textarea", { rows: f.rows || 3, value: f.value || "" });
        inp.className = "wide";
        inp.oninput = () => { vals[f.key] = inp.value; };
      } else if (f.type === "check") {
        inp = el("input", { type: "checkbox", checked: !!f.value });
        inp.onchange = () => { vals[f.key] = inp.checked; };
      } else if (f.type === "dest") {
        inp = el("button", {}, plDestText(f.value));
        inp.onclick = async () => {
          const r = await plPick(vals[f.key], { title: f.label });
          if (r) { vals[f.key] = r; inp.textContent = plDestText(r); }
        };
      } else {
        inp = el("input", { type: f.type || "text", value: f.value === null || f.value === undefined ? "" : f.value });
        if (f.type !== "number") inp.className = "wide";
        inp.oninput = inp.onchange = () => { vals[f.key] = f.type === "number" ? parseInt(inp.value, 10) : inp.value; };
      }
      row.appendChild(inp);
      if (f.hint) row.appendChild(el("span", { className: "hint" }, f.hint));
      body.appendChild(row);
    });
    const ok = el("button", {}, okLabel || "作る");
    const no = el("button", {}, "やめる");
    const foot = el("div", { className: "pl-foot" });
    foot.appendChild(el("span", { className: "spacer" }));
    foot.appendChild(ok);
    foot.appendChild(no);
    win.appendChild(body);
    win.appendChild(foot);
    back.appendChild(win);
    document.body.appendChild(back);
    ok.onclick = () => { back.remove(); done(vals); };
    no.onclick = () => { back.remove(); done(null); };
    win.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && e.target.tagName === "INPUT" && e.target.type !== "checkbox") { e.preventDefault(); ok.click(); }
      else if (e.key === "Escape") no.click();
    });
    const first = body.querySelector("input, select, textarea");
    if (first) first.focus();
  });
}

async function quickHere(q, kind) {
  if (!S.evNames) await encLoad();
  const n = S.evNames;
  const other = (S.project.maps.find((m) => m.name !== S.map.name) || S.project.maps[0]).name;
  const firstPlace = await plLoad().then(() => plPlaces(other)[0]);
  const dest0 = firstPlace ? { map: other, place: firstPlace.name } : { map: other, x: 0, y: 0 };
  const forms = {
    door: ["扉 (" + q.x + ", " + q.y + ")", [{ key: "to", label: "行き先", type: "dest", value: dest0 },
      { key: "door", label: "扉のタイルも置く", type: "check", value: true }]],
    chest: ["宝箱 (" + q.x + ", " + q.y + ")", [{ key: "item", label: "中身", type: "select", options: [["", "(お金)"]].concat(n.items), value: n.items[0] },
      { key: "gold", label: "お金", type: "number", value: 50, hint: "中身が (お金) のとき" }]],
    move: ["移動 (" + q.x + ", " + q.y + ")", [{ key: "to", label: "行き先", type: "dest", value: dest0 }]],
    inn: ["宿屋 (" + q.x + ", " + q.y + ")", [{ key: "price", label: "1 人の値段", type: "number", value: 10 },
      { key: "look", label: "見た目", type: "select", options: n.looks, value: n.looks[0] }]],
  };
  const [title, fields] = forms[kind];
  const v = await plForm(title + " を 1 回で作る", fields);
  if (!v) return;
  if (S.dirty && !(await save())) return;
  if (typeof EV !== "undefined" && EV.dirty && EV.map === S.map.name) { status("イベントのタブに保存していない変更があります。先にそちらを保存してください", true); return; }
  const body = Object.assign({ kind, x: q.x, y: q.y, version: S.map.version }, v);
  if (v.to) body.to = { map: v.to.map, place: v.to.place || null, tx: v.to.place ? null : v.to.x, ty: v.to.place ? null : v.to.y, dir: v.to.dir || null };
  status("作っています (確かめて書きます)...");
  try {
    const r = await api("POST", "/api/maps/" + S.map.name + "/quick", body);
    log(title + ": " + r.written.join(", ") + (r.warnings && r.warnings.length ? "\n" + r.warnings.join("\n") : ""));
    const cur = q;
    await openMap(S.map.name);
    S.cursor = cur;
    sideInfo(); wayPanel(); placesPanel(); draw();
    status("作りました (後から別々に直せます)");
  } catch (e) {
    log("作れませんでした: " + e.message, true);
    status("作れませんでした (結果を見てください)", true);
  }
}
