// RPG Editor, the database screen: the game's tables (items, monsters,
// spells and skills, members) as a table and a form for the chosen row.
// The server writes the JSON files back keeping what was not changed, and
// follows the names between them (tools/rpg_editor/lib/database.rb).
"use strict";

const DB = {
  data: null,        // what GET /api/db gave
  rows: {},          // table -> [{orig, row}]
  levels: null,
  table: "items",
  sel: null,         // index into rows[table]
  dirty: false,
};

const TABLE_NAMES = { items: "道具", monsters: "敵", spells: "呪文と特技", members: "仲間" };
const FIELD_NAMES = {
  name: "名前", id: "id", kind: "種類", price: "値段", heal: "回復", cure: "治す", power: "攻撃", armor: "守り",
  who: "使える人", pic: "絵", big: "大きい", hp: "HP", mp: "MP", speed: "速さ", exp: "経験値", gold: "お金",
  acts: "行動数", skills: "特技", level: "覚えるLv", all: "全体", range: "範囲", chance: "確率%", field: "歩いて",
  battle: "戦いで", line: "使うときの文", look: "見た目", equip: "初めの装備", grow: "伸び",
};
const STATS = ["hp", "mp", "power", "armor", "speed"];
const SLOTS = ["weapon", "armor", "shield", "helmet"];

const dbTable = () => DB.data.tables[DB.table];
const dbRows = () => DB.rows[DB.table];
const keyOf = () => dbTable().key;
const memberIds = () => DB.rows.members.map((e) => e.row.id);

function dbSetDirty(on) {
  DB.dirty = on;
  $("dirty").textContent = on ? "* 保存していない変更があります (データベース)" : "";
}

async function dbOpen(keepSel) {
  const d = await api("GET", "/api/db");
  DB.data = d;
  DB.rows = {};
  Object.keys(d.tables).forEach((t) => {
    DB.rows[t] = d.tables[t].rows.map((row, i) => ({ orig: i, row, used: d.tables[t].used[i] }));
  });
  DB.levels = d.levels.slice();
  if (!keepSel) DB.sel = null;
  dbSetDirty(false);
  dbTabs();
  dbRender();
}

function dbTabs() {
  const dl = $("db-spell-names");
  dl.innerHTML = "";
  DB.rows.spells.forEach((e) => { const o = document.createElement("option"); o.value = e.row.name + ":"; dl.appendChild(o); });
  const el = $("db-tables");
  el.innerHTML = "";
  Object.keys(TABLE_NAMES).forEach((t) => {
    const b = document.createElement("button");
    b.textContent = TABLE_NAMES[t] + " (" + DB.rows[t].length + ")";
    b.className = "tool" + (t === DB.table ? " active" : "");
    b.onclick = () => { DB.table = t; DB.sel = null; dbTabs(); dbRender(); };
    el.appendChild(b);
  });
}

// ---- the table -----------------------------------------------------------

function applies(f, row) {
  if (f.kinds && !f.kinds.includes(row.kind)) return false;
  if (f.not_kinds && f.not_kinds.includes(row.kind)) return false;
  if (f.needs && !(f.needs in row)) return false;
  return true;
}

function show(f, v) {
  if (v === undefined || v === null) return "";
  switch (f.type) {
    case "bool": return v ? "✓" : "-";
    case "range": return v[0] + "〜" + v[1];
    case "members": return v.join(" ");
    case "skills": return v.map((s) => s[0] + " " + s[1] + "%").join(", ");
    case "equip": return v.map((x) => x || "-").join(" / ");
    case "grow": return STATS.map((s) => v[s] ? v[s][0] + "-" + v[s][1] : "?").join(" ");
    default: return String(v);
  }
}

function extraKeys(row) {
  const known = dbTable().fields.map((f) => f.key);
  return Object.keys(row).filter((k) => !known.includes(k));
}

