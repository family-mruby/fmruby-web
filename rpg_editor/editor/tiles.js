// RPG Editor, the tiles and pictures screen: a tile set's lines
// (scenario/src/<set>.tiles) as a table whose squares are picked on the art
// sheet, the people's looks (game.json "looks", cut by tools/bake_gfx.rb),
// the monsters' pictures (monsters.json "pic", "big") and the art files with
// their credits (art/CREDITS.md). No pixels are drawn here.
"use strict";

const TL = {
  part: "tiles",     // tiles | looks | monsters | files
  set: null,
  data: null,        // GET /api/tiles/SET
  rows: [],          // [{line, after, fields, orig, drop, spots, used}] the entries being edited
  kins: [],          // [{line, chars, orig, drop}] (line null: new)
  artAdds: [],       // [{name, path, pitch}] new art lines
  arts: [],          // [{img, pitch, name, url}] the sheets the pictures refer to (the draft's)
  sel: null,         // index into rows
  sheet: 0,          // index into arts: the sheet shown
  zoom: 2,
  into: "spot",      // what a click on the sheet sets: spot | opened
  dirty: false,
  previewT: null,
  previewError: null,
  gfx: null, looks: [], looksDirty: false,
  mon: null, monRows: [], monDirty: false, monSel: 0,
  files: null,
};

const HOW_NAMES = {
  tile: "1 枚 (A+B で重ねる)", vary: "マスごとに替える (A/B/...)", ends: "左端/中/右端 (L/M/R)",
  auto: "隣で形が変わる (Puny の土と水)", blob3: "隣で形が変わる 3x3 (壁の厚さ 1)", forest: "隣で形が変わる 森 (厚さ 2 以上)",
  wall: "隣で形が変わる 4x4 の細い壁 (Puny Dungeon)", kwall: "隣で形が変わる Kenney の壁", kpath: "隣で形が変わる Kenney の道",
  stamp: "W×H の大きな絵 (X,Y,W,H か @prefab)",
};
const WALK_NAMES = { walk: "通れる", block: "通れない", counter: "カウンタ (越しに話せる)", door: "扉", lock: "鍵の扉", chest: "宝箱" };
const tlKey = (f) => [f.char, f.layer, f.how, f.spot, f.on, f.walk].join(" ");

function tlSetDirty() {
  const any = TL.dirty || TL.looksDirty || TL.monDirty;
  $("dirty").textContent = any ? "* 保存していない変更があります (タイルと絵)" : "";
}

// ---- opening ----------------------------------------------------------------

async function tlOpen(set) {
  TL.set = set || TL.set || S.project.tilesets[0];
  const d = await api("GET", "/api/tiles/" + TL.set);
  TL.data = d;
  TL.rows = d.items.filter((x) => x.kind === "entry").map((x) => {
    const f = { char: x.char, layer: x.layer, how: x.how, spot: x.spot, on: x.on, walk: x.walk };
    return { line: x.line, after: null, fields: f, orig: tlKey(f), drop: false, spots: x.spots, used: x.used };
  });
  TL.kins = d.items.filter((x) => x.kind === "kin").map((x) => ({ line: x.line, chars: x.chars, orig: x.chars, drop: false }));
  TL.artAdds = [];
  TL.dirty = false;
  TL.previewError = null;
  await tlLoadArts(d.arts);
  if (TL.sel === null || TL.sel >= TL.rows.length) TL.sel = 0;
  $("tl-set").value = TL.set;
  tlSetDirty();
  tlRender();
}

async function tlLoadArts(arts) {
  TL.arts = await Promise.all(arts.map(async (a) => ({ name: a.name, pitch: a.pitch, url: a.url, img: await loadImage(a.url) })));
  if (TL.sheet >= TL.arts.length) TL.sheet = 0;
}

function tlRender() {
  ["tl-tiles", "tl-looks", "tl-monsters", "tl-files"].forEach((id) => $(id).classList.toggle("hidden", id !== "tl-" + TL.part));
  document.querySelectorAll("#tl-parts button").forEach((b) => b.classList.toggle("active", b.dataset.part === TL.part));
  $("tl-set-label").classList.toggle("hidden", TL.part !== "tiles");
  if (TL.part === "tiles") { tlTable(); tlSheet(); tlForm(); }
}

// ---- the table ----------------------------------------------------------------

