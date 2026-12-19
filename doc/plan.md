# PicoRuby で、ブラウザだけで完結する環境

> 状態: 進行中 | 更新: 2026-12-17 | W0〜W7 済。開発版を https://family-mruby.github.io/fmruby-web/ に公開 (遊ぶページ・エディタ・開発版の studio)。残りは本物のブラウザでの目視 (Firefox・Safari・音・ポップアップ) と、リリースでストアに載せること

## 目的

PicoRuby だけで、**ブラウザの中で完結する環境**を用意する。サーバを持たず、ファイルは使う人の PC のフォルダに置いたまま、
DOM の画面を持つ Ruby のアプリがブラウザだけで動く。

最初の実物は RPG エディタ (family-mruby-apps の tools/rpg_editor、Ruby の中身 約 7,300 行 + JS の画面 約 4,900 行)。
今は手元で動く CRuby のサーバで、これを**同じ中身のまま**ブラウザだけで動かせたら、環境ができたことの証明にする。

Family mruby のブラウザ版 (fmruby-core の doc/wasm) が「端末の機械をまるごとブラウザで動かす物」なのに対し、こちらは「DOM の画面を
持つ PicoRuby のアプリをブラウザで動かす物」。Worker の使い方やフォルダの扱いなど、ブラウザ版で解いたやり方は写す。

## 方針

- **ruby.wasm は使わない**。VM は PicoRuby.wasm (VM は mruby) だけ
- **主題は PicoRuby が動くこと。画面の作り方はアプリが選ぶ** (2026-12-16 決定。Family mruby のブラウザ版と同じ考え方で、
  あちらも Ruby のアプリが PicoRuby で動き、ページの外側は JS)。エディタは今の JS の画面のまま。Funicular は前提にしない。
  画面も Ruby で書きたいアプリが出てきたら、そのときに Funicular を足す (下の「必要になったら」)
- **CRuby に寄せる**: 中身を CRuby と PicoRuby の両方で動かすため、PicoRuby の側の gem を CRuby に寄せることは厭わない。
  中身のコードは 1 つにし、試験を両方の VM で流して互換を守る
- **環境の部品とアプリの部品を分ける**: 「ほかのアプリでも要るか」で決め、要るなら環境 (PicoRuby の gem・Funicular の
  拡張) へ、エディタだけの事情ならエディタへ置く
- **上流には出さない**。fork もしない。上流の PicoRuby と Funicular は変えずに、fmruby-core と同じ仕組み
  (`rake setup` の `setup_patch` と `setup_copy`、lib/upstream/) で差分を載せ、新しい部品は自分の gem として lib/gems/ に置く。
  Funicular の中心を何か所も書き換える必要が出たら、そのときに fork を考え直す
- **このリポジトリ (fmruby-web、family-mruby の組織) で開発する** (2026-12-16 決定)。fmruby-core と分けたのは、
  fmruby-core では ESP32・sim・ネイティブ版・ブラウザ版が 1 つの PicoRuby の木を使い、ビルドが既にときどきぶつかるため。
  ここは自分の PicoRuby の submodule を持ち、生成物も差分も fmruby-core と完全に別にする
  - PicoRuby の submodule は fmruby-core と同じコミットを指す。fmruby-core が追従したら番号を合わせる
  - Funicular は PicoRuby の木の submodule (`mrbgems/picoruby-funicular`) を初期化して、PicoRuby が決めているコミットの
    ものを使う。初期化は `rake setup` に載せ、手で行わない
  - fmruby-core の仕組み (setup・emsdk のビルド・coi-serviceworker・Worker の扱い・作業フォルダ) は、要る部分だけ写す
  - 端末でも使いたくなった gem (Prism の構文木の API など) は、そのときに fmruby-core から取り込む
  - エディタ (アプリ) は family-mruby-apps に置いたまま
- **重い処理は Worker**: 中身の VM は Web Worker で動かし、画面の VM (Funicular) とはメッセージでつなぐ。今のエディタの
  画面と中身の境目 (`api()` の JSON) をそのままメッセージにする

## 下見で分かっていること (2026-12-16)

読むだけの調べの結果。数は概数。

