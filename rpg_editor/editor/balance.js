// RPG Editor, the battle balance screen: the game's battles played many
// times by the game's own engine on the PC (tools/rpg_editor/lib/balance.rb
// and balance_sim.rb), against the party each place is expected to see.
// The expectations are the editor's own (scenario/src/balance.json, not
// installed on the device).
"use strict";

const BL = {
  data: null,        // what GET /api/balance gave
  expect: {},        // key -> expectation (being edited)
  sel: null,         // the place's key
  dirty: false,
  job: null,         // the last run's status
  rows: [],          // its rows, as they came
  poll: null,
  stat: "power",
};

const KIND_NAMES = { encounter: "道中", battle: "戦い" };
const JUDGE_NAMES = { hard: "勝ちにくい", easy: "易しい", ok: "" };
const STAT_NAMES = { hp: "HP", power: "攻撃", armor: "守り", speed: "速さ" };
const SLOT_NAMES = ["武器", "鎧", "盾", "兜"];

const blRegion = (k) => BL.data.regions.find((r) => r.key === k);
const blMonster = (id) => BL.data.monsters.find((m) => m.id === id);
const blMember = (id) => BL.data.members.find((m) => m.id === id);
const pct = (v) => (v === null || v === undefined ? "-" : Math.round(v) + "%");

function blSetDirty(on) {
  BL.dirty = on;
  $("dirty").textContent = on ? "* 保存していない変更があります (戦闘バランスの見込み)" : "";
}

async function blOpen() {
  const d = await api("GET", "/api/balance");
  BL.data = d;
  BL.expect = JSON.parse(JSON.stringify(d.expect));
  if (!BL.sel || !blRegion(BL.sel)) BL.sel = d.regions.length ? d.regions[0].key : null;
  $("bl-policy").innerHTML = "";
  Object.entries(d.policies).forEach(([k, v]) => $("bl-policy").appendChild(el("option", { value: k }, v)));
  $("bl-policy").value = d.policy;
  $("bl-runs").value = d.runs;
  $("bl-seed").value = d.seed;
  $("bl-file").textContent = "見込み: " + d.file;
  d.problems.forEach((p) => log(p, true));
  blSetDirty(false);
  blRender();
  const s = await api("GET", "/api/balance/job");
  if (s.state !== "none") { BL.job = s; BL.rows = s.rows; blProgress(); blRender(); if (s.state === "running") blPoll(); }
}

// The expectation a place is run with (same_as followed).
function blResolve(key, seen) {
  const e = BL.expect[key];
  if (!e) return null;
  if (!e.same_as) return e;
  seen = seen || [];
  if (seen.includes(key)) return null;
  return blResolve(e.same_as, seen.concat([key]));
}

function blPlaceName(r) {
  const e = BL.expect[r.key];
  const note = e && e.note ? e.note : "";
  if (r.kind === "battle") return r.map + " " + r.foes.map((id) => (blMonster(id) || { name: id }).name).join("・") + (r.boss ? " (ボス)" : "");
  return r.map + (note ? " " + note : " " + r.key);
}

function blRender() {
  blPlaces();
  blGroups();
  blForm();
  blChart();
}

// ---- the places ------------------------------------------------------------

function blSummary(key) {
  return BL.job && BL.job.summary ? BL.job.summary.find((s) => s.key === key) : null;
}

