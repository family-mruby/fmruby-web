// RPG Editor, the event screen: the things of the open map's events file
// (people, chests, places to search or step on, and the map's own
// settings), each one's attributes, and its block as commands from the top
// down. The server reads the file with Prism and writes back only the
// objects changed here (tools/rpg_editor/lib/event_script.rb); what the
// screen cannot show stays as a "Ruby" box and goes back as it was.
"use strict";

const EV = {
  data: null,        // what GET /api/events/MAP gave
  objs: [],          // [{index, model, orig, dropped}] (index null: new)
  sel: null,         // index into objs
  dirty: false,
  map: null,
  common: false,     // common.rb is open instead of the map's events
};

const KIND_JA = { person: "人", chest: "宝箱", search: "調べる", step: "踏む", arrive: "着いたとき", music: "音楽",
  outside: "外への道", encounter: "敵が出る", def: "メソッド", ruby: "Ruby のまま" };
const CMD_JA = { say: "言う", say_arg: "台詞 (引数)", talk: "会話 (台詞をまとめて)", if: "もし", choose: "選ぶ", set: "フラグを立てる", clear: "フラグを消す",
  var: "変数", flagset: "フラグに入れる", selfset: "この物の記録に入れる", give: "渡す",
  take: "取る", gold: "お金", join: "仲間に入れる", leave: "立ち去る", battle: "戦う", shop: "店", inn: "宿",
  church: "教会", recover: "回復", warp: "移る", ending: "おしまい", comment: "メモ (#)", blank: "空行", ruby: "Ruby のまま",
  wait: "待つ", balloon: "フキダシ", move: "人を動かす", turn: "向かせる", face_player: "こちらを向く",
  fade_out: "暗くする", fade_in: "明るくする", shake: "揺らす", flash: "光らせる", se: "効果音", bgm: "曲を変える",
  heal: "HP を戻す", hurt: "ダメージ", exp: "経験値", level_up: "レベルを上げる", learn: "呪文を覚える", equip: "装備させる",
  number: "数を入れる", game_over: "ゲームオーバー", save_menu: "セーブの画面", call: "共通のメソッドを呼ぶ" };
const ADD_ORDER = ["say", "say_arg", "talk", "ask", "choose", "if", "set", "clear", "var", "flagset", "selfset", "give", "take", "gold", "battle", "join", "leave",
  "shop", "inn", "church", "recover", "warp", "wait", "balloon", "move", "turn", "face_player", "fade_out", "fade_in",
  "shake", "flash", "se", "bgm", "heal", "hurt", "exp", "level_up", "learn", "equip", "number", "ending", "game_over",
  "save_menu", "call", "comment", "blank", "ruby"];
// The condition terms, in the order the menu shows them (event_script.rb).
const COND_JA = { flag: "フラグ", var: "変数", self: "この物の記録", first: "初めて動いた",
  party: "仲間にいる", size: "仲間の人数", member: "仲間の数値", state: "仲間の状態", equipped: "装備している",
  knows: "呪文を覚えている", has: "持ち物", count: "持ち物の数", money: "お金", facing: "向き", in: "いる地図",
  pos: "立っている所 (x / y)", region: "今いるマスのリージョン", stat: "記録の数", pick: "選んだ持ち物", battle: "戦って勝つ", ask: "はい・いいえ" };
const COMPARED = ["var", "size", "member", "count", "money", "facing", "stat", "pick", "pos", "region"];
const BALLOON_JA = { surprise: "！", question: "？", music: "♪", heart: "♥", anger: "怒", silence: "…", sweat: "汗" };
const OPS = ["==", "!=", ">=", "<=", ">", "<"];
const STAT_JA = { level: "レベル", hp: "HP", max_hp: "最大HP", mp: "MP", max_mp: "最大MP", exp: "経験値",
  next_exp: "次の経験値", power: "攻撃力", armor: "守備力", speed: "素早さ" };
const STATE_JA = { alive: "生きている", asleep: "眠っている", poisoned: "毒" };
const STATS_JA = { steps: "歩数", battles: "戦闘の数", wins: "勝った数", escapes: "逃げた数", play_time: "遊んだ秒数", saves: "セーブの数" };
const DIRS = ["down", "up", "left", "right"];
const VOICE_JA = { high: "高い", low: "低い", soft: "柔らかい", none: "鳴らさない" };

function evSetDirty(on) {
  EV.dirty = on;
  $("dirty").textContent = on ? "* 保存していない変更があります (イベント)" : "";
}
function evChanged() { evSetDirty(true); evWarnings(); evList(); }

// The file the event tab shows: the open map's, or common.rb.
const evWanted = () => (EV.common ? "common" : S.map.name);

async function evOpen(keepSel, selectAt) {
  const map = evWanted();
  const d = await api("GET", "/api/events/" + map);
  const prev = EV.sel !== null && EV.objs[EV.sel] ? EV.objs[EV.sel].index : null;
  EV.data = d;
  EV.map = map;
  EV.objs = d.objects.map((o) => ({ index: o.index, model: o.model, orig: JSON.stringify(o.model), call: o.call, line: o.line }));
  EV.sel = null;
  if (keepSel && prev !== null) EV.sel = EV.objs.findIndex((o) => o.index === prev);
  if (selectAt) EV.sel = EV.objs.findIndex((o) => o.line === selectAt.line);
  if (EV.sel < 0) EV.sel = null;
  evSetDirty(false);
  $("ev-title").textContent = EV.common ? "メソッド (common.rb)" : "物 (" + map + ")";
  $("ev-map-name").textContent = EV.common ? "scenario/events/common.rb (どのイベントからも呼べるメソッド)" : "地図 " + map + " (地図のタブで選ぶ)";
  $("ev-common").textContent = EV.common ? "地図 " + S.map.name + " に戻る" : "common.rb を開く";
  // What can be added: a method in common.rb, the map's things elsewhere.
  Array.from($("ev-add").options).forEach((o) => { if (o.value) o.hidden = EV.common !== (o.value === "def"); });
  $("ev-to-map").disabled = EV.common;
  evDatalists();
  evList();
  evRender();
  evWarnings();
}

function evDatalists() {
  const fill = (id, list) => {
    const dl = $(id);
    dl.innerHTML = "";
    list.forEach((v) => dl.appendChild(el("option", { value: v })));
  };
  fill("ev-flags", EV.data.names.flags);
  fill("ev-people", EV.data.names.people.concat(EV.data.names.members.map((m) => m[0])));
  fill("ev-vars", EV.data.names.vars);
  fill("ev-selfs", EV.data.names.selfs);
}

// ---- the list of things --------------------------------------------------

function objLabel(o) {
  const m = o.model;
  const at = m.x !== undefined && m.x !== null ? " (" + m.x + ", " + m.y + ")" : "";
  switch (m.kind) {
    case "person": return "人 " + m.id + at;
    case "def": return "メソッド " + m.name + (m.params !== null && m.params !== undefined ? "(" + m.params + ")" : "");
    case "chest": return "宝箱" + at + " " + (m.item || (m.gold !== null && m.gold !== undefined ? m.gold + " G" : ""));
    case "music": return "音楽 " + m.name;
    case "outside": return "外への道 → " + plDestText(m);
    case "encounter": return "敵が出る " + (m.area ? "[" + m.area.join(",") + "]" : (m.region ? "" : "(全体)")) + (m.region ? " リージョン" + m.region : "") + " " + m.foes.join(" ");
    case "ruby": return "Ruby のまま: " + (o.call || m.code.split("\n")[0]).slice(0, 30);
    default: return (KIND_JA[m.kind] || m.kind) + at;
  }
}