function tlDraw(cv, spots, size) {
  const ctx = cv.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, cv.width, cv.height);
  (spots || []).forEach(([a, x, y]) => {
    const art = TL.arts[a];
    if (art) ctx.drawImage(art.img, x * art.pitch, y * art.pitch, 16, 16, 0, 0, size, size);
  });
}

function tlTable() {
  const t = $("tl-grid");
  t.innerHTML = "";
  const head = el("tr");
  ["", "文字", "層", "描き方", "絵の場所", "下", "通れるか", "地図で"].forEach((h) => head.appendChild(el("th", {}, h)));
  t.appendChild(head);
  TL.rows.forEach((r, i) => {
    const f = r.fields;
    const tr = el("tr", { className: (i === TL.sel ? "sel " : "") + (r.drop ? "drop " : "") + (r.line === null ? "new " : tlKey(f) !== r.orig ? "changed " : "") });
    const td = el("td");
    const cv = el("canvas", { width: 32, height: 32, className: "tl-pic" });
    tlDraw(cv, r.spots, 32);
    td.appendChild(cv);
    tr.appendChild(td);
    [f.char, f.layer === "g" ? "地面" : "上", f.how, f.spot, f.on, WALK_NAMES[f.walk.split(":")[0]] + (f.walk.includes(":") ? " " + f.walk.split(":").slice(1).join(":") : "")]
      .forEach((v, k) => tr.appendChild(el("td", { className: k === 0 ? "tl-char" : "" }, v)));
    tr.appendChild(el("td", { className: "num" }, r.line === null ? "新" : String(r.used)));
    tr.onclick = () => { TL.sel = i; tlShowSheetOf(r); tlRender(); };
    t.appendChild(tr);
  });
  $("tl-title").textContent = "タイル " + TL.data.file;
  $("tl-error").textContent = TL.previewError || "";
  // the art lines and the kin lines
  const a = $("tl-arts");
  a.innerHTML = "";
  TL.arts.forEach((art, i) => {
    if (art.name.startsWith("@")) return;
    const b = el("button", { className: "mini" + (i === TL.sheet ? " active" : "") }, (art.name || "(既定)") + " " + art.url.replace("/api/artfile/", ""));
    b.onclick = () => { TL.sheet = i; tlRender(); };
    a.appendChild(b);
  });
  const k = $("tl-kins");
  k.innerHTML = "";
  TL.kins.forEach((kn) => {
    if (kn.drop) return;
    const i = el("input", { value: kn.chars, title: "この文字どうしは形の上で同じ仲間 (kin)" });
    i.onchange = () => { kn.chars = i.value.trim(); tlChanged(); };
    const x = el("button", { className: "mini" }, "消す");
    x.onclick = () => { if (kn.line === null) TL.kins.splice(TL.kins.indexOf(kn), 1); else kn.drop = true; tlChanged(); tlTable(); };
    const line = el("span", { className: "tl-kin" });
    line.append("kin ", i, x);
    k.appendChild(line);
  });
}

// ---- the sheet ----------------------------------------------------------------

// The sheet a row's first picture is on, shown.
function tlShowSheetOf(r) {
  const sp = tlSpotsOf(r.fields.spot)[0];
  if (!sp) return;
  const i = TL.arts.findIndex((a) => a.name === sp.art);
  if (i >= 0) TL.sheet = i;
}

function tlSpotsOf(text) {
  // "[ART:]X,Y[,W,H]" joined by + or / -> [{art, x, y, w, h}]
  return String(text || "").split(/[+/]/).filter((s) => s && !s.startsWith("@")).map((s) => {
    const i = s.indexOf(":");
    const art = i >= 0 ? s.slice(0, i) : "";
    const n = (i >= 0 ? s.slice(i + 1) : s).split(",").map((v) => parseInt(v, 10));
    return { art, x: n[0], y: n[1], w: n[2] || 1, h: n[3] || 1 };
  });
}

