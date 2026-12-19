# W7b の報告: 受け口のマージ、開発版の印、開発版の木

指示書 (instruction_w7b.md) の 5 つと、途中で足された「fmruby-web の追跡ファイルから、この PC に固有の値を消す」を行った。
止まる条件には当たっていない (マージに衝突は無く、開発版の印はブラウザ版以外の表示を変えずに済んだ)。push はしていない。
GitHub のリポジトリも作っていない。所要 約 2 時間。

## 1. マージ (fmruby-core)

- feature/web-receive (29b7a70d) を develop に `--no-ff` でマージした: dcbd1728。**衝突は無い** (受け口の側は
  rakelib/wasm.rake・wasm/web/index.html・wasm/web/main.js の 3 ファイル、develop 側の同じ所の変更は main.js の別の場所だけ)
- マージ直後の `rake regress`: host 48 suites 全部通過、描画の記録 367 runs 全部通過

## 2. 開発版の印

版の番号 (FMRB_OS_VERSION 3.5.3) と、受け口が答える `window.FMRB_OS_VERSION` は変えていない。印は別の値で運ぶ。

- **切り替え**: fmruby-core で `FMRB_WEB_DEV=1 rake wasm:dist` (wasm:web・wasm:core も同じ) が、checkout の短いコミット
  (8 桁) を印にする。CMake のキャッシュ変数 `FMRB_OS_BUILD_MARK` で渡し、構成のたびに渡す (空で消える)。`wasm:site`・
  `wasm:deploy` (公開のビルド) は前に `wasm:no_dev_mark` で `FMRB_WEB_DEV` を消す。fmruby-web の `rake pages` は
  `FMRB_WEB_DEV` が無ければ 1 にして studio を作る (`FMRB_WEB_DEV=0` なら印なし)。`rake publish:build` (自前の
  サーバへの開発の公開) は今までどおり印なし
- **出る所**:
  - ページ: タイトル「Family mruby Web Studio (開発版 2fe0cc87)」と、見出しの下の帯「開発版 / development build: Family mruby
    3.5.3 (develop 2fe0cc87)」(`wasm:dist` が index.html の `window.FMRB_DEV_MARK` に入れ、main.js が出す)
  - OS: デスクトップの About の Core 行「3.5.3 (dev 2fe0cc87)」と、リモートシェルの `ver`。どちらも新しい
    `FmrbConst.os_version_label` (mruby と Spinel。C の `fmrb_sysinfo_os_version_label` が返す) を読む。Spinel の生成定数は
    ネイティブ版と共有なので定数には入れず、C から聞く形にした。印の無いビルド (端末・sim・ネイティブ版・公開のブラウザ版) は
    FMRB_OS_VERSION をそのまま返すので、表示は変わらない。sig/fmrb_const.rbs と試験の stand-in にも足した
  - Config に版の表示は無かった (版を出すのは About とリモートシェルだけ)
- **エディタの版の確かめ**: test:studio_web が通った (os 3.5.3・receive 1 のまま)。遊ぶページの版の確かめも通った (下)
- 画面の写し (fmruby-web の tmp/、git に入らない): `tmp/w7b/page_dev.png` (ページの帯とタイトル)、`tmp/w7b/about_dev.png`
  (ブラウザ版のデスクトップの About。Core 3.5.3 (dev 2fe0cc87))

## 3. ビルドした PC の絶対パスを wasm から消す

ホームのパスの出所は 2 つあった。C の `__FILE__` (tomlc99 など) と、mrbc -g がデバッグ情報に入れるファイル名 (ホスト版が
作るアプリ・カーネルの mruby のバイトコード)。