function dbRender() {
  const t = dbTable();
  $("db-title").textContent = TABLE_NAMES[DB.table] + "  " + t.file + "  (名前の鍵: " + t.key + ")";
  const tbl = $("db-grid");
  tbl.innerHTML = "";
  const head = document.createElement("tr");
  ["#"].concat(t.fields.map((f) => FIELD_NAMES[f.key] || f.key), ["その他", "使用"]).forEach((h) => {
    const th = document.createElement("th");
    th.textContent = h;
    head.appendChild(th);
  });
  tbl.appendChild(head);
  dbRows().forEach((e, i) => {
    const tr = document.createElement("tr");
    if (i === DB.sel) tr.className = "sel";
    if (e.orig === null) tr.classList.add("new");
    const cells = [String(i + 1)];
    t.fields.forEach((f) => cells.push(show(f, e.row[f.key])));
    cells.push(extraKeys(e.row).map((k) => k + "=" + JSON.stringify(e.row[k])).join(" "));
    cells.push(e.orig === null ? "新" : String(e.used || 0));
    cells.forEach((c, k) => {
      const td = document.createElement("td");
      td.textContent = c;
      const f = t.fields[k - 1];
      if (f && !applies(f, e.row) && e.row[f.key] === undefined) td.className = "na";
      if (f && f.type === "pic" && e.row.pic) {
        const img = document.createElement("img");
        img.src = "/api/art/monsters/" + e.row.pic + ".png";
        img.className = "pic";
        td.prepend(img);
      }
      tr.appendChild(td);
    });
    tr.onclick = () => { DB.sel = i; dbRender(); };
    tbl.appendChild(tr);
  });
  dbForm();
  dbChart();
}

// ---- the form ------------------------------------------------------------

function el(tag, attrs, text) {
  const e = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([k, v]) => { e[k] = v; });
  if (text !== undefined) e.textContent = text;
  return e;
}

function numInput(v, set, width) {
  const i = el("input", { type: "number", min: 0, value: v === undefined || v === null ? "" : v });
  if (width) i.style.width = width;
  i.onchange = () => set(i.value === "" ? undefined : parseInt(i.value, 10));
  return i;
}

function select(values, v, set, blank) {
  const s = el("select");
  if (blank) s.appendChild(el("option", { value: "" }, blank));
  values.forEach((x) => s.appendChild(el("option", { value: x }, x)));
  s.value = v === undefined || v === null ? "" : v;
  s.onchange = () => set(s.value === "" ? undefined : s.value);
  return s;
}