function tlSheet() {
  const art = TL.arts[TL.sheet];
  const cv = $("tl-sheet");
  if (!art) { cv.width = cv.height = 0; return; }
  const z = TL.zoom, p = art.pitch;
  cv.width = art.img.width * z;
  cv.height = art.img.height * z;
  const ctx = cv.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#222";
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.drawImage(art.img, 0, 0, cv.width, cv.height);
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  for (let x = 0; x * p < art.img.width; x++) { ctx.beginPath(); ctx.moveTo(x * p * z + 0.5, 0); ctx.lineTo(x * p * z + 0.5, cv.height); ctx.stroke(); }
  for (let y = 0; y * p < art.img.height; y++) { ctx.beginPath(); ctx.moveTo(0, y * p * z + 0.5); ctx.lineTo(cv.width, y * p * z + 0.5); ctx.stroke(); }
  const r = TL.rows[TL.sel];
  if (r) {
    const mark = (list, color) => list.filter((s) => s.art === art.name).forEach((s) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.strokeRect(s.x * p * z + 1, s.y * p * z + 1, s.w * 16 * z - 2 + (s.w - 1) * (p - 16) * z, s.h * 16 * z - 2 + (s.h - 1) * (p - 16) * z);
    });
    const big = { auto: [3, 6], blob3: [3, 3], forest: [5, 3], wall: [4, 4], kwall: [3, 3], kpath: [3, 4] }[r.fields.how];
    const sp = tlSpotsOf(r.fields.spot);
    if (big && sp[0]) mark([{ art: sp[0].art, x: sp[0].x, y: sp[0].y, w: big[0], h: big[1] }], "rgba(255,255,0,0.5)");
    mark(sp, "#ff2a55");
    const opened = r.fields.walk.includes(":") ? tlSpotsOf(r.fields.walk.split(":").slice(1).join(":")) : [];
    mark(opened, "#2aff7f");
  }
  $("tl-sheet-title").textContent = "素材 " + (art.name ? art.name + ": " : "") + art.url.replace("/api/artfile/", "art/") +
    " (" + p + " px ごと)  押す: 置く  Shift+押す: 足す  引く: 大きな絵";
}

function tlSheetSquare(ev) {
  const art = TL.arts[TL.sheet];
  const r = $("tl-sheet").getBoundingClientRect();
  const px = (ev.clientX - r.left) / TL.zoom, py = (ev.clientY - r.top) / TL.zoom;
  return { x: Math.floor(px / art.pitch), y: Math.floor(py / art.pitch) };
}

function tlPick(a, b, add) {
  const r = TL.rows[TL.sel];
  if (!r) return;
  const art = TL.arts[TL.sheet];
  const pre = art.name ? art.name + ":" : "";
  const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), w = Math.abs(a.x - b.x) + 1, h = Math.abs(a.y - b.y) + 1;
  const f = r.fields;
  if (TL.into === "opened") {
    const kind = f.walk.split(":")[0];
    if (!["door", "lock", "chest"].includes(kind)) { status("開いた絵は 扉・鍵の扉・宝箱 にだけ", true); return; }
    f.walk = kind + ":" + pre + x0 + "," + y0;
  } else if (w > 1 || h > 1) {
    f.how = "stamp";
    f.spot = pre + x0 + "," + y0 + "," + w + "," + h;
  } else if (add && f.spot) {
    f.spot += (["vary", "ends"].includes(f.how) ? "/" : "+") + pre + x0 + "," + y0;
  } else {
    f.spot = pre + x0 + "," + y0 + (f.how === "stamp" ? ",1,1" : "");
  }
  tlChanged();
  tlRender();
}

// ---- the form -------------------------------------------------------------------

function tlFreeChars(cur) {
  const taken = new Set(TL.rows.filter((r) => !r.drop).map((r) => r.fields.char));
  return TL.data.chars.filter((ch) => ch === cur || !taken.has(ch));
}

