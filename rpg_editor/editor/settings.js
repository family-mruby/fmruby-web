// RPG Editor, the game's settings: scenario/game.json (the title, the
// opening, the credits, where the game starts, the first party, the tile sets
// and the maps) and the keys of <app_id>.app.toml the store shows. The
// server writes back only what changed (tools/rpg_editor/lib/settings.rb).
"use strict";

const GS = {
  data: null,        // GET /api/settings
  game: null,        // game.json being edited
  toml: null,        // the store's keys being edited
  gameDirty: false,
  tomlDirty: false,
};

function gsSetDirty() {
  const on = GS.gameDirty || GS.tomlDirty;
  $("dirty").textContent = on ? "* 保存していない変更があります (ゲームの設定)" : "";
}

async function gsOpen() {
  const d = await api("GET", "/api/settings");
  GS.data = d;
  GS.game = JSON.parse(JSON.stringify(d.game));
  GS.toml = JSON.parse(JSON.stringify(d.toml));
  GS.gameDirty = GS.tomlDirty = false;
  gsSetDirty();
  gsRender();
  await gsMusic();
}

// ---- the tunes (lib/music.rb): written at once, not with the save ----------

const SCENE_JA = { title: "タイトル", battle: "戦闘", boss: "ボス", win: "勝ったとき", level: "レベルが上がったとき", inn: "宿屋", ending: "エンディング" };

async function gsMusic() {
  const mu = await api("GET", "/api/music");
  GS.music = mu;
  const box = $("gs-music");
  box.innerHTML = "";
  const done = async (r, what) => {
    log(what + ": " + (r.written || []).join(", ") + (r.removed && r.removed.length ? " (消した: " + r.removed.join(", ") + ")" : "") +
        (r.backup ? " 前の版は " + r.backup : ""));
    status(what);
    await gsMusic();
  };
  const fail = (e) => { log("音楽: " + e.message, true); status("音楽を変えられませんでした", true); };
  box.appendChild(el("div", { className: "hint" }, "ここでの変更はすぐ書きます (保存のボタンは要りません)。試し聞きはありません。"));
  box.appendChild(el("div", { className: "uhead" }, "地図の曲 (イベントのファイルの music)"));
  mu.maps.forEach((m) => {
    const s = gsSelect([""].concat(mu.tunes), m.music || "", async (v) => {
      if (typeof EV !== "undefined" && EV.dirty && EV.map === m.map) { status("イベントのタブに " + m.map + " の保存していない変更があります", true); s.value = m.music || ""; return; }
      try { await done(await api("PUT", "/api/music/map", { map: m.map, name: v, version: mu.version }), m.map + " の曲を " + (v || "なし") + " に"); } catch (e) { fail(e); }
    }, (x) => x || "(なし)");
    gsRow(box, m.map, s);
  });
  box.appendChild(el("div", { className: "uhead" }, "場面の曲 (エンジンが名前で鳴らす。選ぶとその名前に写す)"));
  mu.scenes.forEach((sc) => {
    const s = gsSelect([""].concat(mu.tunes.filter((t) => t !== sc.name)), "", () => {}, (x) => x || "(写す曲を選ぶ)");
    const b = el("button", { className: "mini" }, "写す");
    b.onclick = async () => {
      if (!s.value) return;
      if (sc.present && !confirm(sc.name + ".fmsq を " + s.value + " で置き換えますか (前の曲は backup に残ります)")) return;
      try { await done(await api("POST", "/api/music/copy", { game: "", tune: s.value, to: sc.name, version: mu.version }), (SCENE_JA[sc.name] || sc.name) + " の曲を " + s.value + " に"); } catch (e) { fail(e); }
    };
    gsRow(box, (SCENE_JA[sc.name] || sc.name) + " (" + sc.name + ")", el("span", { className: sc.present ? "" : "error" }, sc.present ? "あり" : "無い (鳴らない)"), s, b);
  });
  box.appendChild(el("div", { className: "uhead" }, "ほかのゲームの曲を写す"));
  if (!mu.games.length) { box.appendChild(el("div", { className: "hint" }, "曲のあるゲームが隣にありません")); return; }
  const g = gsSelect(mu.games.map((x) => x.id), mu.games[0].id, () => fillTunes());
  const t = el("select");
  const to = el("input", { className: "", size: 12 });
  const fillTunes = () => {
    t.innerHTML = "";
    mu.games.find((x) => x.id === g.value).tunes.forEach((x) => t.appendChild(el("option", { value: x }, x)));
    to.value = t.value;
  };
  t.onchange = () => { to.value = t.value; };
  fillTunes();
  const b = el("button", { className: "mini" }, "写す");
  b.onclick = async () => {
    const name = to.value.trim();
    if (!name) return;
    if (mu.tunes.includes(name) && !confirm(name + ".fmsq はもうあります。置き換えますか (前の曲は backup に残ります)")) return;
    try { await done(await api("POST", "/api/music/copy", { game: g.value, tune: t.value, to: name, version: mu.version }), g.value + " の " + t.value + " を " + name + " として写しました"); } catch (e) { fail(e); }
  };
  gsRow(box, "ゲーム・曲", g, t);
  gsRow(box, "ここでの名前", to, b, el("span", { className: "hint" }, "場面の名前 (battle など) にすると、その場面で鳴る"));
}

