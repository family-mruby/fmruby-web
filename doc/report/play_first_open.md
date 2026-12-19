# 遊ぶページの最初の Play で studio が答えない件 (2026-12-19)

`rake test:play_web` の 4 回に 1 回 (その回のセッションの最初) で、最初の Play が開いた studio のタブが白いまま 60 秒答えず
「The studio does not answer...」になった。2 回目の Play は新しいタブで約 2 秒で通った。原因は studio の初回訪問の
再読み込み (coi-serviceworker) の競合で、fmruby-core の wasm/web/index.html で直した。見える振る舞いと studio の受け口の
取り決めは変えていない。push はしていない。

## 1. 再現

test/browser/play.mjs の前半だけを抜いた試験の台本 (手元の一時ファイル。リポジトリには入れていない) で、毎回新しい
プロファイルの headless Chromium を起こし、遊ぶページで star_well を 1 回押して 20 秒待つ。studio のタブには CDP で
つなぎ、0.5 秒ごとに `crossOriginIsolated`・`navigator.serviceWorker.controller`・sessionStorage の
`coiReloadedBySelf` を読み、サーバ側で studio への要求の時刻を記録した。

| 条件 | 落ちた回数 |
|---|---|
| 1 本ずつ 30 回 (直す前) | 1 / 30 |
| 8 本並べて 8 回ずつ (直す前、負荷あり) | 7 / 64 |

落ちた 8 回はすべて同じ形だった。

- タブの URL は `?receive=...&autostart=1` のまま (?receive は失われていない)
- 押してから 33 ms で studio の index.html の 2 回目の要求 (= 再読み込み) が来ている。worker の台本の取得 (23 ms) の直後
- 再読み込み後のページは `crossOriginIsolated: false`・`controller: null`・`coiReloadedBySelf: null` のまま 20 秒変わらない

## 2. 原因

coi-serviceworker は登録した worker の `updatefound` (インストールが始まった時点) で sessionStorage に
`coiReloadedBySelf` を書いてすぐ再読み込みする。worker が active になる前にその再読み込みのナビゲーションが出ると、
worker を通らずに素のサーバから取られる (このサーバも GitHub Pages も COOP/COEP を送らない) ので、再読み込み後の
ページは isolated にならない。しかも coi-serviceworker は印を見て 2 度目の再読み込みをしない。

studio の main.js は isolated でない読み込みを「coi-serviceworker が置き換える途中の読み込み」とみなし、?receive の
BroadcastChannel も ?autostart も開かない (状態行は「waiting for cross-origin isolation」)。そのため遊ぶページの
hello に誰も答えず、画面は起動前の白いままになる。2 回目の Play は、その時には worker が active なので新しいタブの
最初の読み込みから worker を通って isolated になり、通る。

最初に挙げた仮説のうち、?receive が失われる・BroadcastChannel の競合・wasm の取得とコンパイルの遅さ・試験の道具の
タブの扱いは、上の観測 (URL に receive が残る、main.js の受け口がそもそも開かれていない、wasm は取りに行ってもいない)
で外れた。「worker が登録済みで制御していない」が当たりで、その理由が updatefound の早すぎる再読み込みだった。

利用者にも同じことが起こりうる (初めて studio を開いたとき、Play からでも直接でも)。

## 3. 直し

fmruby-core wasm/web/index.html: coi-serviceworker を読む前に `window.coi.doReload` を包み、再読み込みを
`navigator.serviceWorker.ready` (worker が active になる) まで待たせる。リンクのフラグメントを戻す既存の
doReload (?app=・zenoh_pass などをフラグメントで戻す) はそのまま、待った後に呼ぶ。ready が来ない場合に備えて 5 秒で
従来どおり再読み込みする。開発のサーバ (rake wasm:serve) は COOP/COEP を自分で送るので、この経路を通らない。

coi-serviceworker.js 本体 (vendor の写し) は変えていない。

## 4. 試験

- 直しを当てた写しで 8 本並べて 8 回ずつ: 0 / 64 (直す前は 7 / 64)
- fmruby-core で `rake spinel:gen && rake wasm:mruby`、fmruby-web で `rake pages` を作り直した後:
  - `rake test:play_web` 4 回: 4 回とも ok。play1 は 2129〜2137 ms、play2 は約 305 ms、古い studio は断られ、
    エディタの VM は 129〜144 ms
  - 最初の Play だけの台本: 1 本ずつ 30 回で 0 / 30、8 本並べて 64 回で 0 / 64
  - 最初の Play の時間 (1 本ずつ、通った回の中央値): 直す前 2156 ms、直した後 2149 ms。遅くはなっていない
- fmruby-core の `rake regress` 系は流していない (変えたのは studio の index.html の初回訪問の再読み込みだけで、
  開発のサーバでは通らない経路のため)

## 5. コミット

- fmruby-core develop: `0b916881 fix(wasm): first visit's isolation reload waits for the service worker`
- fmruby-web main: この報告

## 6. 残り

- `rake pages` が手元の gh-pages を作り直した (0e330d63、push していない)。公開の gh-pages (80f6b31) との違いは
  studio/index.html (この直しと版の印 0b916881・キャッシュの印)、core_web.wasm (同じ大きさ、ビルドの印)、
  rpg_editor/fmrb-publish.json。公開するなら push と配置が要る
- 上流の coi-serviceworker にも同じ競合がある (updatefound で即座に再読み込みする)。上流へ知らせるかは未定