function tlForm() {
  const box = $("tl-form");
  box.innerHTML = "";
  const r = TL.rows[TL.sel];
  if (!r) { box.textContent = "行を選んでください"; return; }
  const f = r.fields;
  const row = (label, ...items) => { const d = el("div", { className: "frow" }); d.appendChild(el("label", {}, label)); items.forEach((x) => d.appendChild(x)); box.appendChild(d); return d; };
  const sel = (vals, v, set, names) => {
    const s = el("select");
    vals.forEach((x) => s.appendChild(el("option", { value: x }, names && names[x] ? x + " " + names[x] : x)));
    s.value = v;
    s.onchange = () => { set(s.value); tlChanged(); tlRender(); };
    return s;
  };
  const big = el("canvas", { width: 64, height: 64, className: "tl-pic big" });
  tlDraw(big, r.spots, 64);
  box.appendChild(big);
  if (r.drop) box.appendChild(el("div", { className: "error" }, "この行は消します (保存で)"));
  row("文字", sel(tlFreeChars(f.char), f.char, (v) => { f.char = v; }), el("span", { className: "hint" }, "地図に書く文字。空いている文字だけ"));
  row("層", sel(["g", "o"], f.layer, (v) => { f.layer = v; if (v === "o" && f.on === "-") f.on = tlGrounds()[0] || "-"; }, { g: "地面", o: "上 (下の地面の上に描く)" }));
  row("描き方", sel(Object.keys(HOW_NAMES), f.how, (v) => { f.how = v; }, HOW_NAMES));
  const spot = el("input", { value: f.spot, className: "wide" });
  spot.onchange = () => { f.spot = spot.value.trim(); tlChanged(); tlRender(); };
  row("絵の場所", spot);
  row("", el("span", { className: "hint" }, "[素材:]X,Y。素材の図で押して入れる。stamp は X,Y,W,H (引いて選ぶ)"));
  row("下", sel(["-"].concat(tlGrounds()), f.on, (v) => { f.on = v; }), el("span", { className: "hint" }, f.layer === "o" ? "この上のタイルの下の地面" : "- か、透けた所の下に描く地面"));
  const kind = f.walk.split(":")[0];
  const rest = f.walk.includes(":") ? f.walk.split(":").slice(1).join(":") : "";
  row("通れるか", sel(Object.keys(WALK_NAMES), kind, (v) => { f.walk = v === "chest" ? "chest:" + (rest || "0,0") : v; }, WALK_NAMES));
  if (["door", "lock", "chest"].includes(kind)) {
    const op = el("input", { value: rest, placeholder: kind === "chest" ? "開いた宝箱の場所 (要る)" : "開いた後の絵 (無ければ空)" });
    op.onchange = () => { f.walk = kind + (op.value.trim() ? ":" + op.value.trim() : ""); tlChanged(); tlRender(); };
    row("開いた絵", op);
  }
  const into = el("select");
  [["spot", "絵の場所"], ["opened", "開いた絵"]].forEach(([v, t]) => into.appendChild(el("option", { value: v }, t)));
  into.value = TL.into;
  into.onchange = () => { TL.into = into.value; };
  row("図で押すと", into);
  box.appendChild(el("div", { className: "hint" }, "使っているマス: " + (r.line === null ? "新しい行" : r.used) + (r.used ? " (地図にあるので消せない)" : "")));
}

function tlGrounds() { return TL.rows.filter((r) => !r.drop && r.fields.layer === "g").map((r) => r.fields.char); }

// ---- changes ----------------------------------------------------------------------

function tlChanged() {
  TL.dirty = true;
  tlSetDirty();
  clearTimeout(TL.previewT);
  TL.previewT = setTimeout(() => tlPreview().catch((e) => log(e.message, true)), 250);
}

// The line a new row goes after: the line of the nearest row above it that is in the file.
function tlAfter(i) {
  for (let k = i - 1; k >= 0; k--) if (TL.rows[k].line !== null) return TL.rows[k].line;
  return null;
}

function tlBody() {
  const changes = [], adds = [];
  TL.rows.forEach((r, i) => {
    if (r.line === null) { if (!r.drop) adds.push({ after: tlAfter(i), fields: r.fields }); }
    else if (r.drop) changes.push({ line: r.line, drop: true });
    else if (tlKey(r.fields) !== r.orig) changes.push({ line: r.line, fields: r.fields });
  });
  TL.kins.forEach((k) => {
    if (k.line === null) { if (!k.drop && k.chars) adds.push({ after: null, kin: k.chars }); }
    else if (k.drop) changes.push({ line: k.line, drop: true });
    else if (k.chars !== k.orig) changes.push({ line: k.line, chars: k.chars });
  });
  TL.artAdds.forEach((a) => adds.unshift({ after: null, art: a }));
  return { version: TL.data.version, changes, adds };
}

async function tlPreview() {
  const d = await api("POST", "/api/tiles/" + TL.set + "/preview", tlBody());
  TL.previewError = d.error;
  if (!d.error) {
    if (d.arts.length !== TL.arts.length || d.arts.some((a, i) => a.url !== TL.arts[i].url)) await tlLoadArts(d.arts);
    const by = {};
    d.palette.forEach((p) => { by[p.char] = p.spots; });
    TL.rows.forEach((r) => { if (!r.drop) r.spots = by[r.fields.char] || []; });
  }
  tlRender();
}