function blPlaces() {
  const t = $("bl-places");
  t.innerHTML = "";
  const head = el("tr");
  const sn = BL.job && BL.job.streak >= 2 ? BL.job.streak : 0;
  ["地方", "種類", "Lv", "顔ぶれ", "組", "勝つ", "手数", "残HP", "残MP", "いちばん苦しい組", "見立て"]
    .concat(sn ? ["続けて " + sn + " 戦 (通し)"] : []).forEach((h) => head.appendChild(el("th", {}, h)));
  t.appendChild(head);
  BL.data.regions.forEach((r) => {
    const e = blResolve(r.key);
    const s = blSummary(r.key);
    const tr = el("tr", { className: (r.key === BL.sel ? "sel" : "") + (s && s.judge ? " j-" + s.judge : "") });
    tr.appendChild(el("td", {}, blPlaceName(r) + (BL.expect[r.key] && BL.expect[r.key].same_as ? " (=" + BL.expect[r.key].same_as + ")" : "")));
    tr.appendChild(el("td", {}, r.kind === "battle" && r.boss ? "ボス" : KIND_NAMES[r.kind]));
    tr.appendChild(el("td", {}, e ? String(e.level) : "見込みなし"));
    tr.appendChild(el("td", {}, e ? e.party.map((id) => (blMember(id) || { name: id }).name).join("・") : ""));
    tr.appendChild(el("td", {}, s ? s.groups + (s.complete ? "" : "/" + r.groups.length) : String(r.groups.length)));
    if (s && s.error) {
      const td = el("td", { className: "error" }, s.error);
      td.colSpan = 6;
      tr.appendChild(td);
    } else {
      tr.appendChild(el("td", { className: "num" }, s ? s.win.toFixed(1) + "%" : ""));
      tr.appendChild(el("td", { className: "num" }, s ? String(s.rounds) : ""));
      tr.appendChild(el("td", { className: "num" }, s ? pct(s.hp) : ""));
      tr.appendChild(el("td", { className: "num" }, s ? pct(s.mp) : ""));
      tr.appendChild(el("td", {}, s && s.worst && r.kind === "encounter" ? blIds(s.worst.ids) + " " + s.worst.win + "%" : ""));
    }
    tr.appendChild(el("td", {}, s ? JUDGE_NAMES[s.judge] || "" : ""));
    if (sn) tr.appendChild(blStreakCell(r));
    tr.onclick = () => { BL.sel = r.key; blRender(); };
    t.appendChild(tr);
  });
}

// The run of n battles in a row at r (encounters only): how many got
// through all of them, the battles won on average, the HP left at the end
// and the tools used along the way.
function blStreakCell(r) {
  const x = ((BL.job && BL.job.streaks) || []).find((q) => q.key === r.key);
  if (r.kind !== "encounter") return el("td", {}, "");
  if (!x) return el("td", {}, BL.job.state === "running" ? "…" : "");
  if (x.error) return el("td", { className: "error" }, x.error);
  const used = Object.entries(x.used || {}).map(([n, c]) => n + " " + c).join("・");
  const td = el("td", { className: "num" }, (100 * x.through / x.runs).toFixed(1) + "% 残HP " + (x.hp === null ? "-" : pct(100 * x.hp)));
  td.title = x.runs + " 回のうち " + x.through + " 回が " + x.n + " 戦を勝ち抜いた (平均 " + x.wins + " 勝)。" +
    "戦いの間に回復はなく、上がったレベルはそのまま。道具は袋の分だけ方針どおり使う" + (used ? "\n使った道具 (1 回あたり): " + used : "");
  return td;
}

function blIds(ids) { return ids.map((id) => (blMonster(id) || { name: id }).name).join("・"); }

// ---- the groups of the place chosen ----------------------------------------