function evList() {
  const list = $("ev-list");
  list.innerHTML = "";
  const groups = [["この地図の設定", (m) => ["music", "outside", "encounter", "arrive"].includes(m.kind)],
    ["地図の上の物", (m) => ["person", "chest", "search", "step"].includes(m.kind)],
    ["メソッド", (m) => m.kind === "def"],
    ["その他", (m) => !["music", "outside", "encounter", "arrive", "person", "chest", "search", "step", "def"].includes(m.kind)]];
  groups.forEach(([title, test]) => {
    const items = EV.objs.map((o, i) => [o, i]).filter(([o]) => !o.dropped && test(o.model));
    if (!items.length) return;
    list.appendChild(el("div", { className: "uhead" }, title));
    items.forEach(([o, i]) => {
      const changed = o.index === null || JSON.stringify(o.model) !== o.orig;
      const d = el("div", { className: "ev-item" + (i === EV.sel ? " sel" : "") + (changed ? " changed" : "") }, (changed ? "* " : "") + objLabel(o));
      d.onclick = () => { EV.sel = i; evList(); evRender(); };
      list.appendChild(d);
    });
  });
}

// ---- small inputs --------------------------------------------------------

function evNum(v, set, opt) {
  const i = el("input", { type: "number", value: v === null || v === undefined ? "" : v });
  i.className = "num";
  if (opt && opt.min !== undefined) i.min = opt.min;
  i.oninput = () => {
    const n = i.value === "" ? null : parseInt(i.value, 10);
    if (i.value !== "" && isNaN(n)) return;
    set(n);
    evChanged();
  };
  return i;
}
function evText(v, set, list) {
  const i = el("input", { value: v || "" });
  if (list) i.setAttribute("list", list);
  i.oninput = () => { set(i.value); evChanged(); };
  return i;
}
function evSelect(v, options, set, blank) {
  const s = el("select");
  if (blank !== undefined) s.appendChild(el("option", { value: "" }, blank));
  options.forEach((o) => {
    const [val, label] = Array.isArray(o) ? o : [o, o];
    s.appendChild(el("option", { value: val }, label));
  });
  if (v !== null && v !== undefined && !options.some((o) => (Array.isArray(o) ? o[0] : o) === v)) {
    s.appendChild(el("option", { value: v }, v + " (無い)"));
  }
  s.value = v === null || v === undefined ? "" : v;
  s.onchange = () => { set(s.value === "" ? null : s.value); evChanged(); };
  return s;
}
const itemSel = (v, set, blank) => evSelect(v, EV.data.names.items, set, blank);
const monsterSel = (v, set) => evSelect(v, EV.data.names.monsters.map((m) => [m[0], m[0] + " " + m[1]]), set);
const memberSel = (v, set) => evSelect(v, EV.data.names.members.map((m) => [m[0], m[0] + " " + m[1]]), set);
const mapSel = (v, set) => evSelect(v, EV.data.names.maps, set);
const dirSel = (v, set, blank) => evSelect(v, DIRS, set, blank);
const opSel = (v, set, ops) => evSelect(v, ops || OPS, set);
// A member by id, or the leader (null: party.leader).
const whoSel = (v, set) => evSelect(v === undefined ? null : v, EV.data.names.members.map((m) => [m[0], m[0] + " " + m[1]]), set, "先頭の仲間");
const spellSel = (v, set) => evSelect(v, EV.data.names.spells, set);
// A member or everyone (:all).
const memberAllSel = (v, set, all) => evSelect(v, (all ? [["all", "全員 (:all)"]] : []).concat(EV.data.names.members.map((m) => [m[0], m[0] + " " + m[1]])), set);
// A person on the map, or this event's person (null: me).
const actorText = (v, set, player) => {
  const box = el("span");
  const s = evSelect(v === null ? "@me" : "@id", [["@me", "この人 (me)"], ["@id", "id"]].concat(player ? [["@player", "先頭 (:player)"]] : []), (x) => {
    if (x === "@me") set(null); else if (x === "@player") set("player"); else set(EV.data.names.people[0] || "someone");
    evRender();
  });
  if (v === "player" && player) s.value = "@player";
  box.appendChild(s);
  if (v !== null && v !== "player") box.appendChild(evText(v, set, "ev-people"));
  return box;
};
const boolSel = (v, set) => {
  const s = el("select");
  [["true", "true (はい)"], ["false", "false (いいえ)"]].forEach(([a, l]) => s.appendChild(el("option", { value: a }, l)));
  s.value = v ? "true" : "false";
  s.onchange = () => { set(s.value === "true"); evChanged(); };
  return s;
};

// A list of names (shop goods, foes): one select each, add and drop.
function evNameList(list, make, fresh) {
  const box = el("span", { className: "ev-names" });
  const draw = () => {
    box.innerHTML = "";
    list.forEach((v, i) => {
      box.appendChild(make(v, (nv) => { list[i] = nv; }));
      const x = el("button", { className: "mini", title: "外す" }, "×");
      x.onclick = () => { list.splice(i, 1); evChanged(); draw(); };
      box.appendChild(x);
    });
    const a = el("button", { className: "mini", title: "足す" }, "+");
    a.onclick = () => { list.push(fresh()); evChanged(); draw(); };
    box.appendChild(a);
  };
  draw();
  return box;
}

function frow(label, ...nodes) {
  const r = el("div", { className: "frow" });
  r.appendChild(el("label", {}, label));
  nodes.forEach((n) => r.appendChild(n));
  return r;
}

// ---- the attributes ------------------------------------------------------