function tlAdd(copy) {
  const cur = TL.rows[TL.sel];
  const free = tlFreeChars(null);
  const f = copy && cur ? Object.assign({}, cur.fields, { char: free[0] })
    : { char: free[0], layer: "g", how: "tile", spot: (TL.arts[TL.sheet] && TL.arts[TL.sheet].name ? TL.arts[TL.sheet].name + ":" : "") + "0,0", on: "-", walk: "walk" };
  const at = TL.sel === null ? TL.rows.length : TL.sel + 1;
  TL.rows.splice(at, 0, { line: null, fields: f, orig: "", drop: false, spots: [], used: 0 });
  TL.sel = at;
  tlChanged();
  tlRender();
}

function tlDel() {
  const r = TL.rows[TL.sel];
  if (!r) return;
  if (r.used) { status(r.fields.char + " は地図で " + r.used + " マス使っているので消せません", true); return; }
  if (r.line === null) { TL.rows.splice(TL.sel, 1); TL.sel = Math.max(0, TL.sel - 1); } else r.drop = !r.drop;
  tlChanged();
  tlRender();
}

async function tlAddArt() {
  const files = (await api("GET", "/api/art")).files;
  const have = new Set(TL.arts.map((a) => a.url.replace("/api/artfile/", "")));
  const cand = files.filter((f) => !have.has(f.path));
  if (!cand.length) { status("art/ にまだ使っていない素材がありません (「素材を足す」で足す)", true); return; }
  const v = await plForm("タイルセットに素材を足す", [
    { key: "path", label: "素材 (art/)", type: "select", options: cand.map((f) => [f.path, f.path + "  " + f.w + "x" + f.h]), value: cand[0].path },
    { key: "name", label: "呼び名", value: "a", hint: "英字。.tiles では 名前:X,Y と書く" },
    { key: "pitch", label: "マスの間隔", type: "number", value: 16, hint: "Kenney は 17、ほかは 16" }], "足す");
  if (!v || !v.path || !v.name) return;
  const pitch = parseInt(v.pitch, 10) || 16;
  TL.artAdds.push({ name: v.name.trim(), path: v.path, pitch });
  tlChanged();
}

async function tlSave() {
  const out = [];
  if (TL.dirty) {
    const r = await api("PUT", "/api/tiles/" + TL.set, tlBody());
    out.push(r.written.length ? "保存: " + r.written.join(", ") + (r.backup ? " (前の版は " + r.backup + ")" : "") : "保存: 変更なし");
    delete S.sets[TL.set];
    if (S.map && S.map.tiles === TL.set && !S.dirty) await openMap(S.map.name);
    await tlOpen(TL.set);
  }
  if (TL.looksDirty) {
    const r = await api("PUT", "/api/gfx/looks", { version: TL.gfx.version, looks: TL.looks });
    out.push(r.written.length ? "保存: " + r.written.join(", ") : "保存: 人の絵は変更なし");
    TL.looksDirty = false;
    await tlLooksOpen();
  }
  if (TL.monDirty) {
    const body = { version: TL.mon.version, monsters: TL.monRows.map((r, i) => ({ orig: i, row: r })) };
    const r = await api("PUT", "/api/db", body);
    out.push(r.written.length ? "保存: " + r.written.join(", ") : "保存: モンスターの絵は変更なし");
    TL.monDirty = false;
    await tlMonOpen();
  }
  tlSetDirty();
  if (out.length) log(out.join("\n") + "\n絵を作り直すには「焼く」");
  status("保存しました。焼くと地図と絵に出ます");
}

// ---- the people (looks) -------------------------------------------------------------

async function tlLooksOpen() {
  TL.gfx = await api("GET", "/api/gfx");
  TL.looks = TL.gfx.looks.map((l) => l.name);
  tlLooks();
}