- picoruby.wasm の VM は mruby (`PICORB_VM_MRUBY`、`MRB_UTF8_STRING`)。gem は stdlib・mruby-posix・funicular・json など
- エディタの中身の試験を全部流して集めた組み込みメソッド 413 組は、mruby に全部ある。エディタの全ファイルは mruby の
  Prism ベースのコンパイラで通る
- 足りないもの:
  - **Struct・Set・strftime・Digest など**: ビルドの設定に gem を足せば入る
  - **正規表現**: picoruby-wasm は JS の RegExp に渡す自前の `regexp.c` を必ず組み込む (`\A` `\z`・`scan`・`$1`・名前付き
    の取り出しが無い)。mruby-regexp に切り替える差分が要る。mruby-regexp でエディタの書き換えの規則などを動かし、
    CRuby と出力がバイト単位で一致することは確かめた
  - **Prism の構文木の API**: picoruby-prism は [WIP] で、Ruby からノードと位置をたどる API が無い。エディタはノード約 58 種、
    Location の 4 つ、Visitor、`compact_child_nodes` を使う。libprism (2.1.0) は mruby-compiler に入っている
  - **FileUtils・StringScanner・Zlib.crc32 など**: 40〜80 行ほどの差し替え
  - **別のプロセス**: エディタは `Open3` で別の ruby を 11 か所で起こしている (焼く処理・エンジンでの確かめ)
- 中身の共有の見込み: そのまま・小さな差し替えで 約 60%、境目の作り直しで 約 23%、手元専用 (HTTP・docker・端末・git) 約 15%
- Funicular (上流 github.com/picoruby/funicular、mrblib 約 13,000 行) には `ref:` で DOM の要素を受け取る口、
  `component_mounted` などの呼び出し、JS との受け渡し (`JS.global`・`addEventListener`・`await`)、`canvas` 要素がある。
  足りないのは、canvas にまとめて描く・ドラッグとページ全体のキー・Worker の VM を呼ぶ口・PC のフォルダ・長い一覧

## W0 で確かめたこと (2026-12-16、report/w0.md)

- 差し替えで埋めた mruby で、エディタの中身の試験 262 件のうち 248 件が通った。残りは試験の仕掛けか zlib の差
- 要るのは gem 4 つ (struct・set・strftime・regexp)・差し替え約 150 行・zlib・`load(path, mod)`。chunky_png はそのまま動く
- 焼く処理・バランスの道具は同じ VM で load して動く。エンジンでの確かめは最上位に定義を足すので別の Worker の VM
- 中身を寄せる所: FakeStage#open (private の Kernel#open の扱いが VM で違う)・each_line(chomp:)・strftime %L
- Prism は、ノードのフィールドと述語を総称的に組み立てる約 120 行の仮の実装で試験が通った
- canvas: 地図 1 枚 (drawImage 2,725 回) は 1 マスずつ 15.9 ms、まとめて渡すと 7.7 ms (JS だけで 6.0 ms)
- fmruby-core の PicoRuby の木は Family mruby の差分が当たっていてホスト用・ブラウザ用を作れない (別のリポジトリにした
  ことで解ける)

## W1 で決まったこと (2026-12-16、report/w1.md)

- 木と組み立て: `picoruby/` submodule (fmruby-core と同じコミット)、`rake setup` (要る submodule だけ・差分 2 つ)、
  build_config/{host,wasm,gems}.rb。`conf.aot` は残せた
- gem: picoruby-zlib (CRuby と同じバイトの deflate) と picoruby-cruby-compat (差し替えをまとめた 1 つ)。Time は picoruby-time、
  Set は足した順を保つ自前のもの (mruby-set は使わない)
- 焼いた PNG は CRuby と同じバイトになる (未確定事項から外した)
- 試験: `rake test:gems`・`test:editor`・`test:browser`

## W2 で決まったこと (2026-12-16、report/w2.md)

- Prism は lib/gems/picoruby-prism-ast。mruby-compiler の libprism 2.1.0 の上に、CRuby の prism gem 1.9.0 の名前で見せる
  (名前の変わった 7 か所は generate.rb の LEGACY_NAMES)。CRuby の gem は 1.9.0 のままでよかった