const gsG = () => { GS.gameDirty = true; gsSetDirty(); gsWarn(); };
const gsT = () => { GS.tomlDirty = true; gsSetDirty(); };

function gsRow(box, label, ...items) {
  const d = el("div", { className: "frow" });
  d.appendChild(el("label", {}, label));
  items.forEach((x) => d.appendChild(x));
  box.appendChild(d);
  return d;
}

function gsInput(v, set, cls) {
  const i = el("input", { value: v === null || v === undefined ? "" : v, className: cls || "wide" });
  i.oninput = () => set(i.value);
  return i;
}

function gsSelect(vals, v, set, names) {
  const s = el("select");
  vals.forEach((x) => s.appendChild(el("option", { value: x }, names ? names(x) : x)));
  s.value = v;
  s.onchange = () => set(s.value);
  return s;
}

// The width the engine gives a line (the 12 px face: a full-width character 12 px, ASCII and half-width kana 6).
function gsWidth(s, size, scale) {
  size = size || 12;
  let w = 0;
  for (const c of String(s || "")) { const o = c.codePointAt(0); w += o < 0x80 || (o >= 0xff61 && o <= 0xff9f) ? size / 2 : size; }
  return w * (scale || 1);
}

function gsWarnings() {
  const s = GS.data.screen, g = GS.game, out = [];
  if (gsWidth(g.title, 16, 2) > s.w) out.push(["題名", g.title, gsWidth(g.title, 16, 2) + " px > " + s.w + " px"]);
  (g.opening || []).forEach((page, i) => {
    if (page.length > s.lines) out.push(["オープニング " + (i + 1), page.join(" / "), page.length + " 行 > " + s.lines + " 行"]);
    page.forEach((l) => { if (gsWidth(l) > s.w) out.push(["オープニング " + (i + 1), l, gsWidth(l) + " px > " + s.w + " px"]); });
  });
  (g.credits || []).forEach((l, i) => { if (gsWidth(l) > s.w) out.push(["スタッフ " + (i + 1) + " 行目", l, gsWidth(l) + " px > " + s.w + " px"]); });
  return out;
}

function gsWarn() {
  const w = gsWarnings();
  const box = $("gs-warn");
  box.innerHTML = "";
  $("gs-warn-title").textContent = "はみ出し (" + GS.data.screen.w + "x" + GS.data.screen.h + "、1 行 " + GS.data.screen.line + " px、" + GS.data.screen.lines + " 行まで): " + w.length;
  if (!w.length) box.appendChild(el("div", { className: "hint" }, "題名・オープニング・スタッフはどれも画面に収まります"));
  w.forEach(([where, text, why]) => box.appendChild(el("div", { className: "error" }, where + ": 「" + text + "」 " + why)));
}