function blGroups() {
  const t = $("bl-groups");
  t.innerHTML = "";
  const r = blRegion(BL.sel);
  if (!r) return;
  $("bl-groups-title").textContent = "敵の組: " + blPlaceName(r) +
    (r.kind === "encounter" ? " (1〜" + r.most + " 匹、" + r.foes.length + " 種から)" : "") +
    (BL.job ? "  方針 " + BL.data.policies[BL.job.policy] + "・" + BL.job.runs + " 回・種 " + BL.job.seed : "");
  const head = el("tr");
  ["敵", "出る", "勝つ", "負け", "長引き", "手数", "残HP", "残MP", "倒れた人", "使った道具 (1 戦あたり)", "ms"].forEach((h) => head.appendChild(el("th", {}, h)));
  t.appendChild(head);
  const rows = BL.rows.filter((x) => x.key === r.key);
  const byIds = {};
  rows.forEach((x) => { byIds[x.ids.join(",")] = x; });
  const groups = r.groups.slice().sort((a, b) => {
    const xa = byIds[a.ids.join(",")], xb = byIds[b.ids.join(",")];
    if (xa && xb && !xa.error && !xb.error) return xa.won / xa.runs - xb.won / xb.runs || b.p - a.p;
    return xa ? -1 : xb ? 1 : 0;
  });
  groups.forEach((g) => {
    const x = byIds[g.ids.join(",")];
    const tr = el("tr");
    const names = el("td");
    g.ids.forEach((id, i) => {
      if (i) names.appendChild(document.createTextNode("・"));
      names.appendChild(blLink((blMonster(id) || { name: id }).name, "monsters", id));
    });
    tr.appendChild(names);
    tr.appendChild(el("td", { className: "num" }, (g.p * 100).toFixed(g.p < 0.01 ? 2 : 1) + "%"));
    if (!x) {
      const td = el("td", { className: "hint" }, "まだ回していない");
      td.colSpan = 9;
      tr.appendChild(td);
    } else if (x.error) {
      const td = el("td", { className: "error" }, x.error);
      td.colSpan = 9;
      tr.appendChild(td);
    } else {
      const win = 100 * x.won / x.runs;
      tr.appendChild(el("td", { className: "num" + (win < 90 ? " bad" : "") }, win.toFixed(1) + "%"));
      tr.appendChild(el("td", { className: "num" }, String(x.lost)));
      tr.appendChild(el("td", { className: "num" }, String(x.drawn)));
      tr.appendChild(el("td", { className: "num" }, String(x.rounds)));
      tr.appendChild(el("td", { className: "num" }, x.hp === null ? "-" : pct(100 * x.hp)));
      tr.appendChild(el("td", { className: "num" }, x.mp === null ? "-" : pct(100 * x.mp)));
      tr.appendChild(el("td", { className: "num" }, x.fallen === null ? "-" : String(x.fallen)));
      const used = el("td");
      Object.entries(x.used).forEach(([n, v], i) => {
        if (i) used.appendChild(document.createTextNode(", "));
        used.appendChild(blLink(n, "items", n));
        used.appendChild(document.createTextNode(" " + v));
      });
      tr.appendChild(used);
      tr.appendChild(el("td", { className: "num hint" }, String(x.ms)));
    }
    t.appendChild(tr);
  });
}

// A name that opens its row in the database tab.
function blLink(text, table, key) {
  const a = el("a", { href: "#", className: "dblink", title: "データベースで開く" }, text);
  a.onclick = (ev) => { ev.preventDefault(); ev.stopPropagation(); dbJump(table, key).catch((e) => log(e.message, true)); };
  return a;
}

// ---- the expectation of the place chosen -----------------------------------

