# W7a の報告: 公開できる形に整え、遊ぶページ・入口・Pages に置く道具

指示書 (instruction_w7a.md) の 5 つをすべて行った。止まる条件には当たっていない (遊ぶページは studio の受け口
`?receive=` だけで足りた。fmruby-core には触っていない)。push はしていない。GitHub のリポジトリも作っていない。
gh-pages ブランチは手元にだけある。所要 約 1 時間半。

## 整えたもの

- **LICENSE**: MIT、`Copyright (c) 2026 Family mruby` (family-mruby-apps の LICENSE と同じ書き方。個人名は書いていない)。
  fmruby-core の LICENSE は GPL v3 で、著作者の行が無いため、書き方は family-mruby-apps に合わせた
- **README.md (英語)・README.ja.md (日本語)**: 何か (PicoRuby で、ブラウザだけで完結する環境、最初の実物は RPG エディタ)、
  試し版の URL (`https://family-mruby.github.io/fmruby-web/`) と 3 つの入口、公式の studio と保存域を共有すること、
  構成の表、ビルドの仕方 (`rake setup`・`rake build`・`rake test`・`rake site`・`rake serve`・`rake publish:build`・
  `rake pages`・`rake serve:pages`)、ライセンス
- **手元のパス**: `EDITOR_DIR` の既定を `<family-mruby-apps の作業木 (dev/rpg-editor)>` から「この checkout の隣の `family-mruby-apps`」に変えた
  (Rakefile・test/editor/run.rb・test/gems/prism_compare.rb)。Rakefile は決めた値を `ENV["EDITOR_DIR"]` に入れ、子の
  スクリプトも同じものを見る。エディタが無いときは `need_editor!` が「EDITOR_DIR= に family-mruby-apps の checkout を」と
  言って止まる (`rake test:gems` など、エディタの要らないタスクは止まらない)。残る `$EMSDK/emsdk_env.sh` は「emcc が無い」
  ときの案内の文だけ