// A list of names kept in order (each with up and remove buttons), and a select to add one.
function gsList(box, list, all, onChange, removable) {
  const wrap = el("div", { className: "gs-list" });
  list.forEach((n, i) => {
    const it = el("span", { className: "gs-item" }, n + " ");
    const up = el("button", { className: "mini" }, "↑");
    up.onclick = () => { if (i > 0) { [list[i - 1], list[i]] = [list[i], list[i - 1]]; onChange(); } };
    const x = el("button", { className: "mini", disabled: removable && !removable(n) }, "×");
    x.onclick = () => { list.splice(i, 1); onChange(); };
    it.append(up, x);
    wrap.appendChild(it);
  });
  const rest = all.filter((n) => !list.includes(n));
  if (rest.length) {
    const s = el("select");
    s.appendChild(el("option", { value: "" }, "+ 足す"));
    rest.forEach((n) => s.appendChild(el("option", { value: n }, n)));
    s.onchange = () => { if (s.value) { list.push(s.value); onChange(); } };
    wrap.appendChild(s);
  }
  box.appendChild(wrap);
}

function gsPlace(box, label, key) {
  const g = GS.game;
  const pl = g[key] || (g[key] = { map: g.maps[0], x: 0, y: 0, dir: "down" });
  const m = gsSelect(g.maps, pl.map, (v) => { pl.map = v; gsG(); });
  const x = el("input", { type: "number", value: pl.x, className: "num" });
  x.onchange = () => { pl.x = parseInt(x.value, 10) || 0; gsG(); };
  const y = el("input", { type: "number", value: pl.y, className: "num" });
  y.onchange = () => { pl.y = parseInt(y.value, 10) || 0; gsG(); };
  const d = gsSelect(["down", "up", "left", "right"], pl.dir || "down", (v) => { pl.dir = v; gsG(); });
  const take = el("button", { className: "mini", title: "地図のタブで最後に押したマス" }, "地図で選んだマス");
  take.onclick = () => {
    if (!S.cursor || !S.map) { status("地図のタブでマスを押してから", true); return; }
    pl.map = S.map.name; pl.x = S.cursor.x; pl.y = S.cursor.y;
    gsG(); gsRender();
  };
  const pick = el("button", { className: "mini", title: "地図の一覧から選ぶ (名前の場所は数で入る)" }, "地図で選ぶ");
  pick.onclick = async () => {
    const r = await plPick({ map: pl.map, x: pl.x, y: pl.y, dir: pl.dir }, { names: false, title: label, dirBlank: "down" });
    if (!r) return;
    pl.map = r.map; pl.x = r.x; pl.y = r.y; pl.dir = r.dir || "down";
    gsG(); gsRender();
  };
  const look = el("button", { className: "mini" }, "地図で見る");
  look.onclick = async () => {
    await setTab("map");
    if (S.map.name !== pl.map) { $("map-select").value = pl.map; await openMap(pl.map); }
    S.cursor = { x: pl.x, y: pl.y };
    sideInfo(); draw();
  };
  gsRow(box, label, m, el("span", {}, "x"), x, el("span", {}, "y"), y, d, pick, take, look);
}