- ノードのクラスと組み立ての C は config.yml からビルドのときに生成する (コミットしない)
- 木の一致は `rake test:gems` で 679 個のソース。picoruby.wasm は +239 KB (3.11 MB)
- mruby の VM の世代別 GC で、長い処理の途中にフィールドが化けることがある (根は W2b で特定して直した)

## W2b で決まったこと (2026-12-16、report/w2b.md)

- フィールドが化けたのは picoruby-prism-ast の C の GC の守りの抜け。値の stack から外した子を、親に入れる `mrb_iv_set` の
  間 C の局所変数だけで持っていた。`mrb_iv_set` の新しい `mrb_malloc` は、GC.malloc_threshold を越えると GC を回し、世代別
  では minor が丸ごと走って子を解放する。子は arena に置くようにした。VM (mruby) は直していない
- prism_tree.rb の `GC.generational_mode = false` は外した。prism_test.rb に、低い GC.malloc_threshold で木を確かめる試験を足した
- C から値を持つときの決まり: **新しい確保 (オブジェクトでも `mrb_malloc` でも) をまたいで持つ値は、arena か到達できる所に置く**
- W1 の幅の警告の 1 件 (known_failures) は別の根 (世代別を切っても落ちる)

## スコープ

### 環境の部品 (PicoRuby の gem・Funicular の拡張)

| 部品 | 中身 |
|---|---|
| CRuby に寄せた gem の組み合わせ | Struct・Set・strftime・Digest・正規表現 (mruby-regexp への切り替え)・FileUtils と StringScanner 相当 |
| Prism の構文木の API | CRuby の prism gem と同じ名前と形。prism の定義 (config.yml) から生成する。libprism 2.1.0 の上に CRuby の gem (1.9.0) の名前で見せる (W2) |
| Worker の VM | 中身の VM を Worker で動かし、Service Worker がページの `fetch` を中継する (W3。web/vm-worker.js・sw.js・host.js) |
| PC のフォルダ | File System Access API でフォルダを選び、中身を Worker のファイルシステムに写して `File`・`Dir` で読み書きさせ、変わった所を書き戻す (W3。web/host.js) |

### エディタの側

- 中身 (lib/) を両方の VM で動く書き方に寄せる。ファイルの境目、`Open3` で起こしていた処理を同じ VM の中で呼べる形
  (焼く処理・エンジンでの確かめ) に直す
- 画面は今の JS (public/) を手元版とブラウザ版で共通に使う
- 「エンジンでの確かめ」(台詞が窓に収まるか、など) はブラウザでは別の Worker の VM で動かす
- 「ブラウザで試す」は、同じ公開先の Family mruby のブラウザ版へ書き込んで起動する

### 入れないもの

- ruby.wasm
- Safari・Firefox (File System Access API が無い)。Chromium のデスクトップ版だけ
- ブラウザ版のエディタからランタイム (docker)・端末で試すこと (手元版だけ)
- 上流への PR

## 必要になったら (段に入れていない)

画面も Ruby で書くアプリが出てきたときに進める。W0 の測りと設計はここに残す。

- Funicular を使うアプリのための部品: ポインタとキー (ドラッグの追跡・ページ全体のキー)、長い一覧 (見えている行だけ描く)
- picoruby.wasm に Funicular を入れたままにするかは W5 で大きさを見て決める

### canvas の拡張

W0 の測りで改善が見込めると分かった (2026-12-16)。

- 今: 1 マスずつ Ruby から JS を呼ぶと地図 1 枚で 15.9 ms。1 回の呼び出しに約 3 µs かかる。文字列にまとめて渡すと 7.7 ms
  (文字列を作って JS で数に戻す分が残る)。JS だけなら 6.0 ms
- 狙い: **まとめて渡す形で JS だけの値に近づける** (地図 1 枚で 7 ms を切る)。エディタの地図の塗り・ドラッグ中の描き直しを、
  フレームに余裕を持って回すため。ゲームの画面を Funicular で描く他のアプリにも効く
- 中身:
  - picoruby-wasm の C の側に、Ruby の数の配列 (または詰めた String) を JS の Int32Array として 1 回で渡す口を足す
    (今は Array を引数に渡すと「Unsupported argument type」、`JS::Bridge.to_js` は要素ごとに push を呼ぶ)
  - `Funicular::Canvas`: `ref:` の canvas に、命令 (drawImage の 9 引数・fillRect など) を Ruby の側で溜め、描き終わりに
    1 回で渡す。JS の側は受け取った配列を 1 本のループで描く
  - 絵 (タイルの画像) は名前で登録し、命令には番号で入れる