function blForm() {
  const box = $("bl-form");
  box.innerHTML = "";
  const r = blRegion(BL.sel);
  if (!r) return;
  $("bl-form-title").textContent = "着いたときの見込み: " + r.key;
  let e = BL.expect[r.key];
  const set = (f) => { f(); blSetDirty(true); blRender(); };
  const row = (label, ...kids) => {
    const d = el("div", { className: "frow" });
    d.appendChild(el("label", {}, label));
    kids.forEach((k) => d.appendChild(k));
    box.appendChild(d);
    return d;
  };
  if (r.line) box.appendChild(el("div", { className: "hint" }, "scenario/events/" + r.map + ".rb:" + r.line));
  if (!e) {
    const mk = el("button", {}, "見込みを作る");
    mk.onclick = () => set(() => { BL.expect[r.key] = { note: "", level: 1, party: BL.data.members.slice(0, 1).map((m) => m.id), bag: {} }; });
    row("", mk);
    const same = blSameSelect(r, null);
    row("ほかと同じ", same);
    return;
  }
  const note = el("input", { className: "wide", value: e.note || "" });
  note.onchange = () => set(() => { e.note = note.value; });
  row("呼び名", note);
  row("ほかと同じ", blSameSelect(r, e.same_as || ""));
  if (e.same_as) {
    box.appendChild(el("div", { className: "hint" }, e.same_as + " の見込みで回す"));
    return;
  }
  const lv = el("input", { type: "number", min: 1, max: BL.data.levels.length, value: e.level });
  lv.onchange = () => set(() => { e.level = Math.max(1, Math.min(BL.data.levels.length, parseInt(lv.value, 10) || 1)); });
  row("Lv", lv);
  const party = el("span");
  BL.data.members.forEach((m) => {
    const c = el("input", { type: "checkbox", checked: e.party.includes(m.id) });
    c.onchange = () => set(() => {
      e.party = BL.data.members.map((x) => x.id).filter((id) => (id === m.id ? c.checked : e.party.includes(id)));
      if (e.equip && !c.checked) delete e.equip[m.id];
    });
    const l = el("label", { className: "chk" });
    l.appendChild(c);
    l.appendChild(document.createTextNode(m.name));
    party.appendChild(l);
  });
  row("顔ぶれ", party);
  box.appendChild(el("div", { className: "uhead" }, "装備 (空けておくと members.json の初めの装備)"));
  e.party.forEach((id) => {
    const m = blMember(id);
    if (!m) return;
    const eq = (e.equip && e.equip[id]) || m.equip || [null, null, null, null];
    const d = row(m.name);
    ["weapon", "armor", "shield", "helmet"].forEach((kind, i) => {
      const s = el("select", { title: SLOT_NAMES[i] });
      s.appendChild(el("option", { value: "" }, "(" + SLOT_NAMES[i] + "なし)"));
      BL.data.items.filter((it) => it.kind === kind && (!it.who || it.who.includes(id) || it.name === eq[i]))
        .forEach((it) => s.appendChild(el("option", { value: it.name }, it.name + " +" + (it.power || it.armor || 0))));
      s.value = eq[i] || "";
      s.onchange = () => set(() => {
        e.equip = e.equip || {};
        const cur = (e.equip[id] || eq).slice();
        cur[i] = s.value || null;
        e.equip[id] = cur;
      });
      d.appendChild(s);
    });
  });
  box.appendChild(el("div", { className: "uhead" }, "袋"));
  const bag = e.bag || {};
  BL.data.items.filter((it) => it.kind === "tool").forEach((it) => {
    const n = el("input", { type: "number", min: 0, max: 99, value: bag[it.name] || 0 });
    n.onchange = () => set(() => {
      e.bag = e.bag || {};
      const v = Math.max(0, Math.min(99, parseInt(n.value, 10) || 0));
      if (v) e.bag[it.name] = v; else delete e.bag[it.name];
    });
    row(it.name, n, el("span", { className: "hint" }, it.heal ? "HP " + it.heal : it.cure ? "毒消し" : ""));
  });
  const run = el("button", {}, "この地方だけ回す");
  run.onclick = () => blRun([r.key]).catch((x) => log(x.message, true));
  const del = el("button", {}, "見込みを消す");
  del.onclick = () => set(() => { delete BL.expect[r.key]; });
  row("", run, del);
}