- **コメント**: コードのコメントはもとから ASCII だけだった (新しく書いた所も ASCII)。日本語が残るのは、試験がエディタの
  日本語の答えと照らす文字列・試験のデータ (Rakefile の test:studio_web・test:helper_web、test/browser/*.mjs、
  test/gems/*_test.rb) と、ページの表示の文字列 (web/pages/、ゲームの題の web/pages/play/titles.json) だけ
- **ライセンス表示**: `web/licenses.rb` (新規) が、picoruby.wasm を作るときにコンパイルした全部のソース (ビルドが有効にした
  gem (`build/wasm/mrbgems/active_gems.txt`) と VM の *.d から) について、上へたどって最初に LICENSE・COPYING・COPYRIGHT
  のある所を数える。それに、ソースが名前を持たない物 (Emscripten のランタイム・musl・compiler-rt、Emscripten の port の
  zlib、ライセンスのファイルを持たない SQLite の amalgamation (public domain、sqlite3.c の祝福の文を写す)) と、mruby の
  ビルドが作る LEGAL を足す。`rake build:wasm` の終わりに `build/wasm/licenses/` に作り、`site.rb` がサイトの `licenses/`
  に写す (wasm より古ければ作り直す)。数えた結果は 13 ファイル:

  | ファイル | 中身 |
  |---|---|
  | picoruby-LICENSE.txt | PicoRuby (56 のソースのディレクトリ) |
  | mruby-LICENSE.txt・mruby-LEGAL.txt | mruby (47) と、mruby の gem ごとのライセンスの一覧 |
  | mruby-compiler-LICENSE.txt・prism-LICENSE.md | mruby-compiler と libprism |
  | mbedtls-LICENSE.txt | mbed TLS (picoruby-mbedtls が同梱、Apache-2.0 / GPL-2.0+) |
  | estalloc-LICENSE.txt | estalloc (picoruby-machine) |
  | SQLite.txt | SQLite (public domain) |
  | zlib-LICENSE.txt | zlib 1.3.2 (Emscripten の port) |
  | emscripten-LICENSE.txt・musl-COPYRIGHT.txt・compiler-rt-LICENSE.txt | Emscripten のランタイムと libc |
  | fmruby-web-LICENSE.txt | このリポジトリ (lib/gems の 4 つ) |
  | README.txt | どのファイルが何を覆うか |

  エディタのサイトには、これに chunky_png の LICENSE (今までどおり site.json の gems から) が並ぶ

## 遊ぶページ (`play/`)

- `web/play.rb` (新規) が `rake publish:build` のときに `build/publish/play/` を作る。ゲームは
  `web/pages/play/titles.json` の鍵 (star_well・rpg_demo、表示の題「星灯りの井戸」「竜の封印」と英語の題)。各ゲームと
  その app_requires (rd_engine) を、エディタの checkout の `tools/manifest.rb` の `Manifest.install_files` (ストアが入れる
  範囲: .app.toml・.app.rb・app_files。art/・scenario/src/・doc/・tools/ は入らない) で `play/games/ID/` に写す。
  `games.json` に、ファイルの一覧と、要る studio の版 (エディタの `WebTry::STUDIO_MIN` を web_try.rb から読み、アプリの
  app_min_os が高ければそちら。エディタと同じ決まり) を書く
- `web/pages/play/` (index.html・play.js): ボタンは「星灯りの井戸で遊ぶ」「竜の封印で遊ぶ」(英語なら Play Star Well など)。
  押すと `../studio/?receive=fmrb-play-<乱数>&autostart=1` を新しいタブで開き (クリックの中で開くのでポップアップを
  止められない)、BroadcastChannel でエディタの StudioTry と同じ手順を JS で踏む: hello (60 秒まで) → 版の確かめ →
  機械が動いて描くまで待つ → 前に起動したゲームを pid で止める → アプリごとに ls して一覧に無いファイルを消し、全部を
  put → launch。File System Access は使わないので Chromium 以外でも動く作り (fetch と BroadcastChannel だけ)
- studio のタブは 1 つにする: 開いているタブに 2 秒ごとに hello を送り、答えているあいだは次のゲームも同じタブに送る
  (2 つ目のタブを開かない)。古い studio・受け口の無い studio は、版を添えて断る
- 日本語と英語: ブラウザの言語で選び、右上で切り替える (web/pages/lang.js、localStorage に覚える)

## 入口のページ (`index.html`)

`web/pages/index.html` (と style.css・lang.js)。開発中の試し版であること、遊ぶ・RPG エディタ (Chromium のデスクトップ版
だけ)・studio (開発版) の 3 つの入口、公式の studio (`../studio/`) と保存域 (/home・入れたアプリ・設定) を共有すること・
両方を同時に開かないこと、ソース (github.com/family-mruby/fmruby-web、MIT) とライセンスへの案内。`noindex` を付けた
(URL を知っている人だけの方針)

## `rake pages` と作る木

`rake pages` = `rake publish:build` + 入口 + ライセンス + `.nojekyll` を `build/pages/` にまとめ、それを gh-pages
ブランチの 1 コミットにする。git の一時の index (`GIT_INDEX_FILE`) と `write-tree`・`commit-tree` (親なし)・`update-ref`
で作るので、作業木と今のブランチには触らない。毎回親の無いコミットで置き換える。GZIP は付けない (.gz があれば消す)。
`PAGES_BRANCH=` で名前を変えられる。`rake serve:pages` は `build/pages` を `/fmruby-web/` の下に配る (既定 8793)。
`rake publish` も `play/` を DEST に写すようにした (`PUBLISH_PARTS` に play)

`STUDIO_DIST=<fmruby-core の作業木 (feature/web-receive)>/wasm/build/dist` (受け口のある古い studio、Family mruby 3.5.3) で作った木:

| 場所 | ファイル | 大きさ |
|---|---:|---:|
| `index.html`・`style.css`・`lang.js`・`.nojekyll` | 4 | 5.5 KB |
| `studio/` (fmruby-core の wasm:dist、core_web.wasm 8.2 MB・core_web.data 2.7 MB) | 9 | 11.3 MB |
| `rpg_editor/` (picoruby.wasm 2.5 MB、rpg_editor.bundle 0.95 MB、licenses/ 15) | 34 | 4.0 MB |
| `play/` (index.html・play.js・games.json、games/ に rd_engine 27・star_well 30・rpg_demo 39 ファイル) | 99 | 0.33 MB |
| `licenses/` (上の 13 + chunky_png、family-mruby-apps の LICENSE、star_well と rpg_demo の絵の CREDITS.md、fmruby-core の LICENSE、index.html) | 20 | 0.1 MB |
| 計 | 166 | 15.7 MB |

一番大きいファイルは studio/core_web.wasm の 8.2 MB (GitHub の 100 MB の制限まで十分ある)。gh-pages のコミットの
本文に、fmruby-web とエディタのコミット、studio の版を書く

## 確かめ

環境変数は `EDITOR_DIR=<family-mruby-apps の作業木 (dev/rpg-editor)>` (bec8419c8a6f)、`STUDIO_DIST=<fmruby-core の作業木 (feature/web-receive)>/wasm/build/dist`、
`CHROME=` は playwright の headless shell。全部通った。

- `rake test`: gems は CRuby・mruby とも 31 件 0 失敗、Prism の木 696 of 696 が同じ。エディタは CRuby 262/262、mruby 253 of
  262 (落ちる 6 件は known_failures.txt のまま。W5・W6 と同じ)
- `rake test:browser`: 14 確認 ok、test:editor_web ok (書いた 5 ファイルが CRuby と同じバイト)、test:studio_web ok
  (try 1 3.1 秒・try 2 0.8 秒、古い studio は断る。受け口の無い studio の場合は NO_RECEIVE_DIST を渡さず飛ばした)、
  test:newgame_web ok、test:helper_web ok、test:play_web ok (下)
- **test:play_web** (新規、`test/browser/play.mjs`): `rake pages` の build/pages を node のサーバで `/fmruby-web/` の下に
  配り (GitHub Pages のプロジェクトのサイトと同じ形)、headless Chromium で:

  | 確認 | 結果 |
  |---|---|
  | 入口 | カードは play/・rpg_editor/・studio/。play/・rpg_editor/・studio/・licenses/・play/games.json・licenses/picoruby-LICENSE.txt・.nojekyll が 200 |
  | 「Star Well で遊ぶ」(headless は英語) | studio が新しいタブで開き、rd_engine + star_well の 57 ファイル (214 KB) を送って起動。押してから 2.4〜3.5 秒。studio の canvas を撮った (tmp/play_web/play1.png): **星灯りの井戸のタイトル** |
  | 続けて「The Waking Dragon で遊ぶ」 | 同じタブ (タブは 1 つのまま) に送り、前のゲームを pid で止めて rpg_demo を起動。0.4 秒。play2.png: **竜の封印のタイトル** |
  | studio が古い (版を 3.4.0 にして配る) | 「The studio is too old for this game (this one: Family mruby 3.4.0 …; needed: Family mruby 3.5.3 or later …)」で断る |
  | エディタ | `/fmruby-web/rpg_editor/` で VM が 146 ms で起きる。Service Worker の scope は `/fmruby-web/rpg_editor/` |

- `rake serve:pages` (serve.rb) でも、入口・play/・games.json・rpg_editor/・studio/・licenses/ が 200、スラッシュの無い
  play は 301。このとき serve.rb が手伝い役なしで全部の要求に NameError で落ちることが分かり、直した (W6 で入った
  `FmrbWeb::Helper::URL` を条件より先に読んでいた。`rake serve:publish` も同じく落ちていた)。起こしたサーバは自分の PID で止めた
- Firefox・Safari では試していない (この PC に無い)。ページは fetch と BroadcastChannel だけを使う

## 私的な値の grep

- `git grep -n -I -E "<ユーザ名・ホスト名・ドメイン・IP・busid・ホームのパスの語>" main`: 当たるのは
  doc/instruction_w7a.md の「busid は無いこと」の 1 行だけ (語として出るだけで値ではない)。main の全履歴の差分にも
  同じ語での当たりは無い。新しいファイルのコメントの日本語も無い (grep で 0 件)
- コミットの作者の欄は全 40 件がユーザの git の名前とメールアドレス (公開すれば見える。ユーザの他の公開リポジトリと同じ)
- **gh-pages の木**: 当たるのは studio/ だけ (core_web.wasm にビルドした PC の絶対パス (`__FILE__`、tomlc99 ほか)、
  core_web.data に作者名の入った試験の音楽ファイル)。どちらも fmruby-core の作る物。エディタと遊ぶページの側
  (picoruby.wasm・バンドル・ゲーム) には無い (picoruby.js の `/home/web_user` は Emscripten の既定)

## コミット (fmruby-web main、push していない)

- 8943e79 docs: MIT licence and a README in English and Japanese for the public repository
- c92e4ee fix(web): serve.rb without the helper no longer fails on every request, and serves .md as text
- e1ec6c0 feat(web): the trial site: a play page that sends a game to the studio, an entry page, the licences of picoruby.wasm, and rake pages as the branch gh-pages
- この報告 (docs)
- gh-pages (手元だけ): f202e46f40a6、`rake pages` が作った親の無い 1 コミット (fmruby-web e1ec6c0、エディタ bec8419、
  studio 3.5.3 (web-receive-core の古い dist))。W7b で studio を作り直して `rake pages` をもう一度流せば置き換わる

## W7b に残すこと

- studio を develop (受け口をマージした後) から作り、開発版の印を付けて `FMRB_CORE_DIR=… rake pages` で gh-pages を
  作り直す。そのあと GitHub のリポジトリを作り、main と gh-pages を push し、Pages の出元を gh-pages にする
- **studio の中の私的な値**: core_web.wasm に、ビルドした PC の絶対パス (ユーザ名を含む) が `__FILE__` として入る。
  core_web.data にも作者名の入った試験の音楽ファイル (NSF) がある。公開の studio (/studio/) にも同じ物があるかは
  見ていない。fmruby-core の側で `-ffile-prefix-map` などで消すか、data から外すかを決める
- **studio のライセンス表示**: licenses/ には fmruby-core の LICENSE (GPL v3) を写しただけ。studio に入っている
  他の物 (LovyanGFX・tomlc99・mruby・PicoRuby など) の表示は fmruby-core の dist の側で揃えるのがよい
- エディタの `rpg_editor/licenses/` には rpg_demo の絵 (新しいゲームの雛形が写す CC0 の絵) の CREDITS が無い。
  サイトの一番上の licenses/ にはある
- Firefox・Safari の実機での目視 (遊ぶページ。studio 自体がそのブラウザで動くかを含む)
- 入口の「公式の studio」は `../studio/` (同じサイトの /studio/) への相対リンク。github.io 以外に置くとずれる