- 確かめ: W0 の bench (tmp/w0/bench) と同じ地図・同じ測り方で、中央値を W0 の 3 つの値と並べる
- 置き場: Int32Array の口は lib/upstream/ の差分 (picoruby-wasm)、`Funicular::Canvas` は lib/gems/ の自分の gem
- 段: canvas を Ruby で描くアプリが出てきたとき

## 段

| 段 | 中身 | 終わりの形 |
|---|---|---|
| W0 | 下見: 中身の試験を手元の mruby で流して落ちる所の一覧を作る。picoruby.wasm で地図 1 枚を canvas に描く速さを、1 マスずつ JS を呼ぶ形とまとめて渡す形で比べる | 一覧と数。W1〜W4 の見積もりを直す |
| W1 | gem の組み合わせ (ビルドの設定・正規表現の切り替え・差し替え) を fmruby-core の `rake setup` に載せ、手元の mruby とブラウザ用の picoruby.wasm を同じ組み合わせで作れるようにする。中身の Prism 以外の部分が mruby で通る | Prism を使わない試験が mruby で通る |
| W2 | Prism の構文木の API の gem。CRuby の prism gem 1.9.0 の名前で見せる (済) | `rake rpg_editor` の中身の試験が CRuby と mruby の両方で全部通る |
| W3 | Worker の VM・PC のフォルダ。中身を Worker で動かし、今の JS の画面の `api()` から呼ぶ | ブラウザだけで RPG エディタが動く (画面は今の JS のまま) |
| W5 | 公開: 静的なページとして公開先に置く。ブラウザで試す (同じ公開先のブラウザ版)、エンジンでの確かめの Worker | インターネットから使える |
| W6 | ローカル版をブラウザ版にそろえる: 手元では `rake serve` で配ったブラウザ版を Chromium で開く。PC の外の物 (ランタイム (docker)・端末で試す・git で版を比べる・フォルダの外の控え) だけを小さな手伝い役 (中身を持たない) が受け持つ。CRuby の手元版は試験の基準として残す。保存・焼くの待ち (CRuby の約 3 倍) は道具の読み直しを削って縮める | 手元でも VM は picoruby.wasm だけ。手元版にあった機能がそろう |

W3c (canvas の拡張)・W4 (Funicular への書き直し) は 2026-12-16 に段から外した (「必要になったら」の節)。

## 受け入れ条件

- Chromium のデスクトップ版だけで、サーバを持たずに、RPG エディタで次ができる: PC のフォルダのゲームを開く、地図と
  イベントと表を直して保存する、焼く、出す前の確認をする、ブラウザ版の Family mruby で試す
- エディタの中身 (lib/) は 1 つで、`rake rpg_editor` の中身の試験が CRuby と mruby の両方で全部通る
- 手元版とブラウザ版が同じ画面 (今の JS) を使う
- 環境の部品 (gem・Worker の VM・Service Worker の中継・PC のフォルダ) は、エディタに依存しない形で置かれ、ほかのアプリから使える

## W3 で決まったこと (2026-12-16、report/w3.md)

- 環境の部品は fmruby-web の web/: vm-worker.js (Worker の picoruby.wasm、要求と答えは MEMFS のファイル)、sw.js (Service
  Worker、`?vm=TOKEN` で持ち主の窓に尋ね、何も覚えない)、host.js (登録・フォルダ・書き戻し)、ruby/fmrb_web.rb (Rack 風の
  `FmrbWeb.app`)、open3.rb・rbconfig.rb (`ruby FILE` は同じ VM で load)、`rake site`・`rake serve`
- エディタの側: App を lib/app.rb へ移し、web/ (entry.rb・index.html・site.json) を足した。画面の JS は 1 行も変えていない。
  中身に VM を見分ける if は無い。chunky_png はビルドのときにこの PC の gem から写す
- picoruby.wasm は Worker で動く (`-sENVIRONMENT=web,worker`)。String と Array の長さの上限を外した (emscripten では 1 MiB・
  131072 要素で打ち切られていた)