function blSameSelect(r, cur) {
  const s = el("select");
  s.appendChild(el("option", { value: "" }, cur === null ? "(選ぶ)" : "(自分の見込み)"));
  BL.data.regions.filter((x) => x.key !== r.key && BL.expect[x.key] && !BL.expect[x.key].same_as)
    .forEach((x) => s.appendChild(el("option", { value: x.key }, x.key + " " + (BL.expect[x.key].note || ""))));
  s.value = cur || "";
  s.onchange = () => {
    const e = BL.expect[r.key] || { note: "" };
    if (s.value) BL.expect[r.key] = { note: e.note || "", same_as: s.value };
    else {
      const base = blResolve(e.same_as) || { level: 1, party: [BL.data.members[0].id], bag: {} };
      BL.expect[r.key] = Object.assign(JSON.parse(JSON.stringify(base)), { note: e.note || "" });
    }
    blSetDirty(true);
    blRender();
  };
  return s;
}

// ---- the chart: the members' strength by level, the places' monsters at the expected level

function blChart() {
  const c = $("bl-chart");
  const W = c.width, H = c.height, L = 34, R = 10, Tp = 8, B = 22;
  const g = c.getContext("2d");
  g.clearRect(0, 0, W, H);
  if (!BL.data) return;
  const n = BL.data.levels.length, st = BL.stat;
  const mid = (m, lv) => m[st] + (lv - 1) * ((m.grow && m.grow[st]) ? (m.grow[st][0] + m.grow[st][1]) / 2 : 0);
  const marks = BL.data.regions.map((r) => {
    const e = blResolve(r.key);
    const vals = r.foes.map((id) => (blMonster(id) || {})[st] || 0);
    return e ? { r, lv: e.level, lo: Math.min(...vals), hi: Math.max(...vals), avg: vals.reduce((a, b) => a + b, 0) / vals.length } : null;
  }).filter((x) => x);
  let max = 1;
  BL.data.members.forEach((m) => { max = Math.max(max, mid(m, n)); });
  marks.forEach((k) => { max = Math.max(max, k.hi); });
  const x = (v) => L + v / max * (W - L - R);
  const y = (lv) => Tp + (lv - 1) / Math.max(1, n - 1) * (H - Tp - B);
  g.font = "11px monospace";
  g.strokeStyle = "#eee";
  g.fillStyle = "#555";
  for (let lv = 1; lv <= n; lv++) {
    g.beginPath(); g.moveTo(L, y(lv)); g.lineTo(W - R, y(lv)); g.stroke();
    if (lv === 1 || lv % 5 === 0 || lv === n) { g.textAlign = "right"; g.fillText("Lv" + lv, L - 3, y(lv) + 4); }
  }
  g.textAlign = "left";
  g.fillText("0", L, H - 6);
  g.textAlign = "right";
  g.fillText(STAT_NAMES[st] + " " + Math.round(max), W - R, H - 6);
  const colors = ["#da2455", "#2455da", "#249155", "#b68e00"];
  BL.data.members.forEach((m, i) => {
    g.strokeStyle = colors[i % colors.length];
    g.lineWidth = 2;
    g.beginPath();
    for (let lv = 1; lv <= n; lv++) g.lineTo(x(mid(m, lv)), y(lv));
    g.stroke();
    g.fillStyle = g.strokeStyle;
    g.textAlign = "left";
    g.fillText(m.name, Math.min(W - R - 30, x(mid(m, n)) + 3), y(n) - 2 - 11 * i);
  });
  marks.forEach((k) => {
    const yy = y(k.lv) + (k.r.kind === "battle" ? 4 : -4);
    const sel = k.r.key === BL.sel;
    g.strokeStyle = sel ? "#000" : "#888";
    g.lineWidth = sel ? 3 : 1.5;
    g.beginPath(); g.moveTo(x(k.lo), yy); g.lineTo(x(k.hi), yy); g.stroke();
    g.fillStyle = sel ? "#000" : "#666";
    g.beginPath();
    if (k.r.kind === "battle") { const cx = x(k.avg); g.moveTo(cx, yy - 5); g.lineTo(cx + 5, yy); g.lineTo(cx, yy + 5); g.lineTo(cx - 5, yy); }
    else g.arc(x(k.avg), yy, 3, 0, 7);
    g.fill();
    g.textAlign = "left";
    g.fillText(k.r.key.replace(/:battle:/, " "), x(k.hi) + 4, yy + 4);
  });
  BL.chartMarks = marks.map((k) => ({ key: k.r.key, x0: x(k.lo) - 6, x1: x(k.hi) + 6, y: y(k.lv) + (k.r.kind === "battle" ? 4 : -4) }));
}