- wasm/CMakeLists.txt に `-ffile-prefix-map=<checkout の親>=.` (`fmruby-core/components/...` になる)
- rakelib/hosted.rake の mrbc を checkout の根から相対パスで呼ぶ (`main/ruby/...` になる)。作り直しのため、生成物
  main/ruby/{kernel,default_app}/mrb/*.c (git の外) を消してから作った

| ファイル | 前: ホームのパス / ユーザ名 | 後: ホームのパス / ユーザ名 |
|---|---:|---:|
| core_web.wasm | 41 / 42 | 0 / 1 |
| core_web.data | 0 / 2 | 0 / 2 |
| core_web.js | 0 / 0 | 0 / 0 |

(`strings` の行数。ホームのパスはホームのディレクトリ名から、ユーザ名は大文字小文字を問わず数えた)。残るユーザ名は
core_web.wasm の About の「Copyright (C) 2026 <作者名>」(製品の表示、前からあるもの) と、core_web.data の NSF
(flash/usr/share/sounds/nsf、git に入っている物。指示どおり残した) の 2 か所。

## 4. 開発版の木 (gh-pages)

fmruby-core develop 2fe0cc87 で `rake clean && rake setup && rake wasm:mruby` (lib/gems の const.c と sig を変えたので
clean から)、fmruby-web で `FMRB_CORE_DIR=<fmruby-core の checkout> EDITOR_DIR=<family-mruby-apps の作業木 (dev/rpg-editor)>
rake pages`。

- gh-pages = **8d0110e265a0** (親の無い 1 コミット、手元だけ)。本文「fmruby-web fafdb078b70d, the RPG editor bec8419c8a6f,
  the studio 3.5.3 (dev 2fe0cc87)」。rpg_editor/fmrb-publish.json にも `"dev_mark": "2fe0cc87"` を書く

| 場所 | ファイル | 大きさ |
|---|---:|---:|
| `index.html`・`style.css`・`lang.js`・`.nojekyll` | 4 | 6 KB |
| `studio/` (core_web.wasm 8.2 MB・core_web.data 3.3 MB ほか) | 9 | 11.8 MB |
| `rpg_editor/` | 34 | 4.2 MB |
| `play/` | 99 | 0.41 MB |
| `licenses/` | 20 | 0.12 MB |
| 計 | 166 | 15.8 MB (16,561,092 バイト) |

一番大きいのは studio/core_web.wasm の 8.22 MB。

## 5. 試験

- fmruby-core `rake regress`: マージ直後に全部通過。変更の後は rshell の試験が 1 件落ちた (試験の FmrbConst の写しに
  `os_version_label` が無かった) ので足し、`test/rshell/run.rb` 266 件通過を確かめた。描画の記録 367 runs は通過
- `rake build:linux` (sim、retro): const.c・fmrb_spx_app.c が sim でも通るかの確かめ。通った (起動はしていない)
- fmruby-web `rake test:browser` (CHROME= は chrome-headless-shell): 14 確認 ok、test:editor_web ok、test:studio_web ok
  (try 1 3.0 秒・try 2 0.75 秒。受け口の無い studio は NO_RECEIVE_DIST を渡さず飛ばした)、test:newgame_web ok、
  test:helper_web ok
- **test:play_web** ok: 入口のリンクがすべて 200。「Play Star Well」で 57 ファイルを送り 2.1 秒で起動、続けて
  「Play The Waking Dragon」を同じタブに 0.3 秒。版を 3.4.0 にした studio は断る。エディタの VM は 132 ms

## 6. 私的な値の grep

- **gh-pages の木** (166 ファイル全部の `strings`) で、ユーザ名・家のサーバと VPS の名前・192.168.・fmruby.local・busid・
  usbipd・wsl・ホーム以下のパス・`.cache`・ms-playwright・Windows のパス・作業木の場所・`.claude` を数えた。当たるのは
  上の 3 の 2 か所 (About の作者名、NSF) と、Emscripten の部品の名前 `/emsdk/emscripten/system/lib/libcxxabi/...`
  (Emscripten の配布物に入っているパスで、この PC のものではない)、JS の `cacheLength` などの語だけ。端末の中のパス
  (`/home/app.toml`・`/tmp/...` などの見本や既定値) は端末の OS のもので、この PC のものではない
- **fmruby-web の追跡ファイル** (`git grep -nE "~/|/home/|/tmp/|\.cache|wsl|usbipd" main`): **前 60 件 → 後 5 件**。
  直したのは Rakefile (emsdk の案内を `$EMSDK` に) と doc/ の 15 ファイル (checkout・作業木・emsdk・一時の置き場を
  「fmruby-core の checkout」「family-mruby-apps の作業木 (dev/rpg-editor)」「$EMSDK」「<一時の置き場>」のように、
  w7a の報告の grep の式に並んでいた実名も「<ユーザ名・ホスト名…の語>」に)。残る 5 件はこの PC のものではない:
  - doc/report/w5.md: 端末の `/flash/home/`
  - doc/report/w6.md・test/browser/helper.mjs: 手伝い役が絶対パスを断るかの試験のデータ `/tmp/x.txt`
  - test/editor/summ.rb: 試験の出力から `/tmp/...` を伏せる正規表現
  - doc/report/w7a.md: Emscripten の既定の `/home/web_user`
  - (この報告を足した後は、この報告が grep の式や語として名前を挙げる行も当たる。値ではない)
- **履歴は書き換えていない**。main の 46 コミットのうち、この PC のパスを含む版のファイルを持つのは次の 20 (差分に
  `~/fmrb`・`~/emsdk`・`~/.claude`・ホームのパス・作者名の入った grep の式が出るもの)。公開の前に履歴をどうするかは親が
  ユーザに聞く:
  ae449f9・e1ec6c0・6a25e9a・1dc39c3・cb6002a・c28383f・f59cf13・ff9d899・4454560・db70d10・a0646a2・584743d・7d2d8cf・
  a8330b8・a5cc794・abebd83・b570e45・2f58750・62a46fc・bcc97cf (この段の指示書。消したのは 63aeb9c)。コミットの本文に
  当たりは無い。作者の欄は W7a で書いたとおり全部ユーザの git の名前とメールアドレス
- fmruby-core のこの段の 3 コミットの差分と本文: 当たりは `/home/colors.toml` (端末のパス、前からある文脈の行) だけ

## コミット

fmruby-core develop (push していない):

- dcbd1728 feat(wasm): merge the page's receive port for apps sent from a page of the same origin
- e740e579 build(wasm): no path of the building PC in the browser bundle
- 2fe0cc87 feat(wasm): a trial studio says it is a development build

fmruby-web main (push していない):

- 63aeb9c docs: no path of this PC in the instructions and reports
- fafdb07 feat(pages): the trial site's studio is marked as a development build
- この報告 (docs)
- gh-pages 8d0110e265a0 (手元だけ。`rake pages` が作り直したもの)

## 残り

- fmruby-core の wasm/build は開発版 (印あり・FMRB_RELEASE=1) のままになっている。次に印なしで `rake wasm:web`・
  `wasm:dist` を流せば作り直される (構成のたびに印を渡すので、残らない)。公開の `wasm:site` も同じ
- `rake clean` を流したので、sim は build:linux で作り直し済み。ESP32・ネイティブ版の libmruby は次のビルドで作り直しになる。
  ESP32 のビルドは試していない (const.c は sim と同じヘッダしか使わない)
- ネイティブ版 (.deb) の側の mrbc (rakelib/native.rake の native/apps) と `-ffile-prefix-map` は手を付けていない。
  .deb にも同じパスが入る見込み (この段の範囲外)
- fmruby-web の履歴にこの PC のパスが残る (上の 20 コミット)。書き換えるかはユーザが決める
- About の作者名 (Copyright の行) は製品の表示として残した
- GitHub のリポジトリを作り、main と gh-pages を push し、Pages の出元を gh-pages にするのは親がユーザに聞いてから