- star_well で、地図の保存・表の保存・焼くの結果が CRuby と同じバイト。最初の要求に答えるまで約 0.2 秒 (回線を除く)。
  保存・焼く・出す前の確認は CRuby の約 3 倍 (道具を毎回 load し直すことと VM の速さ)
- ブラウザでは使えないと答えるもの: ランタイムで試す、ブラウザで試す、戦闘バランスの実行 (W5)。出す前の確認の「版」は
  git が無いので note

## W6 で決まったこと (2026-12-17、report/w6.md)

- 手元も `rake serve EDITOR_DIR=…` で配ったブラウザ版を使う。`rake serve` が手伝い役 (web/helper.rb) を兼ね、op は 6 つだけ
  (registry・keep・runtime・stage・put・try)。合言葉・Host・Origin を確かめる。振り分けは VM の側 (`FmrbWeb.helper`・`outbox`)
- 手伝い役が受け持つ: ランタイム (docker) で試す、git の一覧と比べる版、フォルダの外の控え。隣への新しいゲームはゲームを含む
  フォルダ (apps/) を選べば作れる。端末で試すは手元版にも無い
- 遅さの元は道具の読み直しでなく chunky_png の行のフィルタ戻し (Ruby で 1 バイトずつ)。picoruby-png-filter (C) にして、焼く
  0.4 秒・出す前の確認 0.3 秒・保存 0.25 秒 (CRuby より速い)
- エディタの側: `rake rpg_editor:web` で mruby とブラウザの試験を流す。中身の書き方の決まりは tools/rpg_editor/doc/browser.md

## W5 で決まったこと (2026-12-17、report/w5.md)

- studio の受け口: `?receive=NAME` の BroadcastChannel (hello に OS の版と受け口の版、fs は /flash/app/usr と /flash/home の下だけ、
  launch・kill・reload)。fmruby-core の feature/web-receive (29b7a70d)。リリースに乗るまで公開の studio には無い
- エディタは送る前に studio の版を確かめる (下限は `WebTry::STUDIO_MIN` の 1 か所、app_min_os が高ければそちら)。古い・受け口が
  無いときは版を添えて断る
- サイトは任意の前置きの下に置ける (URL は相対、Service Worker の scope はエディタの場所だけ)。`rake publish:build` が studio と
  エディタを組で作り、`rake publish` (FMRB_PUBLISH_DEST) が studio/ と rpg_editor/ だけを同じにする
- 開発の公開は自前の nginx の /fmrb/dev/ (2026-12-17 ユーザ)。github.io へは受け口がリリースに乗ってから
- 戦闘バランスは同じ VM で組ごとに区切って回す。出す前の確認の「版」は端末の店と同じ registry.json を fetch
- picoruby.wasm から Funicular を外した (3.11 MB → 2.66 MB)。`rake setup` は submodule を今も取る

## 決めたこと (2026-12-16、ユーザ)

- 公開先は studio と同じ origin (family-mruby.github.io)。「ブラウザで試す」は同じ origin の studio へ直接渡す
- 戦闘バランスの乱数は VM ごとに同じならよい (手元版とブラウザ版で表が違ってよい)

- ローカル版もブラウザ版と同じ物 (picoruby.wasm) にする。手元でしかできない機能は手伝い役 (W6)

## 開発版の公開 (2026-12-17、ユーザ)

- リリースを待たずに、RPG を遊べてエディタも試せる場所を GitHub に置く
- 置き場: fmruby-web を family-mruby の公開リポジトリにし、その Pages (`family-mruby.github.io/fmruby-web/`) に studio と
  エディタを置く。LICENSE は MIT
- 知らせ方: URL を知っている人だけ (サイトの入口には載せない)。ページに「開発版」と書く
- 公式の studio (/studio/) と同じ origin なので保存域 (/home・入れたアプリ・設定) を共有する。共有してよい。入口に書く
- 遊ぶだけの人には「遊ぶ」ページ: 押すと studio に rd_engine と star_well (か rpg_demo) を送って起動する (エディタの
  StudioTry と同じ仕組み)。Chromium 以外でも遊べる