function evForm() {
  const f = $("ev-form");
  f.innerHTML = "";
  if (EV.sel === null) { f.textContent = "左の一覧か地図で物を選んでください"; return; }
  const o = EV.objs[EV.sel];
  const m = o.model;
  const xy = () => [evNum(m.x, (n) => { m.x = n; }, { min: 0 }), evNum(m.y, (n) => { m.y = n; }, { min: 0 })];
  switch (m.kind) {
    case "person":
      f.appendChild(frow("id", evText(m.id, (v) => { m.id = v; }, "ev-people")));
      f.appendChild(frow("見た目", evSelect(m.look, EV.data.names.looks, (v) => { m.look = v; })));
      f.appendChild(frow("場所", ...xy()));
      f.appendChild(frow("向き", dirSel(m.dir, (v) => { m.dir = v; }, "(書かない: down)")));
      f.appendChild(frow("歩く範囲", evNum(m.walk, (n) => { m.walk = n; }, { min: 0 }), el("span", { className: "hint" }, "空: 書かない (立っている)")));
      f.appendChild(frow("いなくなる", evText(m.gone, (v) => { m.gone = v === "" ? null : v; }, "ev-flags"), el("span", { className: "hint" }, "このフラグが立つと")));
      f.appendChild(frow("現れる", evText(m.appear, (v) => { if (v === "") delete m.appear; else m.appear = v; }, "ev-flags"), el("span", { className: "hint" }, "このフラグが立ってから")));
      f.appendChild(frow("台詞の音", evSelect(m.voice, (EV.data.names.voices || []).concat(["none"]).map((x) => [x, VOICE_JA[x] ? VOICE_JA[x] + " (" + x + ")" : x]),
        (v) => { if (v === null) delete m.voice; else m.voice = v; }, "(書かない: ゲームの設定)")));
      break;
    case "chest":
      f.appendChild(frow("場所", ...xy()));
      f.appendChild(frow("中身", itemSel(m.item, (v) => { m.item = v; }, "(道具なし)")));
      f.appendChild(frow("お金", evNum(m.gold, (n) => { m.gold = n; }, { min: 0 })));
      break;
    case "search": case "step":
      f.appendChild(frow("場所", ...xy()));
      break;
    case "music":
      f.appendChild(frow("曲", evSelect(m.name, EV.data.names.tunes, (v) => { m.name = v; })));
      break;
    case "outside":
      f.appendChild(frow("行き先", destButton(m, "外への道の行き先")));
      f.appendChild(frow("向き", dirSel(m.dir, (v) => { m.dir = v; }, m.place ? "(書かない: 名前の場所の向き)" : "(書かない: down)")));
      f.appendChild(frow("", arriveCheck(m), el("span", { className: "hint" }, "ヌケミチで出た先の、着いたときのイベント")));
      break;
    case "encounter":
      f.appendChild(frow("およそ何歩に1回", evNum(m.every, (n) => { m.every = n; }, { min: 1 })));
      f.appendChild(frow("敵", evNameList(m.foes, monsterSel, () => EV.data.names.monsters[0][0])));
      f.appendChild(frow("最大の数", evNum(m.most, (n) => { m.most = n; }, { min: 1 }), el("span", { className: "hint" }, "空: 書かない (3)")));
      {
        const area = m.area || [null, null, null, null];
        const set = (i) => (n) => {
          area[i] = n;
          m.area = area.every((v) => v === null) ? null : area;
        };
        const pick = el("button", { className: "mini" }, "地図で決める");
        pick.onclick = async () => {
          const r = await plPick({ map: EV.map, area: m.area }, { area: true, title: "敵が出る範囲 (" + EV.map + ")" });
          if (!r) return;
          m.area = r.area;
          evChanged(); evRender();
        };
        f.appendChild(frow("範囲 x0 y0 x1 y1", ...[0, 1, 2, 3].map((i) => evNum(area[i], set(i), { min: 0 })), pick));
      }
      f.appendChild(frow("リージョン", evSelect(m.region ? String(m.region) : "",
        [["", "(書かない: どのマスでも)"]].concat([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [String(n), String(n)])),
        (v) => { m.region = v ? parseInt(v, 10) : null; }),
        el("span", { className: "hint" }, "地図のタブで塗った番号のマスだけで出る (範囲と両方なら両方を満たすマス)")));
      break;
    case "arrive":
      f.appendChild(el("div", { className: "hint" }, "歩いてこの地図に入ったときに動く (イベントや呪文で移ったときは、その warp・outside に「着いたときのイベントを動かす」が付いているときだけ)"));
      break;
    case "def":
      f.appendChild(frow("名前", evText(m.name, (v) => { m.name = v; })));
      f.appendChild(frow("引数", evText(m.params === null || m.params === undefined ? "" : m.params, (v) => { m.params = v === "" ? null : v; }),
        el("span", { className: "hint" }, "例: who, n = 1 (空: 無し)")));
      f.appendChild(el("div", { className: "hint" }, "どのイベントからも名前で呼べる (命令の「共通のメソッドを呼ぶ」、保存の後に選べる)"));
      break;
    case "ruby":
      f.appendChild(el("div", { className: "hint" }, "エディタが形を読めない物です。書いたとおりに残ります。"));
      f.appendChild(rubyArea(m, "code"));
      break;
  }
  const del = el("button", {}, "この物を消す");
  del.onclick = () => {
    if (!confirm(objLabel(o) + " を消しますか (保存で書かれます)")) return;
    if (o.index === null) EV.objs.splice(EV.sel, 1); else o.dropped = true;
    EV.sel = null;
    evChanged(); evList(); evRender();
  };
  f.appendChild(el("div", { className: "frow" })).appendChild(del);
}

function rubyArea(obj, key) {
  const t = el("textarea", { className: "ruby", value: obj[key], spellcheck: false });
  t.rows = Math.min(14, Math.max(2, obj[key].split("\n").length));
  t.oninput = () => { obj[key] = t.value; delete obj.fixed; evChanged(); };
  return t;
}

// ---- the blocks ----------------------------------------------------------

function evRender() {
  evForm();
  const host = $("ev-blocks");
  host.innerHTML = "";
  if (EV.sel === null) { $("ev-body-title").textContent = "中身"; return; }
  const o = EV.objs[EV.sel];
  $("ev-body-title").textContent = "中身: " + objLabel(o);
  if (!Array.isArray(o.model.body)) {
    host.appendChild(el("div", { className: "hint" }, o.model.kind === "ruby" ? "(右の Ruby の箱で直します)" : "この物に中身 (do ... end) はありません"));
    return;
  }
  host.appendChild(blockList(o.model.body));
}

function freshBlock(t) {
  const n = EV.data.names;
  switch (t) {
    case "say": return { t: "say", text: "" };
    case "say_arg": return { t, name: defParams()[0] || "" };
    case "ask": return { t: "if", unless: false, cond: [{ c: "ask", text: "" }], then: [], elifs: [], else: [] };
    case "if": return { t: "if", unless: false, cond: [{ c: "flag", name: n.flags[0] || "flag" }], then: [], elifs: [], else: null };
    case "choose": return { t: "choose", var: "i", text: "", labels: ["はい", "いいえ"], whens: [{ n: 0, body: [] }, { n: 1, body: [] }], else: null, inline: false };
    case "set": case "clear": return { t, name: n.flags[0] || "flag" };
    case "var": return { t, name: n.vars[0] || "count", op: "+=", n: 1 };
    case "flagset": return { t, name: n.flags[0] || "flag", value: true };
    case "selfset": return { t, name: n.selfs[0] || "done", value: true };
    case "give": case "take": return { t, item: n.items[0] };
    case "gold": return { t, n: 0 };
    case "join": {
      // the person whose event this is, when it is a member (the one who joins), else the first member
      const o = EV.sel !== null && EV.objs[EV.sel] ? EV.objs[EV.sel].model : null;
      const self = o && o.kind === "person" && n.members.find((m) => m[0] === o.id);
      return { t, id: (self || n.members[0])[0] };
    }
    case "leave": return { t, id: n.people[0] || "" };
    case "battle": return { t, foes: [n.monsters[0][0]], boss: false };
    case "shop": return { t, items: [n.items[0]] };
    case "inn": return { t, price: 5 };
    case "warp": return { t, map: n.maps[0], x: 0, y: 0, dir: "down" };

    case "wait": return { t, ms: 500 };
    case "shake": return { t, ms: null };
    case "se": return { t, name: n.sounds[0] };
    case "bgm": return { t, name: null };
    case "balloon": return { t, id: null, kind: n.balloons[0] };
    case "move": return { t, id: null, dirs: ["down"] };
    case "turn": return { t, id: null, dir: "down" };
    case "heal": case "hurt": case "exp": return { t, id: "all", n: 10 };
    case "level_up": return { t, id: n.members[0][0] };
    case "learn": return { t, id: n.members[0][0], spell: n.spells[0] };
    case "equip": return { t, id: n.members[0][0], item: n.items[0] };
    case "number": return { t, name: n.vars[0] || "count", text: "", max: 99 };
    case "comment": return { t, text: "# " };
    case "ruby": return { t, code: "" };
    case "call": {
      const md = (n.methods || [])[0];
      return { t, name: md ? md.name : "", args: md ? Array.from({ length: md.least }, () => ({ k: "str", v: "" })) : [], paren: false };
    }
    default: return { t };
  }
}