// ---- runs ------------------------------------------------------------------

function blParams() {
  return { policy: $("bl-policy").value, runs: parseInt($("bl-runs").value, 10) || 100, seed: parseInt($("bl-seed").value, 10) || 0,
           streak: parseInt($("bl-streak").value, 10) || 0 };
}

async function blRun(keys) {
  const s = await api("POST", "/api/balance/run", Object.assign(blParams(), { expect: BL.expect, keys: keys || [] }));
  BL.job = s;
  BL.rows = [];
  log("戦闘バランス: 回し始めた (" + BL.data.policies[s.policy] + "、1 組 " + s.runs + " 回、種 " + s.seed +
      (s.streak >= 2 ? "、続けて " + s.streak + " 戦" : "") + ")");
  blProgress();
  blRender();
  blPoll();
}

function blPoll() {
  clearTimeout(BL.poll);
  BL.poll = setTimeout(async () => {
    try {
      const s = await api("GET", "/api/balance/job?from=" + BL.rows.length);
      BL.rows = BL.rows.concat(s.rows);
      BL.job = s;
      blProgress();
      if (activeTab === "balance") { blPlaces(); blGroups(); }
      if (s.state === "running") blPoll();
      else log("戦闘バランス: " + (s.state === "done" ? "終わった" : s.state === "stopped" ? "止めた" : "失敗: " + s.error) +
               " (" + s.done + "/" + s.total + " 組、" + s.seconds + " 秒)", s.state === "error");
    } catch (e) { log(e.message, true); }
  }, 300);
}

function blProgress() {
  const s = BL.job;
  const p = $("bl-progress");
  p.max = (s && s.total) || 1;
  p.value = (s && s.done) || 0;
  const words = { running: "回している", done: "終わった", stopped: "止めた", error: "失敗" };
  $("bl-state").textContent = s ? (words[s.state] || s.state) + " " + s.done + "/" + (s.total || "?") + " 組 " + s.seconds + " 秒" : "";
  $("bl-stop").disabled = !s || s.state !== "running";
}

async function blSave() {
  const r = await api("PUT", "/api/balance", Object.assign(blParams(), { version: BL.data.version, expect: BL.expect }));
  BL.data.version = r.version;
  blSetDirty(false);
  log(r.written.length ? "保存: " + r.written.join(", ") : "保存: 変更なし");
}

// ---- wiring ----------------------------------------------------------------

$("bl-run").onclick = () => blRun([]).catch((e) => log(e.message, true));
$("bl-stop").onclick = () => api("POST", "/api/balance/stop").then((s) => { BL.job = s; blProgress(); }).catch((e) => log(e.message, true));
$("bl-reload").onclick = () => {
  if (BL.dirty && !confirm("保存していない変更を捨てて読み直しますか")) return;
  blOpen().catch((e) => log(e.message, true));
};
["bl-policy", "bl-runs", "bl-seed"].forEach((id) => { $(id).onchange = () => blSetDirty(true); });
$("bl-stat").onchange = () => { BL.stat = $("bl-stat").value; blChart(); };
$("bl-chart").onclick = (ev) => {
  const r = $("bl-chart").getBoundingClientRect();
  const px = (ev.clientX - r.left) * $("bl-chart").width / r.width, py = (ev.clientY - r.top) * $("bl-chart").height / r.height;
  const hit = (BL.chartMarks || []).find((k) => px >= k.x0 && px <= k.x1 && Math.abs(py - k.y) <= 5);
  if (hit) { BL.sel = hit.key; blRender(); }
};