- 受け口 (fmruby-core feature/web-receive) は develop にマージする。開発版の studio は develop から作る
- 開発版の studio は、版の番号 (3.5.3) は変えずに、ページと版の表示に「開発版 (develop のコミット)」の印を付ける
- 段: W7a (fmruby-web を公開できる形に整え、遊ぶページ・入口・Pages に置く道具) → W7b (core の受け口のマージと開発版の印、
  studio を作って Pages に置く)

## W7 で決まったこと (2026-12-17、report/w7a.md・w7b.md)

- 公開は family-mruby/fmruby-web (MIT)。main は 1 コミットから始めた (それまでの履歴は手元のパスを含むので公開しない)
- 開発版の木は `rake pages` で gh-pages に 1 コミットで入れる。公開物は手元の木と全ファイルが同じバイト (165 件) で確かめた
- 開発版の studio は fmruby-core develop から `FMRB_WEB_DEV=1` で作り、題と About に「開発版 (develop のコミット)」を出す。版の番号は変えない
- wasm からビルドした PC のパスを除いた (`-ffile-prefix-map`、mrbc を相対パスで呼ぶ)。ネイティブ版 (.deb) は未対応

## 未確定事項

- **エディタのブラウザ版の置き場**: family-mruby-apps の tools/rpg_editor の中か、別か

## Rack と WEBrick の互換 (2026-12-19、ユーザ)

ブラウザの中の擬似サーバ (Service Worker → Worker の VM) の上に、Ruby の Web アプリの 2 つの書き方を載せる。
RPG エディタより広く、Ruby を書く人に「ブラウザの中で Ruby の Web アプリが動いている」と伝わるようにする。

- **Rack 互換** (R1): `config.ru` (`run`・`use`・`map`、Rack::Builder) と、Rack の env・応答の取り決め。
  今の `FmrbWeb.app` (`call(req) -> [status, headers, body]`) の前に、Request を Rack の env に直す層を置く。
  同じ config.ru が手元の CRuby の `rackup` でも動くこと (試験は両方の VM で流す。方針の「CRuby に寄せる」と同じ)
- **WEBrick 互換** (R2): `require "webrick"` でブラウザ用の写しが読まれる。HTTPServer (ソケットは開かず、mount の表を持つ。
  start はすぐ戻る)・mount_proc・mount (AbstractServlet の do_GET など)・HTTPRequest・HTTPResponse・FileHandler。
  中身は Rack 互換の上に薄く載せる
- **見本** (R3、開発版のサイトに並べる。ユーザが 4 つとも選んだ):
  1. config.ru の遊び場: 左で config.ru を書き、右でその場で動くページを見る。use (ミドルウェア) の例も
  2. 小さな Wiki: 作成・編集・一覧。中身は Markdown で残る
  3. WEBrick の教科書の例: 文書にある mount_proc・servlet・ファイル配信の例を、文字を変えずに動かす
  4. TODO の JSON API と画面: GET/POST/DELETE の API と、それを使う 1 枚の画面
- **できないこと** (ページと README に書く): 要求は 1 つずつ (VM が 1 本。長く待つ要求は、ほかを止める)、
  少しずつ返す応答 (チャンク・SSE) は全部できてから返す、ネットワークのサーバではない (そのタブの中だけ)、
  PC のブラウザだけ (遊ぶページと同じ)
- **有名なアプリがそのまま動くことを看板にする** (2026-12-19、ユーザ)。上流の rack・webrick のソースを PicoRuby で動かす
  方向に寄せ、足りない所は VM の側 (picoruby-cruby-compat など) を CRuby に寄せて埋める。
  先に **R0 (見込みの調査)**: 本物の rack・webrick・un.rb (`ruby -run -e httpd .`)・Sinatra (Mustermann・Tilt・
  rack-protection 込み)・Cuba・Roda を VM で読み込み、最小のアプリを動かして、足りない物の一覧と埋める手間の見積もりを出す。
  結果を見て、看板にするものと「本物を動かすか、互換の層を自前で書くか」をユーザが決める。R1 以降はその後に書き直す
- **ブラウザと端末で段を分ける** (2026-12-19、ユーザ「マイコンでも動くのは難しくなりそう」): 本物の rack・Sinatra は
  ESP32 には重い (コードの大きさ・RAM・正規表現)。ブラウザと CRuby では本物の gem を動かし、端末 (R5) は
  Rack の取り決め (SPEC: `call(env)` と `[status, headers, body]`、run・use・map) だけの小さな層にする。
  端末の売りは「Rack の取り決めどおりに書いた小さな config.ru は、ブラウザ・CRuby・端末の 3 か所で動く」に絞る。
  R0 で本物の rack を PicoRuby で読んだときのメモリも測り、端末に載るかの目安にする