function dbForm() {
  const box = $("db-form");
  box.innerHTML = "";
  const e = dbRows()[DB.sel];
  if (!e) { box.textContent = "行を選んでください"; $("db-uses").innerHTML = ""; return; }
  const row = e.row;
  const change = (k, v, again) => {
    if (v === undefined) delete row[k]; else row[k] = v;
    // A new kind (or a spell becoming a monster's skill): the fields only the
    // old one reads go (a key keeps no price or heal, a skill no level or MP).
    if (k === "kind" || k === "who") dbTable().fields.forEach((f) => { if (f.opt && !applies(f, row)) delete row[f.key]; });
    dbSetDirty(true);
    if (again) dbRender(); else dbRenderRowOnly();
  };
  dbTable().fields.forEach((f) => {
    if (!applies(f, row) && row[f.key] === undefined) return;
    const line = el("div", { className: "frow" });
    line.appendChild(el("label", {}, FIELD_NAMES[f.key] || f.key));
    const v = row[f.key];
    const set = (x) => change(f.key, x, f.key === "kind" || f.key === "who" || f.key === "big");
    switch (f.type) {
      case "name": case "id": {
        const i = el("input", { value: v || "" });
        if (e.orig !== null) {
          i.readOnly = true;
          line.appendChild(i);
          const b = el("button", {}, "名前を変える…");
          b.onclick = () => dbRename(e);
          line.appendChild(b);
        } else {
          i.onchange = () => change(f.key, i.value.trim(), true);
          line.appendChild(i);
        }
        break;
      }
      case "text": {
        const i = el("input", { value: v || "" });
        i.className = "wide";
        i.onchange = () => set(i.value === "" && f.opt ? undefined : i.value);
        line.appendChild(i);
        break;
      }
      case "int": line.appendChild(numInput(v, set)); break;
      case "enum": line.appendChild(select(f.values, v, set, f.opt ? "(なし)" : null)); break;
      case "bool": {
        const c = el("input", { type: "checkbox", checked: v === undefined ? !!f.default : v });
        c.onchange = () => set(c.checked === !!f.default ? undefined : c.checked);
        line.appendChild(c);
        break;
      }
      case "members": {
        memberIds().forEach((id) => {
          const c = el("input", { type: "checkbox", checked: (v || []).includes(id) });
          c.onchange = () => {
            const now = memberIds().filter((m) => m === id ? c.checked : (row.who || []).includes(m));
            set(now.length ? now : undefined);
          };
          const l = el("label", { className: "chk" });
          l.appendChild(c);
          l.appendChild(document.createTextNode(id));
          line.appendChild(l);
        });
        break;
      }
      case "member": line.appendChild(select(memberIds(), v, set, "(敵の特技)")); break;
      case "look": line.appendChild(select(DB.data.looks, v, set)); break;
      case "pic": {
        line.appendChild(select(DB.data.pics, v, set));
        if (v) line.appendChild(el("img", { src: "/api/art/monsters/" + v + ".png", className: "pic big" }));
        break;
      }
      case "range": {
        const r = v ? v.slice() : [0, 0];
        line.appendChild(numInput(r[0], (x) => { r[0] = x || 0; set(r.slice()); }, "4em"));
        line.appendChild(document.createTextNode(" 〜 "));
        line.appendChild(numInput(r[1], (x) => { r[1] = x || 0; set(r.slice()); }, "4em"));
        break;
      }
      case "skills": {
        const i = el("input", { value: (v || []).map((s) => s[0] + ":" + s[1]).join(", "), placeholder: "ヒバナ:30, 噛みつき:20" });
        i.className = "wide";
        i.setAttribute("list", "db-spell-names");
        i.onchange = () => {
          const list = i.value.split(",").map((s) => s.trim()).filter((s) => s).map((s) => {
            const [n, p] = s.split(":");
            return [n.trim(), parseInt(p, 10) || 0];
          });
          set(list.length ? list : undefined);
        };
        line.appendChild(i);
        break;
      }
      case "equip": {
        const eq = (v || [null, null, null, null]).slice();
        SLOTS.forEach((slot, k) => {
          const names = DB.rows.items.filter((x) => x.row.kind === slot).map((x) => x.row.name);
          line.appendChild(select(names, eq[k], (x) => { eq[k] = x === undefined ? null : x; set(eq.slice()); }, "(なし)"));
        });
        break;
      }
      case "grow": {
        const g = JSON.parse(JSON.stringify(v || {}));
        const wrap = el("div", { className: "grow" });
        STATS.forEach((s) => {
          const r = g[s] || [0, 0];
          wrap.appendChild(el("span", {}, s));
          wrap.appendChild(numInput(r[0], (x) => { r[0] = x || 0; g[s] = r; set(JSON.parse(JSON.stringify(g))); }, "3.5em"));
          wrap.appendChild(numInput(r[1], (x) => { r[1] = x || 0; g[s] = r; set(JSON.parse(JSON.stringify(g))); }, "3.5em"));
        });
        line.appendChild(wrap);
        break;
      }
      default: line.appendChild(el("span", {}, JSON.stringify(v)));
    }
    box.appendChild(line);
  });
  extraKeys(row).forEach((k) => {
    const line = el("div", { className: "frow" });
    line.appendChild(el("label", {}, k));
    line.appendChild(el("span", { className: "na" }, JSON.stringify(row[k]) + " (このまま残す)"));
    box.appendChild(line);
  });
  dbUses(e);
}

// Only the table's row changes (the form keeps its focus).
function dbRenderRowOnly() {
  const tr = $("db-grid").rows[DB.sel + 1];
  if (!tr) return;
  const e = dbRows()[DB.sel];
  dbTable().fields.forEach((f, k) => {
    const td = tr.cells[k + 1];
    const img = td.querySelector("img");
    td.textContent = show(f, e.row[f.key]);
    if (img && e.row.pic) { img.src = "/api/art/monsters/" + e.row.pic + ".png"; td.prepend(img); }
  });
  dbChart();
}

const HOW = { ref: "名前で", mention: "文の中 (変えない)", maybe: "同じ綴り (変えない)", dynamic: "組み立て (追えない)" };