function addMenu(list, at) {
  const s = el("select", { className: "ev-add" });
  s.appendChild(el("option", { value: "" }, "+ 命令を足す"));
  ADD_ORDER.forEach((t) => {
    if (t === "call" && !(EV.data.names.methods || []).length) return; // common.rb has no method
    if (t === "say_arg" && !defParams().length) return; // only in a def that takes something
    s.appendChild(el("option", { value: t }, t === "ask" ? "はい・いいえ" : CMD_JA[t]));
  });
  s.onchange = () => {
    if (!s.value) return;
    if (s.value === "talk") list.splice(at, 0, { t: "say", text: "1 つ目の台詞" }, { t: "say", text: "2 つ目の台詞" });
    else list.splice(at, 0, freshBlock(s.value));
    evChanged(); evRender();
  };
  return s;
}

function blockList(list) {
  const box = el("div", { className: "ev-list" });
  for (let i = 0; i < list.length; i++) {
    let n = 0;
    while (i + n < list.length && talkable(list[i + n])) n++;
    if (n >= 2) { box.appendChild(talkView(list, i, n)); i += n - 1; } else box.appendChild(blockView(list, i));
  }
  box.appendChild(addMenu(list, list.length));
  return box;
}

// ---- a talk: says one after another, written in one box --------------------
//
// Two or more say blocks in a row are shown as one box, a blank line
// between one say and the next. The model stays the say blocks (the file
// keeps one `say` a line, read back as the same box); a say that is empty
// or holds a blank line itself stays a box of its own.
const TALK_SPLIT = /\n(?:[ \t]*\n)+/;
function talkable(b) {
  return b.t === "say" && b.text !== "" && !TALK_SPLIT.test(b.text) && !/^\n|\n$/.test(b.text);
}

function talkView(list, start, count) {
  let n = count;
  const d = el("div", { className: "blk blk-say blk-talk" });
  const head = el("div", { className: "bhead" });
  const name = el("span", { className: "bname" }, CMD_JA.talk);
  head.appendChild(name);
  const tools = el("span", { className: "btools" });
  const ins = el("button", { className: "mini", title: "この上に足す" }, "+");
  ins.onclick = () => { const s = addMenu(list, start); head.appendChild(s); s.focus(); };
  const del = el("button", { className: "mini", title: "この会話をまとめて消す" }, "×");
  del.onclick = () => { list.splice(start, n); evChanged(); evRender(); };
  tools.appendChild(ins);
  tools.appendChild(del);
  head.appendChild(tools);
  const body = el("div", { className: "bbody wtext" });
  const t = el("textarea", { value: list.slice(start, start + n).map((b) => b.text).join("\n\n") });
  const meter = el("div", { className: "meter" });
  const upd = () => {
    const w = EV.data.window;
    const parts = t.value.split(TALK_SPLIT).filter((x) => x !== "");
    t.rows = Math.max(2, t.value.split("\n").length);
    name.textContent = CMD_JA.talk + " " + parts.length + " 個の say";
    meter.innerHTML = "";
    meter.appendChild(el("div", { className: "hint" }, "空行で台詞 (say) が分かれます。1 つの台詞の中の改行は窓の改行"));
    parts.forEach((p, k) => {
      const lines = p.split("\n");
      const wide = lines.map((l) => textWidth(l)).filter((px) => px > w.text_w);
      if (wide.length || lines.length > w.lines) {
        meter.appendChild(el("div", { className: "error" }, (k + 1) + " 個目: " +
          (wide.length ? "はみ出す行 " + wide.length + " (" + Math.max(...wide) + "/" + w.text_w + " px) " : "") +
          (lines.length > w.lines ? lines.length + " 行 > 窓の " + w.lines + " 行" : "")));
      }
    });
  };
  t.oninput = () => {
    let parts = t.value.split(TALK_SPLIT).map((x) => x.replace(/\n+$/, "").replace(/^\n+/, "")).filter((x) => x !== "");
    if (!parts.length) parts = [""];
    const says = parts.map((x) => ({ t: "say", text: x }));
    list.splice(start, n, ...says);
    n = says.length;
    upd();
    evChanged();
  };
  t.onchange = () => evRender();   // the blocks after it moved: draw them again
  upd();
  body.appendChild(t);
  body.appendChild(meter);
  d.appendChild(head);
  d.appendChild(body);
  return d;
}