- **Family mruby との連携** (ユーザが 3 つとも選んだ、2026-12-19):
  - R4 Studio と組む: 開発版のサイトは公式の studio と保存域が同じ (/home)。Wiki・TODO の中身を studio の /home に置き、
    Family mruby のアプリ (デスクトップの小さな TODO 表示など) からも読めるようにする。config.ru の遊び場から、
    Family mruby のアプリを送って studio で起動する (遊ぶページと同じ受け口 ?receive)
  - R5 端末でも動く: Modern の端末 (Tab5・P4-Nano・CoreP4X) には TCPServer (picoruby-socket) が入っている。その上に
    小さな HTTP サーバと同じ Rack の層を載せ、同じ config.ru を家の LAN の本物の Web サーバとして動かす。
    「ブラウザ・CRuby・組み込みの機械で、同じ Ruby の Web アプリが動く」。Rack の層は 1 つのソースを fmruby-web と
    fmruby-core の両方で使う (写しを作らない置き方を R1 で考えておく)。実機の確認はユーザが戻ってから (2026-12-21 夜以降)。
    fmruby-core 側の計画は、着手のときに fmruby-core の doc/ に別に書く
- **看板** (2026-12-19、ユーザ): 「**小さな Ruby (PicoRuby) で、ブラウザと組み込みの機械の両方に同じ Web アプリが載る**」。
  ruby.wasm には Rails をブラウザで動かす先例 (wasmify-rails・wasm_rails。Service Worker が要求を Rack に渡す、
  fmruby-web と同じ形) があるので、「有名なアプリが動く」は証拠の 1 つとして並べるに留める。R0 で ruby.wasm と
  読み込む大きさ・起動までの時間・メモリを比べる。R4 (Studio) と R5 (端末) の重みを上げる
- **看板の言い直し** (2026-12-19、ユーザ): 「**端末の Web アプリを、ブラウザで作って試して、そのまま端末へ**」を基本に、
  **Asterism でどこからでも使える**ことを足す (端末の Web アプリを Asterism の網 (P2P) に出し、ポートを開けずに外の仲間から
  使える。ブラウザの中のサーバも同じ網に立つ)。R6 として、R5 の後に計画する。
  checkpoint で動いているサーバを VM ごと移す案は、利点が分かりにくいので看板にしない
- **配り方**: アプリは `config.ru` と `public/` (静的な HTML・CSS・JS・画像) の 1 つのまとまりにし、同じまとまりをブラウザにも
  端末にも配る。端末は自分のページを自分で配る (https の公開ページから家の LAN の http の機械へはブラウザが止めるため)。
  静的なファイルは端末の flash を使うので、対象は Modern。HTML は Ruby で組み立てて、ファイルを小さく保つ
- **R0 の結果と決定** (2026-12-19、report/r0.md): 本物の rack 3.2.9・Sinatra 4.2.2・WEBrick 1.9.2・un.rb httpd が、上流のソースを
  変えずに PicoRuby で応答まで動いた (足りない物は Ruby の写しで約 30 か所)。ブラウザと CRuby では本物の gem を動かす。
  埋め草は picoruby-cruby-compat に入れる。ユーザ決定: **URI は VM の URI に足りない名前を足す** (CRuby の uri は読まない、+1.28 MB のため)、
  **Encoding は今の写しのまま** (VM の C は触らない。CRuby との違いが出たら写しを足す)
- **端末のメモリの制限は緩める方向** (2026-12-19、ユーザ「全部で 32 MB あるのだから」): 端末を Rack の小さな層だけにする決定は、
  アプリの VM プール (1 MB、大きい方 2 MB) を前提にしていた。ユーザが緩め方を考えている。緩まれば、端末 (P4) でも本物の rack や
  Sinatra を動かすことを R5 で改めて検討する (R0 の目安: Sinatra は 32 ビットで 2.5〜3.5 MB、読み込み途中の山はその上)