async function dbUses(e) {
  const box = $("db-uses");
  box.innerHTML = "";
  if (e.orig === null) { box.textContent = "新しい行 (まだどこからも使われていない)"; return; }
  const name = DB.data.tables[DB.table].rows[e.orig][keyOf()];
  const list = await api("GET", "/api/db/uses?kind=" + dbTable().kind + "&name=" + encodeURIComponent(name));
  if (dbRows()[DB.sel] !== e) return;
  box.appendChild(el("div", { className: "uhead" }, name + " を使っている所: " + list.filter((u) => u.how === "ref").length));
  list.forEach((u) => {
    box.appendChild(el("div", { className: "use " + u.how }, u.file.replace(/^scenario\//, "") + ":" + u.line + "  " + u.where + "  [" + HOW[u.how] + "]"));
  });
}

// ---- rows ----------------------------------------------------------------

const TEMPLATES = {
  items: () => ({ name: "新しい道具", kind: "tool", price: 10, heal: 10 }),
  monsters: () => ({ id: "new_monster", name: "新しい敵", pic: DB.data.pics[0], hp: 10, power: 10, armor: 5, speed: 5, exp: 2, gold: 2 }),
  spells: () => ({ name: "新しい呪文", who: memberIds()[0], level: 1, mp: 2, kind: "heal", range: [10, 15] }),
  members: () => ({ id: "new_member", name: "新しい仲間", look: DB.data.looks[0], hp: 20, mp: 0, power: 5, armor: 5, speed: 5,
    equip: [null, null, null, null], grow: { hp: [2, 4], mp: [0, 0], power: [1, 2], armor: [1, 2], speed: [0, 1] } }),
};

function freeName(base) {
  const k = keyOf();
  const taken = new Set(dbRows().map((e) => e.row[k]));
  let n = base, i = 2;
  while (taken.has(n)) n = base + (k === "id" ? "_" : "") + i++;
  return n;
}

function dbAdd(copy) {
  const cur = dbRows()[DB.sel];
  if (copy && !cur) { status("写す行を選んでください", true); return; }
  const row = copy ? JSON.parse(JSON.stringify(cur.row)) : TEMPLATES[DB.table]();
  row[keyOf()] = freeName(copy ? cur.row[keyOf()] : row[keyOf()]);
  const at = DB.sel === null ? dbRows().length : DB.sel + 1;
  dbRows().splice(at, 0, { orig: null, row, used: 0 });
  DB.sel = at;
  dbSetDirty(true);
  dbTabs();
  dbRender();
}

async function dbDelete() {
  const e = dbRows()[DB.sel];
  if (!e) { status("消す行を選んでください", true); return; }
  if (e.orig !== null) {
    const name = DB.data.tables[DB.table].rows[e.orig][keyOf()];
    const list = await api("GET", "/api/db/uses?kind=" + dbTable().kind + "&name=" + encodeURIComponent(name));
    const used = list.filter((u) => u.how === "ref");
    if (used.length) {
      log(name + " は使われているので消しません:\n" + used.map((u) => "  " + u.file + ":" + u.line + "  " + u.where).join("\n"), true);
      status(name + " は " + used.length + " か所で使われています (結果を見てください)", true);
      return;
    }
  }
  dbRows().splice(DB.sel, 1);
  DB.sel = Math.min(DB.sel, dbRows().length - 1);
  if (DB.sel < 0) DB.sel = null;
  dbSetDirty(true);
  dbTabs();
  dbRender();
}

function dbMove(d) {
  const i = DB.sel, j = i + d;
  if (i === null || j < 0 || j >= dbRows().length) return;
  const r = dbRows();
  [r[i], r[j]] = [r[j], r[i]];
  DB.sel = j;
  dbSetDirty(true);
  dbRender();
}

// ---- save and rename -----------------------------------------------------

async function dbSave() {
  status("確かめて保存しています...");
  const body = { version: DB.data.version, levels: DB.levels };
  Object.keys(DB.rows).forEach((t) => { body[t] = DB.rows[t].map((e) => ({ orig: e.orig, row: e.row })); });
  try {
    const r = await api("PUT", "/api/db", body);
    log(r.written.length ? "保存: " + r.written.join(", ") + (r.backup ? " (前の版は " + r.backup + ")" : "") : "保存: 変更なし");
    if (r.gfx) log("敵の絵・並び・大きさが変わりました。「焼く」で monsters.png / big.png を焼き直してください");
    await dbOpen(true);
    status("保存しました");
    return true;
  } catch (e) {
    log("保存できませんでした: " + e.message, true);
    status("保存できませんでした (結果を見てください)", true);
    return false;
  }
}

async function dbRename(e) {
  if (DB.dirty) { status("名前を変える前に、今の変更を保存してください", true); return; }
  const kind = dbTable().kind, key = keyOf();
  const from = e.row[key];
  const v = await plForm(from + " の名前を変える", [
    { key: "to", label: key === "id" ? "新しい id" : "新しい名前", value: from, hint: key === "id" ? "a-z, 0-9, _" : "" }], "次へ (書き換える所を見る)");
  const to = v && v.to ? String(v.to) : "";
  if (to.trim() === "" || to.trim() === from) return;
  let plan;
  try {
    plan = await api("POST", "/api/db/rename/plan", { kind, from, to: to.trim() });
  } catch (err) {
    log("名前を変えられません: " + err.message, true);
    status("名前を変えられません", true);
    return;
  }
  const NOTE_JA = {
    item: "古いセーブには古い名前が残ります。古いセーブで持っている・装備しているその道具は、「続きから」で無くなります。",
    member: "古いセーブには古い id が残ります。古いセーブのその仲間は、「続きから」で隊にいなくなります (誰も残らなければ、初めの隊になります)。",
  };
  const ok = await renameDialog(from, plan, NOTE_JA[kind]);
  if (!ok) { status("名前は変えませんでした"); return; }
  try {
    const r = await api("POST", "/api/db/rename", { kind, from, to: plan.to, version: plan.version });
    log("名前を変えました: " + from + " → " + plan.to + " (" + r.edits + " 行、" + r.written.join(", ") + ")" + (r.backup ? " 前の版は " + r.backup : ""));
    await dbOpen(true);
    if (typeof reopenMapIfClean === "function") await reopenMapIfClean();
    status("名前を変えました");
  } catch (err) {
    log("名前を変えられませんでした: " + err.message, true);
    status("名前を変えられませんでした", true);
  }
}

// The lines a rename would change (plan: {to, edits, left}), and a note:
// true when the user says go.
async function renameDialog(from, plan, note) {
  const dlg = $("rename-dialog");
  $("rename-title").textContent = from + " → " + plan.to + "  (" + plan.edits.length + " 行を書き換えます)";
  const list = $("rename-list");
  list.innerHTML = "";
  plan.edits.forEach((x) => {
    const d = el("div", { className: "edit" });
    d.appendChild(el("div", { className: "where" }, x.file.replace(/^.*?scenario\//, "scenario/") + ":" + x.line + "  " + x.where));
    d.appendChild(el("div", { className: "before" }, "- " + x.before));
    d.appendChild(el("div", { className: "after" }, "+ " + x.after));
    list.appendChild(d);
  });
  if (plan.left && plan.left.length) {
    list.appendChild(el("div", { className: "uhead" }, "変えない所 (" + plan.left.length + ")"));
    plan.left.forEach((u) => list.appendChild(el("div", { className: "use " + u.how }, u.file + ":" + u.line + "  " + u.where + "  [" + HOW[u.how] + "]")));
  }
  $("rename-notes").innerHTML = "";
  if (note) $("rename-notes").appendChild(el("div", { className: "error" }, note));
  dlg.showModal();
  return new Promise((done) => {
    $("rename-ok").onclick = () => { dlg.close(); done(true); };
    $("rename-cancel").onclick = () => { dlg.close(); done(false); };
  });
}

// ---- the members' growth -------------------------------------------------

// Each strength by level with the growth's least / most / middle (the
// equipment left out), in a small chart each; the experience table beside.
function dbChart() {
  const box = $("db-chart");
  const isMembers = DB.table === "members";
  box.style.display = isMembers ? "" : "none";
  if (!isMembers) return;
  const e = dbRows()[DB.sel] || dbRows()[0];
  $("db-levels").value = DB.levels.join(", ");
  const charts = $("db-charts");
  charts.innerHTML = "";
  if (!e) return;
  const m = e.row, n = DB.levels.length;
  $("db-chart-title").textContent = "伸び: " + (m.name || m.id) + " (Lv1〜" + n + "、装備なし)";
  const series = STATS.map((s) => {
    const base = m[s] || 0, g = (m.grow && m.grow[s]) || [0, 0];
    const at = (lv, k) => base + (lv - 1) * k;
    return { label: s, lo: (lv) => at(lv, g[0]), hi: (lv) => at(lv, g[1]), mid: (lv) => at(lv, (g[0] + g[1]) / 2) };
  });
  series.push({ label: "exp", lo: (lv) => DB.levels[lv - 1], hi: (lv) => DB.levels[lv - 1], mid: (lv) => DB.levels[lv - 1] });
  series.forEach((s) => charts.appendChild(smallChart(s, n)));
  dbLevelTable(series, n);
}

function smallChart(s, n) {
  const W = 200, H = 104, L = 34, R = 6, Tp = 22, B = 16;
  const wrap = el("div", { className: "chart" });
  const c = el("canvas", { width: W, height: H });
  wrap.appendChild(c);
  const max = Math.max(1, s.hi(n));
  const x = (lv) => L + (lv - 1) / Math.max(1, n - 1) * (W - L - R);
  const y = (v) => H - B - v / max * (H - Tp - B);
  const draw = (hover) => {
    const g = c.getContext("2d");
    g.clearRect(0, 0, W, H);
    g.font = "11px monospace";
    g.fillStyle = "#000";
    g.fillText(s.label === "exp" ? "そのLvに要る経験値 (累計)" : s.label, 2, 10);
    g.strokeStyle = "#ddd";
    g.lineWidth = 1;
    g.beginPath(); g.moveTo(L, y(0)); g.lineTo(W - R, y(0)); g.moveTo(L, y(max)); g.lineTo(W - R, y(max)); g.stroke();
    g.fillStyle = "#555";
    g.textAlign = "right";
    g.fillText(String(Math.round(max)), L - 3, y(max) + 4);
    g.fillText("0", L - 3, y(0) + 4);
    g.textAlign = "left";
    g.fillText("Lv1", L, H - 3);
    g.textAlign = "right";
    g.fillText("Lv" + n, W - R, H - 3);
    g.textAlign = "left";
    // the band between least and most, then the middle
    g.fillStyle = "rgba(218, 36, 85, 0.18)";
    g.beginPath();
    for (let lv = 1; lv <= n; lv++) g.lineTo(x(lv), y(s.hi(lv)));
    for (let lv = n; lv >= 1; lv--) g.lineTo(x(lv), y(s.lo(lv)));
    g.fill();
    g.strokeStyle = "#da2455";
    g.lineWidth = 2;
    g.beginPath();
    for (let lv = 1; lv <= n; lv++) g.lineTo(x(lv), y(s.mid(lv)));
    g.stroke();
    if (hover) {
      g.strokeStyle = "#999";
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(x(hover), Tp); g.lineTo(x(hover), H - B); g.stroke();
      g.fillStyle = "#da2455";
      g.beginPath(); g.arc(x(hover), y(s.mid(hover)), 4, 0, 7); g.fill();
    }
  };
  const tip = el("div", { className: "tip" });
  wrap.appendChild(tip);
  c.onmousemove = (ev) => {
    const r = c.getBoundingClientRect();
    const lv = Math.min(n, Math.max(1, Math.round((ev.clientX - r.left - L) / (W - L - R) * (n - 1)) + 1));
    draw(lv);
    const lo = Math.round(s.lo(lv)), hi = Math.round(s.hi(lv));
    tip.textContent = "Lv" + lv + "  " + (lo === hi ? lo : lo + "〜" + hi + " (中 " + Math.round(s.mid(lv)) + ")");
    tip.style.display = "block";
  };
  c.onmouseleave = () => { draw(null); tip.style.display = "none"; };
  draw(null);
  return wrap;
}

function dbLevelTable(series, n) {
  const t = $("db-level-table");
  t.innerHTML = "";
  const head = el("tr");
  ["Lv", "経験値"].concat(STATS).forEach((h) => head.appendChild(el("th", {}, h)));
  t.appendChild(head);
  for (let lv = 1; lv <= n; lv++) {
    const tr = el("tr");
    tr.appendChild(el("td", {}, String(lv)));
    tr.appendChild(el("td", {}, String(DB.levels[lv - 1])));
    series.slice(0, 5).forEach((s) => tr.appendChild(el("td", {}, String(Math.round(s.mid(lv))))));
    t.appendChild(tr);
  }
}

// Open the database tab at a row (table: items, monsters, ...; key: its
// name or id), from another tab.
async function dbJump(table, key) {
  DB.table = table;
  await setTab("db");
  const i = dbRows().findIndex((e) => e.row[keyOf()] === key);
  DB.sel = i >= 0 ? i : null;
  dbTabs();
  dbRender();
  const tr = $("db-grid").querySelector("tr.sel");
  if (tr) tr.scrollIntoView({ block: "center" });
}

// ---- wiring --------------------------------------------------------------

$("db-add").onclick = () => dbAdd(false);
$("db-copy").onclick = () => dbAdd(true);
$("db-del").onclick = () => dbDelete().catch((e) => log(e.message, true));
$("db-up").onclick = () => dbMove(-1);
$("db-down").onclick = () => dbMove(1);
$("db-reload").onclick = () => {
  if (DB.dirty && !confirm("保存していない変更を捨てて読み直しますか")) return;
  dbOpen().catch((e) => log(e.message, true));
};
$("db-levels").onchange = () => {
  const v = $("db-levels").value.split(",").map((s) => parseInt(s.trim(), 10)).filter((x) => !isNaN(x));
  DB.levels = v;
  dbSetDirty(true);
  dbChart();
};