function gsRender() {
  const g = GS.game, d = GS.data;
  const box = $("gs-game");
  box.innerHTML = "";
  $("gs-game-title").textContent = "ゲーム (" + d.game_file + ")";
  gsRow(box, "題名", gsInput(g.title, (v) => { g.title = v; gsG(); }));
  gsRow(box, "副題", gsInput(g.subtitle, (v) => { g.subtitle = v; gsG(); }));
  gsRow(box, "題名の後ろの地図", gsSelect(g.maps, g.title_map, (v) => { g.title_map = v; gsG(); }));
  box.appendChild(el("div", { className: "gs-sub" }, "オープニング (1 ページずつ、1 行ずつ)"));
  g.opening.forEach((page, i) => {
    const t = el("textarea", { rows: Math.max(2, page.length), value: page.join("\n") });
    t.oninput = () => { g.opening[i] = t.value.split("\n"); gsG(); };
    const x = el("button", { className: "mini", disabled: g.opening.length < 2 }, "×");
    x.onclick = () => { g.opening.splice(i, 1); gsG(); gsRender(); };
    gsRow(box, (i + 1) + " ページ", t, x);
  });
  const addp = el("button", { className: "mini" }, "+ ページ");
  addp.onclick = () => { g.opening.push([""]); gsG(); gsRender(); };
  gsRow(box, "", addp);
  const cr = el("textarea", { rows: 8, value: g.credits.join("\n") });
  cr.oninput = () => { g.credits = cr.value.split("\n"); gsG(); };
  gsRow(box, "スタッフ (終わりに流れる)", cr);
  gsPlace(box, "始まりの場所", "start");
  gsPlace(box, "倒れたとき戻る所", "home");
  const party = el("span");
  gsList(party, g.party, d.members.map((m) => m.id), () => { gsG(); gsRender(); });
  gsRow(box, "初めの隊", party, el("span", { className: "hint" }, d.members.map((m) => m.id + "=" + m.name).join(" ")));
  const keys = d.items.filter((i) => i.kind === "key").map((i) => i.name);
  gsRow(box, "鍵の道具", gsSelect(keys.concat(d.items.map((i) => i.name).filter((n) => !keys.includes(n))), g.key_item, (v) => { g.key_item = v; gsG(); }),
    el("span", { className: "hint" }, "鍵の扉 (lock) を開ける道具"));
  gsRow(box, "台詞の音", gsSelect(["none"].concat(d.voices || []), g.voice || "none",
    (v) => { if (v === "none") delete g.voice; else g.voice = v; gsG(); }, (x) => (VOICE_JA[x] ? VOICE_JA[x] + " (" + x + ")" : x)),
    el("span", { className: "hint" }, "台詞を 1 文字ずつ出すときの短い音。人ごとにはイベントの「人」の欄で"));
  const sets = el("span");
  gsList(sets, g.tilesets, d.tilesets_all, () => { gsG(); gsRender(); });
  gsRow(box, "タイルセット", sets);
  const maps = el("span");
  gsList(maps, g.maps, d.maps_all, () => { gsG(); gsRender(); });
  gsRow(box, "地図", maps, el("span", { className: "hint" }, "並びは焼いた地図の番号 (出口は名前で結ぶ)"));
  gsRow(box, "人の絵 (looks)", el("span", { className: "hint" }, g.looks.length + " 人。「タイルと絵」のタブの「人」で"));
  gsToml();
  gsWarn();
}

function gsBump(v, k) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v || "0.0.0");
  if (!m) return v;
  const n = [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)];
  n[k] += 1;
  for (let i = k + 1; i < 3; i++) n[i] = 0;
  return n.join(".");
}