function tlLooks() {
  const box = $("tl-looks-list");
  box.innerHTML = "";
  const uses = {};
  TL.gfx.looks.forEach((l) => { uses[l.name] = l.used; });
  TL.looks.forEach((n, i) => {
    const d = el("div", { className: "tl-look" });
    const img = el("img", { src: "/api/gfx/look/" + n + ".png", className: "tl-look-img" });
    d.appendChild(el("b", {}, (i + 1) + ". " + n));
    d.appendChild(img);
    d.appendChild(el("span", { className: "hint" }, (uses[n] || []).length ? "使う所: " + uses[n].join(", ") : "使われていない"));
    const up = el("button", { className: "mini" }, "↑");
    up.onclick = () => { if (i > 0) { [TL.looks[i - 1], TL.looks[i]] = [TL.looks[i], TL.looks[i - 1]]; TL.looksDirty = true; tlSetDirty(); tlLooks(); } };
    const del = el("button", { className: "mini", disabled: (uses[n] || []).length > 0 }, "外す");
    del.onclick = () => { TL.looks.splice(i, 1); TL.looksDirty = true; tlSetDirty(); tlLooks(); };
    d.append(up, del);
    box.appendChild(d);
  });
  const add = $("tl-look-add");
  add.innerHTML = "";
  add.appendChild(el("option", { value: "" }, "+ 素材から足す"));
  TL.gfx.sheets.concat(TL.gfx.looks.map((l) => l.name)).filter((n) => !TL.looks.includes(n))
    .forEach((n) => add.appendChild(el("option", { value: n }, n)));
  TL.gfx.not_people.forEach((n) => add.appendChild(el("option", { value: "", disabled: true }, n + " (人の形の素材でない)")));
}

// ---- the monsters' pictures -----------------------------------------------------------

async function tlMonOpen() {
  TL.mon = await api("GET", "/api/db");
  TL.monRows = TL.mon.tables.monsters.rows.map((r) => JSON.parse(JSON.stringify(r)));
  tlMon();
}

function tlMon() {
  const t = $("tl-mon-grid");
  t.innerHTML = "";
  const head = el("tr");
  ["絵", "id", "名前", "絵の素材", "大きい (ボス)"].forEach((h) => head.appendChild(el("th", {}, h)));
  t.appendChild(head);
  TL.monRows.forEach((m, i) => {
    const tr = el("tr", { className: i === TL.monSel ? "sel" : "" });
    const td = el("td");
    td.appendChild(el("img", { src: "/api/art/monsters/" + m.pic + ".png", className: "pic" + (m.big ? " big" : "") }));
    tr.appendChild(td);
    tr.appendChild(el("td", {}, m.id));
    tr.appendChild(el("td", {}, m.name));
    tr.appendChild(el("td", {}, m.pic));
    const cb = el("input", { type: "checkbox", checked: !!m.big });
    cb.onchange = () => { if (cb.checked) m.big = true; else delete m.big; TL.monDirty = true; tlSetDirty(); tlMon(); };
    const c = el("td");
    c.appendChild(cb);
    tr.appendChild(c);
    tr.onclick = (ev) => { if (ev.target !== cb) { TL.monSel = i; tlMon(); } };
    t.appendChild(tr);
  });
  const pics = $("tl-mon-pics");
  pics.innerHTML = "";
  const cur = TL.monRows[TL.monSel];
  $("tl-mon-pick-title").textContent = cur ? cur.name + " (" + cur.id + ") の絵を選ぶ" : "絵";
  TL.mon.pics.forEach((p) => {
    const img = el("img", { src: "/api/art/monsters/" + p + ".png", title: p, className: "pic" + (cur && cur.pic === p ? " cur" : "") });
    img.onclick = () => { if (cur) { cur.pic = p; TL.monDirty = true; tlSetDirty(); tlMon(); } };
    pics.appendChild(img);
  });
}

// ---- the art files and their credits ---------------------------------------------------

async function tlFilesOpen() {
  TL.files = await api("GET", "/api/art");
  const t = $("tl-files-grid");
  t.innerHTML = "";
  const head = el("tr");
  ["ファイル (art/)", "大きさ", "バイト", "CREDITS", "使う所"].forEach((h) => head.appendChild(el("th", {}, h)));
  t.appendChild(head);
  TL.files.files.forEach((f) => {
    const tr = el("tr");
    tr.appendChild(el("td", {}, f.path));
    tr.appendChild(el("td", { className: "num" }, f.w + "x" + f.h));
    tr.appendChild(el("td", { className: "num" }, String(f.bytes)));
    const c = el("td", { className: f.credited ? "" : "error" }, f.credited ? "あり" : "なし ");
    if (!f.credited) {
      const b = el("button", { className: "mini" }, "書く");
      b.onclick = () => { $("tl-af-path").value = f.path; $("tl-af-file").value = ""; };
      c.appendChild(b);
    }
    tr.appendChild(c);
    tr.appendChild(el("td", { className: "hint" }, f.used.slice(0, 3).join(", ") + (f.used.length > 3 ? " ..." : "")));
    t.appendChild(tr);
  });
  const dl = $("tl-af-dirs");
  dl.innerHTML = "";
  TL.files.dirs.forEach((d) => dl.appendChild(el("option", { value: d + "/" })));
}