function blockView(list, i) {
  const b = list[i];
  const d = el("div", { className: "blk blk-" + b.t });
  const head = el("div", { className: "bhead" });
  const isAsk = b.t === "if" && b.cond.length === 1 && b.cond[0].c === "ask";
  head.appendChild(el("span", { className: "bname" }, isAsk ? "はい・いいえ" : CMD_JA[b.t] || b.t));
  const body = el("div", { className: "bbody" });
  fields(b, head, body);
  const tools = el("span", { className: "btools" });
  [["↑", -1], ["↓", 1]].forEach(([l, dd]) => {
    const x = el("button", { className: "mini" }, l);
    x.onclick = () => {
      const j = i + dd;
      if (j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      evChanged(); evRender();
    };
    tools.appendChild(x);
  });
  const ins = el("button", { className: "mini", title: "この上に足す" }, "+");
  ins.onclick = () => { const s = addMenu(list, i); head.appendChild(s); s.focus(); };
  const del = el("button", { className: "mini", title: "消す" }, "×");
  del.onclick = () => { list.splice(i, 1); evChanged(); evRender(); };
  tools.appendChild(ins);
  tools.appendChild(del);
  head.appendChild(tools);
  d.appendChild(head);
  if (body.childNodes.length) d.appendChild(body);
  return d;
}

// A text the window shows: the lines as the window counts them.
function windowText(obj, key) {
  const box = el("div", { className: "wtext" });
  const t = el("textarea", { value: obj[key] });
  t.rows = Math.max(1, obj[key].split("\n").length);
  const meter = el("div", { className: "meter" });
  const upd = () => {
    const w = EV.data.window;
    const lines = t.value.split("\n");
    meter.innerHTML = "";
    lines.forEach((l, k) => {
      const px = textWidth(l);
      meter.appendChild(el("div", { className: px > w.text_w ? "error" : "" }, (k + 1) + ": " + px + "/" + w.text_w + " px" + (px > w.text_w ? " はみ出す (折り返される)" : "")));
    });
    if (lines.length > w.lines) meter.appendChild(el("div", { className: "error" }, lines.length + " 行 > 窓の " + w.lines + " 行 (始めの行が押し出される)"));
  };
  t.oninput = () => { obj[key] = t.value; t.rows = Math.max(1, t.value.split("\n").length); upd(); evChanged(); };
  upd();
  box.appendChild(t);
  box.appendChild(meter);
  return box;
}

function textWidth(s) {
  const w = EV.data.window;
  let n = 0;
  for (const c of s) {
    const cp = c.codePointAt(0);
    n += cp < 0x80 ? w.half : cp >= 0xff61 && cp <= 0xff9f ? w.kana : w.full;
  }
  return n;
}

// holder: an if or an elsif ({cond: [terms], or: true when joined by ||}).
function condEditor(holder) {
  const terms = holder.cond;
  const box = el("span", { className: "conds" });
  const draw = () => {
    box.innerHTML = "";
    terms.forEach((c, i) => {
      if (i > 0) {
        if (i === 1) {
          const j = evSelect(holder.or ? "or" : "and", [["and", "かつ"], ["or", "または"]], (v) => {
            if (v === "or") holder.or = true; else delete holder.or;
            draw();
          });
          j.className = "and";
          box.appendChild(j);
        } else {
          box.appendChild(el("span", { className: "and" }, holder.or ? "または" : "かつ"));
        }
      }
      if (c.c === "ask") { box.appendChild(windowText(c, "text")); return; }
      const kind = evSelect(c.c, Object.keys(COND_JA).filter((k) => k !== "ask" || terms.length === 1).map((k) => [k, COND_JA[k]]), (v) => {
        const keep = c.not;
        Object.keys(c).forEach((k) => delete c[k]);
        Object.assign(c, condFresh(v));
        if (keep && v !== "ask" && !COMPARED.includes(v)) c.not = true;
        evRender();
      });
      box.appendChild(kind);
      const cmp = () => {
        box.appendChild(opSel(c.op, (v) => { c.op = v; }));
        box.appendChild(evNum(c.n, (n) => { c.n = n; }));
      };
      switch (c.c) {
        case "flag": box.appendChild(evText(c.name, (v) => { c.name = v; }, "ev-flags")); break;
        case "var": box.appendChild(evText(c.name, (v) => { c.name = v; }, "ev-vars")); cmp(); break;
        case "self": box.appendChild(evText(c.name, (v) => { c.name = v; }, "ev-selfs")); break;
        case "first": break;
        case "party": box.appendChild(memberSel(c.member, (v) => { c.member = v; })); break;
        case "size": cmp(); break;
        case "member":
          box.appendChild(whoSel(c.who, (v) => { c.who = v; }));
          box.appendChild(evSelect(c.stat, EV.data.names.member_stats.map((k) => [k, STAT_JA[k] || k]), (v) => { c.stat = v; }));
          cmp();
          break;
        case "state":
          box.appendChild(whoSel(c.who, (v) => { c.who = v; }));
          box.appendChild(evSelect(c.state, EV.data.names.member_states.map((k) => [k, STATE_JA[k] || k]), (v) => { c.state = v; }));
          break;
        case "equipped":
          box.appendChild(whoSel(c.who, (v) => { c.who = v; }));
          box.appendChild(itemSel(c.item, (v) => { c.item = v; }));
          break;
        case "knows":
          box.appendChild(whoSel(c.who, (v) => { c.who = v; }));
          box.appendChild(spellSel(c.spell, (v) => { c.spell = v; }));
          break;
        case "has": box.appendChild(itemSel(c.item, (v) => { c.item = v; })); break;
        case "count": box.appendChild(itemSel(c.item, (v) => { c.item = v; })); cmp(); break;
        case "money": cmp(); break;
        case "facing":
          box.appendChild(opSel(c.op, (v) => { c.op = v; }, ["==", "!="]));
          box.appendChild(dirSel(c.dir, (v) => { c.dir = v; }));
          break;
        case "in": box.appendChild(mapSel(c.map, (v) => { c.map = v; })); break;
        case "region":
          cmp();
          box.appendChild(el("span", { className: "hint" }, "地図のタブで塗った番号 (0: 塗っていない)"));
          break;
        case "pos": {
          box.appendChild(evSelect(c.axis, [["x", "player.x"], ["y", "player.y"]], (v) => { c.axis = v; }));
          cmp();
          const pick = el("button", { className: "mini", title: "地図のマスから数を入れる" }, "地図で");
          pick.onclick = async () => {
            const r = await plPick({ map: EV.map }, { names: false, dir: false, fixedMap: true, title: "player." + c.axis + " と比べる数 (マスを押す)" });
            if (!r) return;
            c.n = c.axis === "x" ? r.x : r.y;
            evChanged(); evRender();
          };
          box.appendChild(pick);
          break;
        }
        case "stat":
          box.appendChild(evSelect(c.name, EV.data.names.stats.map((k) => [k, STATS_JA[k] || k]), (v) => { c.name = v; }));
          cmp();
          break;
        case "pick":
          box.appendChild(windowText(c, "text"));
          box.appendChild(el("span", { className: "hint" }, "で選んだのが"));
          box.appendChild(itemSel(c.item, (v) => { c.item = v; }));
          break;
        case "battle": battleFields(c, box); break;
      }
      if (!COMPARED.includes(c.c)) {
        const not = el("label", { className: "chk" });
        const nb = el("input", { type: "checkbox", checked: !!c.not });
        nb.onchange = () => { if (nb.checked) c.not = true; else delete c.not; evChanged(); };
        not.appendChild(nb);
        not.appendChild(document.createTextNode("でない"));
        box.appendChild(not);
      }
      if (terms.length > 1) {
        const x = el("button", { className: "mini" }, "×");
        x.onclick = () => { terms.splice(i, 1); if (terms.length < 2) delete holder.or; evChanged(); draw(); };
        box.appendChild(x);
      }
    });
    if (!(terms.length === 1 && terms[0].c === "ask")) {
      const a = el("button", { className: "mini", title: "条件を足す" }, holder.or ? "+または" : "+かつ");
      a.onclick = () => { terms.push(condFresh("flag")); evChanged(); draw(); };
      box.appendChild(a);
    }
  };
  draw();
  return box;
}

function condFresh(c) {
  const n = EV.data.names;
  const who = null;
  switch (c) {
    case "flag": return { c, name: n.flags[0] || "flag" };
    case "var": return { c, name: n.vars[0] || "count", op: ">=", n: 1 };
    case "self": return { c, name: n.selfs[0] || "done" };
    case "first": return { c };
    case "party": return { c, member: n.members[0][0] };
    case "size": return { c, op: ">=", n: 2 };
    case "member": return { c, who, stat: "level", op: ">=", n: 1 };
    case "state": return { c, who, state: "poisoned" };
    case "equipped": return { c, who, item: n.items[0] };
    case "knows": return { c, who, spell: n.spells[0] };
    case "has": return { c, item: n.items[0] };
    case "count": return { c, item: n.items[0], op: ">=", n: 1 };
    case "money": return { c, op: ">=", n: 0 };
    case "facing": return { c, op: "==", dir: "up" };
    case "in": return { c, map: n.maps[0] };
    case "pos": return { c, axis: "x", op: ">=", n: 0 };
    case "region": return { c, op: "==", n: 1 };
    case "stat": return { c, name: "steps", op: ">=", n: 0 };
    case "pick": return { c, text: "どれを？", item: n.items[0] };
    case "battle": return { c, foes: [n.monsters[0][0]], boss: false };
    default: return { c: "ask", text: "" };
  }
}

function battleFields(b, into) {
  into.appendChild(evNameList(b.foes, monsterSel, () => EV.data.names.monsters[0][0]));
  const l = el("label", { className: "chk" });
  const c = el("input", { type: "checkbox", checked: !!b.boss });
  c.onchange = () => { b.boss = c.checked; evChanged(); };
  l.appendChild(c);
  l.appendChild(document.createTextNode("ボス (逃げられない)"));
  into.appendChild(l);
}

// arrive: true on a warp / outside: the map's arrive runs there (rd_engine 1.2.0).
function arriveCheck(m) {
  const l = el("label", { className: "chk", title: "arrive: true (rd_engine 1.2.0 から)" });
  const c = el("input", { type: "checkbox", checked: !!m.arrive });
  c.onchange = () => { if (c.checked) m.arrive = true; else delete m.arrive; evChanged(); };
  l.appendChild(c);
  l.appendChild(document.createTextNode("着いたときのイベントを動かす"));
  return l;
}

// A call of a method of common.rb: the method, then one field per value
// (as many as its def takes), each a text, a number, a symbol or true/false.
const ARG_JA = { str: "文字列", int: "数", sym: "シンボル", bool: "true/false" };
function callFields(b, head) {
  const list = EV.data.names.methods || [];
  const md = () => list.find((x) => x.name === b.name);
  head.appendChild(evSelect(b.name, list.map((x) => [x.name, x.name + "(" + x.params + ")"]), (v) => {
    b.name = v;
    const d = md();
    if (d) {
      while (b.args.length < d.least) b.args.push({ k: "str", v: "" });
      if (d.most !== null && b.args.length > d.most) b.args.length = d.most;
    }
    evRender();
  }));
  const pc = el("label", { className: "chk", title: "name(...) と括弧で書く" });
  const c = el("input", { type: "checkbox", checked: !!b.paren });
  c.onchange = () => { b.paren = c.checked; evChanged(); };
  pc.appendChild(c);
  pc.appendChild(document.createTextNode("( )"));
  b.args.forEach((a, i) => {
    const box = el("span", { className: "ev-arg" });
    box.appendChild(evSelect(a.k, Object.keys(ARG_JA).map((k) => [k, ARG_JA[k]]), (k) => {
      a.k = k;
      a.v = k === "int" ? 0 : k === "bool" ? true : k === "sym" ? "name" : "";
      evRender();
    }));
    if (a.k === "int") box.appendChild(evNum(a.v, (n) => { a.v = n; }));
    else if (a.k === "bool") box.appendChild(boolSel(a.v, (v) => { a.v = v; }));
    else if (a.k === "sym") box.appendChild(evText(a.v, (v) => { a.v = v; }));
    else {
      // a text may hold line breaks (say text): a textarea keeps them
      const t = el("textarea", { value: a.v, className: "ev-argtext" });
      t.rows = Math.max(1, String(a.v).split("\n").length);
      t.oninput = () => { a.v = t.value; evChanged(); };
      box.appendChild(t);
    }
    head.appendChild(box);
  });
  const d = md();
  if (d && (d.most === null || b.args.length < d.most)) {
    const add = el("button", { className: "mini", title: "値を足す" }, "+");
    add.onclick = () => { b.args.push({ k: "str", v: "" }); evChanged(); evRender(); };
    head.appendChild(add);
  }
  if (d && b.args.length > d.least) {
    const drop = el("button", { className: "mini", title: "最後の値を外す" }, "−");
    drop.onclick = () => { b.args.pop(); evChanged(); evRender(); };
    head.appendChild(drop);
  }
  head.appendChild(pc);
}

function branch(title, list, extra) {
  const d = el("div", { className: "branch" });
  const h = el("div", { className: "brhead" }, title);
  if (extra) h.appendChild(extra);
  d.appendChild(h);
  d.appendChild(blockList(list));
  return d;
}

// The parameters' names of the def open (common.rb), or [].
function defParams() {
  const o = EV.sel !== null && EV.objs[EV.sel] ? EV.objs[EV.sel].model : null;
  if (!o || o.kind !== "def" || !o.params) return [];
  return o.params.split(",").map((p) => (p.trim().match(/^[a-z_][A-Za-z0-9_]*/) || [""])[0]).filter((p) => p);
}

function fields(b, head, body) {
  switch (b.t) {
    case "say": body.appendChild(windowText(b, "text")); break;
    case "say_arg": {
      const ps = defParams();
      head.appendChild(evSelect(b.name, ps, (v) => { b.name = v || ""; }));
      body.appendChild(el("div", { className: "hint" }, ps.includes(b.name)
        ? "このメソッドを呼ぶときに渡した " + b.name + " を台詞にする"
        : b.name + " はこのメソッドの引数にありません (引数の名前を変えたなら選び直す)"));
      break;
    }
    case "set": case "clear": head.appendChild(evText(b.name, (v) => { b.name = v; }, "ev-flags")); break;
    case "var":
      head.appendChild(evText(b.name, (v) => { b.name = v; }, "ev-vars"));
      head.appendChild(evSelect(b.op, [["=", "= (入れる)"], ["+=", "+= (足す)"], ["-=", "-= (引く)"]], (v) => { b.op = v; }));
      head.appendChild(evNum(b.n, (n) => { b.n = n; }));
      break;
    case "flagset": head.appendChild(evText(b.name, (v) => { b.name = v; }, "ev-flags")); head.appendChild(boolSel(b.value, (v) => { b.value = v; })); break;
    case "selfset": head.appendChild(evText(b.name, (v) => { b.name = v; }, "ev-selfs")); head.appendChild(boolSel(b.value, (v) => { b.value = v; })); break;
    case "give": case "take": head.appendChild(itemSel(b.item, (v) => { b.item = v; })); break;
    case "gold": head.appendChild(evNum(b.n, (n) => { b.n = n; })); head.appendChild(el("span", { className: "hint" }, "負の数で払う")); break;
    case "inn": head.appendChild(evNum(b.price, (n) => { b.price = n; }, { min: 0 })); head.appendChild(el("span", { className: "hint" }, "G / 人")); break;
    case "join": head.appendChild(memberSel(b.id, (v) => { b.id = v; })); break;
    case "leave": head.appendChild(evText(b.id, (v) => { b.id = v; }, "ev-people")); break;
    case "battle": battleFields(b, head); break;
    case "shop": head.appendChild(evNameList(b.items, (v, set) => itemSel(v, set), () => EV.data.names.items[0])); break;
    case "warp":
      head.appendChild(destButton(b, "warp の行き先"));
      head.appendChild(dirSel(b.dir, (v) => { b.dir = v; }, b.place ? "(名前の場所の向き)" : "(書かない)"));
      head.appendChild(arriveCheck(b));
      break;
    case "call": callFields(b, head); break;
    case "wait": head.appendChild(evNum(b.ms, (n) => { b.ms = n; }, { min: 0 })); head.appendChild(el("span", { className: "hint" }, "ms")); break;
    case "shake": head.appendChild(evNum(b.ms, (n) => { b.ms = n; }, { min: 0 })); head.appendChild(el("span", { className: "hint" }, "ms (空: 書かない、400)")); break;
    case "se": head.appendChild(evSelect(b.name, EV.data.names.sounds, (v) => { b.name = v; })); break;
    case "bgm": head.appendChild(evSelect(b.name, EV.data.names.tunes, (v) => { b.name = v; }, "(地図の曲に戻す)")); break;
    case "balloon":
      head.appendChild(actorText(b.id, (v) => { b.id = v; }, true));
      head.appendChild(evSelect(b.kind, EV.data.names.balloons.map((k) => [k, (BALLOON_JA[k] || "") + " " + k]), (v) => { b.kind = v; }));
      break;
    case "move":
      head.appendChild(actorText(b.id, (v) => { b.id = v; }));
      head.appendChild(evNameList(b.dirs, (v, set) => dirSel(v, set), () => "down"));
      break;
    case "turn": head.appendChild(actorText(b.id, (v) => { b.id = v; })); head.appendChild(dirSel(b.dir, (v) => { b.dir = v; })); break;
    case "heal": case "hurt": case "exp":
      head.appendChild(memberAllSel(b.id, (v) => { b.id = v; }, true));
      head.appendChild(evNum(b.n, (n) => { b.n = n; }, { min: 0 }));
      break;
    case "level_up": head.appendChild(memberAllSel(b.id, (v) => { b.id = v; }, true)); break;
    case "learn": head.appendChild(memberAllSel(b.id, (v) => { b.id = v; })); head.appendChild(spellSel(b.spell, (v) => { b.spell = v; })); break;
    case "equip": head.appendChild(memberAllSel(b.id, (v) => { b.id = v; })); head.appendChild(itemSel(b.item, (v) => { b.item = v; })); break;
    case "number":
      head.appendChild(el("span", { className: "hint" }, "変数"));
      head.appendChild(evText(b.name, (v) => { b.name = v; }, "ev-vars"));
      head.appendChild(el("span", { className: "hint" }, "最大"));
      head.appendChild(evNum(b.max, (n) => { b.max = n; }, { min: 0 }));
      body.appendChild(windowText(b, "text"));
      break;
    case "comment": head.appendChild(evText(b.text, (v) => { b.text = v.startsWith("#") ? v : "# " + v; })); break;
    case "ruby": {
      body.appendChild(rubyArea(b, "code"));
      // a form one small change away from a block (lib/near_miss.rb): told, not rewritten
      const h = EV.data.hints && EV.data.hints[b.code];
      if (h) body.appendChild(el("div", { className: "hint ev-nearmiss", title: h.to }, "こう書けばブロックになります: " + h.lines.join(" / ")));
      break;
    }
    case "if": {
      const isAsk = b.cond.length === 1 && b.cond[0].c === "ask";
      if (!isAsk) {
        const u = el("label", { className: "chk" });
        const ub = el("input", { type: "checkbox", checked: !!b.unless });
        ub.onchange = () => { b.unless = ub.checked; if (b.unless) b.elifs = []; evChanged(); evRender(); };
        u.appendChild(ub);
        u.appendChild(document.createTextNode("unless (でなければ)"));
        head.appendChild(u);
      }
      body.appendChild(el("div", { className: "brhead" }, isAsk ? "問い" : "条件")).appendChild(condEditor(b));
      body.appendChild(branch(isAsk ? "はい" : "そうなら", b.then));
      b.elifs.forEach((e, k) => {
        const x = el("button", { className: "mini" }, "×");
        x.onclick = () => { b.elifs.splice(k, 1); evChanged(); evRender(); };
        const d = branch("そうでなく、もし", e.body, x);
        d.insertBefore(condEditor(e), d.childNodes[1]);
        body.appendChild(d);
      });
      if (!b.unless && !isAsk) {
        const a = el("button", { className: "mini" }, "+ そうでなく、もし");
        a.onclick = () => { b.elifs.push({ cond: [condFresh("flag")], body: [] }); evChanged(); evRender(); };
        body.appendChild(a);
      }
      if (b.else === null) {
        const a = el("button", { className: "mini" }, isAsk ? "+ いいえ" : "+ そうでなければ");
        a.onclick = () => { b.else = []; evChanged(); evRender(); };
        body.appendChild(a);
      } else {
        const x = el("button", { className: "mini" }, "×");
        x.onclick = () => { b.else = null; evChanged(); evRender(); };
        body.appendChild(branch(isAsk ? "いいえ" : "そうでなければ", b.else, x));
      }
      break;
    }
    case "choose": {
      body.appendChild(windowText(b, "text"));
      const labels = el("div", { className: "frow" });
      labels.appendChild(el("label", {}, "答え"));
      b.labels.forEach((l, k) => {
        labels.appendChild(evText(l, (v) => { b.labels[k] = v; }));
      });
      const add = el("button", { className: "mini" }, "+");
      add.onclick = () => { b.labels.push("答え"); b.whens.push({ n: b.labels.length - 1, body: [] }); evChanged(); evRender(); };
      labels.appendChild(add);
      if (b.labels.length > 2) {
        const rm = el("button", { className: "mini", title: "最後の答えを外す" }, "−");
        rm.onclick = () => {
          const n = b.labels.length - 1;
          b.labels.pop();
          b.whens = b.whens.filter((w) => w.n !== n);
          evChanged(); evRender();
        };
        labels.appendChild(rm);
      }
      body.appendChild(labels);
      b.whens.forEach((w) => body.appendChild(branch("「" + (b.labels[w.n] !== undefined ? b.labels[w.n] : "?") + "」(" + w.n + ") を選んだら", w.body)));
      const missing = b.labels.map((_, k) => k).filter((k) => !b.whens.some((w) => w.n === k));
      if (b.else === null) {
        const a = el("button", { className: "mini" }, "+ それ以外");
        a.onclick = () => { b.else = []; evChanged(); evRender(); };
        body.appendChild(a);
        missing.forEach((k) => {
          const m = el("button", { className: "mini" }, "+ 「" + b.labels[k] + "」");
          m.onclick = () => { b.whens.push({ n: k, body: [] }); b.whens.sort((p, q) => p.n - q.n); evChanged(); evRender(); };
          body.appendChild(m);
        });
      } else {
        const x = el("button", { className: "mini" }, "×");
        x.onclick = () => { b.else = null; evChanged(); evRender(); };
        body.appendChild(branch("それ以外 (" + missing.map((k) => b.labels[k]).join("・") + ")", b.else, x));
      }
      break;
    }
  }
}

// ---- warnings ------------------------------------------------------------

function eachText(list, fn) {
  (list || []).forEach((b) => {
    if (b.t === "say" || b.t === "choose" || b.t === "number") fn(b.text);
    [b.cond].concat((b.elifs || []).map((e) => e.cond)).forEach((c) => (c || []).forEach((t) => { if (t.c === "ask" || t.c === "pick") fn(t.text); }));
    eachText(b.then, fn); eachText(b.else, fn);
    (b.elifs || []).forEach((e) => eachText(e.body, fn));
    (b.whens || []).forEach((w) => eachText(w.body, fn));
  });
}

function evWarnings() {
  const box = $("ev-warn");
  box.innerHTML = "";
  const w = EV.data.window;
  let n = 0;
  EV.objs.forEach((o, i) => {
    if (o.dropped) return;
    eachText(o.model.body, (s) => {
      const lines = s.split("\n");
      const wide = lines.find((l) => textWidth(l) > w.text_w);
      const why = wide !== undefined ? "幅 " + textWidth(wide) + " px > " + w.text_w : lines.length > w.lines ? lines.length + " 行 > " + w.lines : null;
      if (!why) return;
      n++;
      const d = el("div", { className: "use" }, objLabel(o) + ": " + why + "  「" + s.split("\n")[0] + "…」");
      d.onclick = () => { EV.sel = i; evList(); evRender(); };
      box.appendChild(d);
    });
  });
  $("ev-warn-title").textContent = "はみ出し (" + n + ")  窓 " + w.text_w + " px・" + w.lines + " 行・" + w.font;
  const un = EV.data.unwritten || [];
  const ub = $("ev-unread");
  ub.innerHTML = "";
  const KIND = { flag: "フラグ", var: "変数", self: "記録" };
  un.forEach((r) => {
    ub.appendChild(el("div", { className: "use" }, (KIND[r.kind] || r.kind) + " " + r.name + ": どこでも書かれていない (" +
      r.reads.map((x) => x[0].replace("scenario/events/", "") + ":" + x[1]).join(", ") + ")"));
  });
  // Two people of one id on a map share the event's records: told, not stopped.
  const ids = {};
  EV.objs.forEach((o) => { if (!o.dropped && o.model.kind === "person") ids[o.model.id] = (ids[o.model.id] || 0) + 1; });
  const twice = Object.keys(ids).filter((k) => ids[k] > 1);
  twice.forEach((k) => ub.appendChild(el("div", { className: "use error" },
    "人 " + k + " が " + ids[k] + " 人: 同じ id の人は記録 (me.self・初めて) を分け合う。別の id にする")));
  $("ev-unread-title").textContent = "読まれるだけの名前 (" + un.length + ")" + (twice.length ? "・同じ id の人 (" + twice.length + ")" : "");
}

// ---- add, save -----------------------------------------------------------

// Where warp / outside leads, as a button that opens the small window.
function destButton(m, title) {
  const b = el("button", { className: "mini dest", title: "地図で選ぶ" }, plDestText(m));
  b.onclick = async () => {
    const r = await plPick({ map: m.map, place: m.place, x: m.x, y: m.y, dir: m.dir }, { title, dir: false });
    if (!r) return;
    m.map = r.map;
    if (r.place) { m.place = r.place; delete m.x; delete m.y; } else { delete m.place; m.x = r.x; m.y = r.y; }
    evChanged(); evRender();
  };
  return b;
}

function evAdd(kind) {
  const q = S.cursor || { x: 0, y: 0 };
  const n = EV.data.names;
  const m = {
    person: { kind, id: "someone", look: n.looks[0], x: q.x, y: q.y, dir: "down", walk: null, gone: null, body: [{ t: "say", text: "" }] },
    chest: { kind, x: q.x, y: q.y, item: n.items[0], gold: null },
    search: { kind, x: q.x, y: q.y, body: [{ t: "say", text: "" }] },
    step: { kind, x: q.x, y: q.y, body: [{ t: "say", text: "" }] },
    encounter: { kind, every: 20, foes: [n.monsters[0][0]], most: null, area: null },
    music: { kind, name: n.tunes[0] },
    outside: { kind, map: n.maps[0], x: 0, y: 0, dir: "down" },

    arrive: { kind, body: [] },
    def: { kind, name: "my_method", params: null, body: [{ t: "say", text: "" }] },
  }[kind];
  EV.objs.push({ index: null, model: m, orig: null });
  EV.sel = EV.objs.length - 1;
  evChanged(); evList(); evRender();
}

function evChanges() {
  const out = [];
  EV.objs.forEach((o) => {
    if (o.index === null) out.push({ index: null, model: o.model });
    else if (o.dropped) out.push({ index: o.index, model: null });
    else if (JSON.stringify(o.model) !== o.orig) out.push({ index: o.index, model: o.model });
  });
  return out;
}

async function evSave() {
  if (!EV.data) return false;
  const ids = {};
  EV.objs.forEach((o) => { if (!o.dropped && o.model.kind === "person") ids[o.model.id] = (ids[o.model.id] || 0) + 1; });
  const twice = Object.keys(ids).filter((k) => ids[k] > 1);
  if (twice.length) log("同じ id の人がいます (" + twice.join(", ") + "): 記録 (me.self・初めて) を分け合います。保存はします", true);
  status("確かめて保存しています...");
  try {
    const r = await api("PUT", "/api/events/" + EV.map, { version: EV.data.version, changes: evChanges() });
    log(r.written.length ? "保存: " + r.written.join(", ") + (r.backup ? " (前の版は " + r.backup + ")" : "") : "保存: 変更なし");
    if (r.warnings.length) log("はみ出し " + r.warnings.length + " か所 (書きました):\n" + r.warnings.map((w) => w.label + ": " + w.why).join("\n"));
    if (r.checks && r.checks.length) log("確かめ (書きました、知らせるだけ):\n" + r.checks.join("\n"));
    if (typeof plForget === "function") plForget(EV.map);
    await evOpen(true);
    if (typeof reopenMapIfClean === "function") await reopenMapIfClean();
    if (S.dirty) log("地図のタブに保存していない変更があります。events が変わったので、地図の保存は読み直しを求められます", true);
    status("保存しました");
    return true;
  } catch (e) {
    log("保存できませんでした: " + e.message, true);
    status("保存できませんでした (結果を見てください)", true);
    return false;
  }
}

// Try the selected thing: start on the square below it, facing it.
async function evTry() {
  if (EV.sel === null) { status("物を選んでください", true); return; }
  const m = EV.objs[EV.sel].model;
  if (EV.dirty && !(await evSave())) return;
  if (m.x !== undefined && m.x !== null) {
    S.cursor = m.kind === "step" ? { x: m.x, y: m.y + 1 } : { x: m.x, y: m.y + 1 };
    $("try-dir").value = "up";
  }
  await tryRun();
}

$("ev-add").onchange = () => { const k = $("ev-add").value; $("ev-add").value = ""; if (k) evAdd(k); };
// Rename a flag, a var, a record (me.self) or a named place where it is
// written (POST /api/names/rename/plan, then the list, then the rename).
const NAMES_NOTE = {
  flag: "古いセーブには古い名前が残ります。古いセーブでは、新しい名前のフラグは立っていないところから始まります。",
  var: "古いセーブには古い名前が残ります。古いセーブでは、新しい名前の変数は 0 から始まります。",
  self: "古いセーブには古い名前が残ります。古いセーブでは、新しい名前の記録は空から始まります。",
  method: "common.rb の def と、呼んでいる所を一緒に書き換えます。式で組み立てた呼び方 (send など) は書き換えません。",
  place: "書き換えた後に「焼く」を押してください (焼いた地図が名前の場所を持っています)。",
};
async function evRenameNames() {
  if (EV.dirty || S.dirty) { status("名前を変える前に、今の変更 (地図・イベント) を保存してください", true); return; }
  const names = await api("GET", "/api/names");
  const dlg = $("names-dialog");
  const fill = () => {
    const sel = $("names-from");
    sel.innerHTML = "";
    (names[$("names-kind").value] || []).forEach((n) => {
      const label = $("names-kind").value === "self" ? n.name.replace(/^(\w+):(\d+):(.*)$/, "$3  ($1 の $2 行目の物)") : n.name;
      sel.appendChild(el("option", { value: n.name }, label + (n.uses ? "  [" + n.uses + " か所]" : "")));
    });
  };
  $("names-kind").onchange = fill;
  fill();
  $("names-to").value = "";
  dlg.showModal();
  const go = await new Promise((done) => {
    $("names-next").onclick = () => { dlg.close(); done(true); };
    $("names-cancel").onclick = () => { dlg.close(); done(false); };
  });
  const kind = $("names-kind").value, from = $("names-from").value, to = $("names-to").value.trim();
  if (!go || !from || !to) return;
  let plan;
  try {
    plan = await api("POST", "/api/names/rename/plan", { kind, from, to });
  } catch (err) {
    log("名前を変えられません: " + err.message, true);
    status("名前を変えられません", true);
    return;
  }
  if (!(await renameDialog(from, plan, NAMES_NOTE[kind]))) { status("名前は変えませんでした"); return; }
  try {
    const r = await api("POST", "/api/names/rename", { kind, from, to, version: plan.version });
    log("名前を変えました: " + from + " → " + to + " (" + r.edits + " 行、" + r.written.join(", ") + ")" + (r.backup ? " 前の版は " + r.backup : ""));
    if (typeof plForget === "function") plForget();
    await evOpen(true);
    if (typeof reopenMapIfClean === "function") await reopenMapIfClean();
    status("名前を変えました");
  } catch (err) {
    log("名前を変えられませんでした: " + err.message, true);
    status("名前を変えられませんでした", true);
  }
}
$("ev-guide").onclick = () => window.open("/guide", "rpg_editor_guide");
$("ev-rename").onclick = () => evRenameNames().catch((e) => log(e.message, true));
$("ev-common").onclick = () => {
  if (EV.dirty && !confirm("保存していない変更を捨てて開きますか")) return;
  EV.common = !EV.common;
  evOpen(false).catch((e) => log(e.message, true));
};
$("ev-reload").onclick = () => {
  if (EV.dirty && !confirm("保存していない変更を捨てて読み直しますか")) return;
  evOpen(true).catch((e) => log(e.message, true));
};
$("ev-to-map").onclick = () => {
  const o = EV.sel !== null ? EV.objs[EV.sel].model : null;
  setTab("map").then(() => {
    if (o && o.x !== undefined && o.x !== null) { S.cursor = { x: o.x, y: o.y }; sideInfo(); draw(); }
  });
};