function gsToml() {
  const t = GS.toml, d = GS.data, box = $("gs-toml");
  box.innerHTML = "";
  $("gs-toml-title").textContent = "ストアに出る所 (" + d.toml_file + ")";
  gsRow(box, "名前 (en)", gsInput(t.app_screen_name, (v) => { t.app_screen_name = v; gsT(); }));
  gsRow(box, "名前 (ja)", gsInput(t.app_screen_name_ja, (v) => { t.app_screen_name_ja = v; gsT(); }));
  const de = el("textarea", { rows: 3, value: t.app_description || "" });
  de.oninput = () => { t.app_description = de.value.replace(/\n/g, " "); gsT(); };
  gsRow(box, "説明 (en)", de);
  const dj = el("textarea", { rows: 3, value: t.app_description_ja || "" });
  dj.oninput = () => { t.app_description_ja = dj.value.replace(/\n/g, " "); gsT(); };
  gsRow(box, "説明 (ja)", dj);
  gsRow(box, "作者 (app_author)", gsInput(t.app_author, (v) => { t.app_author = v; gsT(); }),
    el("span", { className: "hint" }, "ストアに出る名前"));
  const ver = gsInput(t.app_version, (v) => { t.app_version = v; gsT(); }, "num");
  const bumps = [["+0.0.1 直し", 2], ["+0.1.0 足した", 1], ["+1.0.0 大きく", 0]].map(([label, k]) => {
    const b = el("button", { className: "mini" }, label);
    b.onclick = () => { t.app_version = gsBump(d.toml.app_version, k); gsT(); gsToml(); };
    return b;
  });
  gsRow(box, "版 (app_version)", ver, ...bumps);
  gsRow(box, "", el("span", { className: "hint" }, "端末のストアはこの版で新しいものを知る。変えて出すときは上げる (README: bump app_version)。前の版 " + d.toml.app_version));
  // app_images
  const imgs = el("div", { className: "gs-images" });
  const list = t.app_images || [d.toml_shown.app_id + ".png"];
  d.pictures.forEach((n) => {
    const on = list.includes(n);
    const card = el("label", { className: "gs-img" + (on ? " on" : "") });
    const cb = el("input", { type: "checkbox", checked: on });
    cb.onchange = () => {
      const cur = (t.app_images || [d.toml_shown.app_id + ".png"]).slice();
      if (cb.checked) cur.push(n); else cur.splice(cur.indexOf(n), 1);
      t.app_images = cur.length === 1 && cur[0] === d.toml_shown.app_id + ".png" && !d.toml.app_images ? null : cur;
      gsT(); gsToml();
    };
    card.append(cb, el("img", { src: "/api/appfile/" + n }), el("span", {}, (on ? list.indexOf(n) + 1 + ". " : "") + n));
    imgs.appendChild(card);
  });
  gsRow(box, "ストアの絵 (app_images)", imgs);
  gsRow(box, "", el("span", { className: "hint" }, "4 枚まで、640x480・65,536 バイトまでの PNG。書かなければ " + d.toml_shown.app_id + ".png の 1 枚" +
    (t.app_images ? "" : " (今は書いていない)")));
  // shown, not changed
  const os = d.toml_shown.app_min_os;
  gsRow(box, "app_min_os", el("b", {}, String(os)), el("span", { className: "hint" }, "ここでは変えない"));
  if (d.uses_set_visible.length) {
    box.appendChild(el("div", { className: "gs-note" },
      "このゲームは develop の API (set_visible: " + d.uses_set_visible.join(", ") + ") を使っている。リリースの版 " + os +
      " の端末にはまだ無い。その API を含むリリースが出たら app_min_os をその版に (" + d.toml_file + " の注のとおり)"));
  }
  if (d.toml_shown.stage) gsRow(box, "stage", el("b", {}, d.toml_shown.stage), el("span", { className: "hint" }, "開発中のアプリ: ストアで「開発中のアプリを表示」のときだけ出る"));
}

async function gsSave() {
  const out = [];
  if (GS.gameDirty) {
    const r = await api("PUT", "/api/settings/game", { version: GS.data.version, game: GS.game });
    out.push(r.written.length ? "保存: " + r.written.join(", ") + (r.backup ? " (前の版は " + r.backup + ")" : "") : "保存: game.json は変更なし");
    GS.data.version = r.version;
    GS.gameDirty = false;
  }
  if (GS.tomlDirty) {
    const r = await api("PUT", "/api/settings/toml", { version: GS.data.version, toml: GS.toml });
    out.push(r.written.length ? "保存: " + r.written.join(", ") : "保存: .app.toml は変更なし");
    GS.tomlDirty = false;
  }
  if (out.length) log(out.join("\n"));
  await gsOpen();
  S.project = await api("GET", "/api/project");
  status("保存しました");
}

// Before the store: GET /api/prestore (lib/prestore.rb), each item ok / ng / note.
async function gsPrestore() {
  const box = $("gs-pre");
  box.innerHTML = "";
  box.appendChild(el("span", { className: "hint" }, "確かめています (焼き直して比べる)…"));
  const r = await api("GET", "/api/prestore");
  box.innerHTML = "";
  const names = { ok: "よい", ng: "足りない", note: "注意" };
  box.appendChild(el("div", { className: r.problems ? "error" : "hint" },
    r.problems ? "足りないもの " + r.problems + " 件" : "足りないものはない (出すのは main への取り込みで、ここではしない)"));
  r.items.forEach((i) => {
    const d = el("div", { className: "gs-pre-item " + i.state });
    d.append(el("span", { className: "st" }, names[i.state] || i.state), el("b", {}, i.label + ": "), el("span", {}, i.detail));
    if (i.hint && i.state !== "ok") d.appendChild(el("span", { className: "hint" }, i.hint));
    box.appendChild(d);
  });
}

$("gs-prestore").onclick = () => gsPrestore().catch((e) => log(e.message, true));

$("gs-reload").onclick = () => {
  if ((GS.gameDirty || GS.tomlDirty) && !confirm("保存していない変更を捨てて読み直しますか")) return;
  gsOpen().catch((e) => log(e.message, true));
};