// One picture or several of one source: the author and the source asked
// once, one row of the credits for them (lib/art.rb art_add).
async function tlAddFile() {
  const chosen = [...$("tl-af-file").files];
  let path = $("tl-af-path").value.trim();
  const body = { asset: $("tl-af-asset").value, author: $("tl-af-author").value, source: $("tl-af-source").value, license: $("tl-af-license").value };
  const b64 = async (file) => {
    const buf = new Uint8Array(await file.arrayBuffer());
    let s = "";
    buf.forEach((b) => { s += String.fromCharCode(b); });
    return btoa(s);
  };
  if (chosen.length > 1) {
    if (path && !path.endsWith("/")) { status("何枚も足すときの置き場は DIR/ (ファイルの名前はそのまま)", true); return; }
    const dir = path || "own/";
    body.files = [];
    for (const f of chosen) body.files.push({ path: dir + f.name, data: await b64(f) });
  } else {
    const file = chosen[0];
    if (file && (!path || path.endsWith("/"))) path = (path || "own/") + file.name;
    body.path = path;
    if (file) body.data = await b64(file);
  }
  const r = await api("POST", "/api/art", body);
  log("素材: " + r.written.join(", "));
  $("tl-af-file").value = "";
  await tlFilesOpen();
}

// ---- wiring ------------------------------------------------------------------------------

async function tlShow() {
  if (!TL.data) {
    const sel = $("tl-set");
    sel.innerHTML = "";
    S.project.tilesets.forEach((s) => sel.appendChild(el("option", { value: s }, s)));
    await tlOpen(S.map ? S.map.tiles : null);
  }
  if (TL.part === "looks" && !TL.gfx) await tlLooksOpen();
  if (TL.part === "monsters" && !TL.mon) await tlMonOpen();
  if (TL.part === "files") await tlFilesOpen();
  tlSetDirty();
  tlRender();
}

document.querySelectorAll("#tl-parts button").forEach((b) => {
  b.onclick = () => { TL.part = b.dataset.part; tlShow().catch((e) => log(e.message, true)); };
});
$("tl-set").onchange = () => {
  if (TL.dirty && !confirm("保存していないタイルの変更を捨てて " + $("tl-set").value + " を開きますか")) { $("tl-set").value = TL.set; return; }
  TL.sel = 0;
  TL.sheet = 0;
  tlOpen($("tl-set").value).catch((e) => log(e.message, true));
};
$("tl-add").onclick = () => tlAdd(false);
$("tl-copy").onclick = () => tlAdd(true);
$("tl-del").onclick = tlDel;
$("tl-add-art").onclick = () => tlAddArt().catch((e) => log(e.message, true));
$("tl-add-kin").onclick = () => { TL.kins.push({ line: null, chars: "", orig: "", drop: false }); TL.dirty = true; tlSetDirty(); tlTable(); };
$("tl-zoom").onchange = () => { TL.zoom = parseInt($("tl-zoom").value, 10); tlSheet(); };
$("tl-reload").onclick = () => {
  if ((TL.dirty || TL.looksDirty || TL.monDirty) && !confirm("保存していない変更を捨てて読み直しますか")) return;
  TL.looksDirty = TL.monDirty = false;
  TL.gfx = TL.mon = null;
  tlOpen(TL.set).then(tlShow).catch((e) => log(e.message, true));
};
$("tl-look-add").onchange = () => {
  const n = $("tl-look-add").value;
  if (n) { TL.looks.push(n); TL.looksDirty = true; tlSetDirty(); tlLooks(); }
};
$("tl-af-add").onclick = () => tlAddFile().catch((e) => log(e.message, true));
(() => {
  const cv = $("tl-sheet");
  let down = null;
  cv.addEventListener("mousedown", (ev) => { down = { q: tlSheetSquare(ev), shift: ev.shiftKey }; });
  window.addEventListener("mouseup", (ev) => {
    if (!down) return;
    const q = ev.target === cv ? tlSheetSquare(ev) : down.q;
    tlPick(down.q, q, down.shift);
    down = null;
  });
})();
