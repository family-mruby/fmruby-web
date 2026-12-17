# W3 の指示書: Worker の VM と PC のフォルダ (今の JS の画面のまま、ブラウザだけでエディタが動く)

> 計画: plan.md。前の段: report/w1.md・w2.md・w2b.md

## 目的

RPG エディタの中身 (lib/、CRuby のサーバと同じコード) を、ブラウザの Web Worker の picoruby.wasm で動かし、今の JS の画面
(tools/rpg_editor/public/) から使えるようにする。サーバは静的なファイルを配るだけ。ファイルは PC のフォルダ
(File System Access API) に置いたまま読み書きする。

## 形 (目安。読んで変えてよいが、変えたら理由を書く)

- **環境の部品** (fmruby-web、エディタに依存しない):
  - Worker の VM: picoruby.wasm を Web Worker で起こし、Ruby のファイル群を読み込み、Rack 風の `call(req)` (method・path・
    query・headers・body → status・headers・body) をメッセージで呼ぶ。1 つの Worker に 1 つの VM。要求は 1 つずつ順に
  - 要求の中継: **Service Worker** がページの `fetch` (`/api/...` のように指定した前置き) を受け、ページを通して VM の Worker へ
    渡し、答えを Response で返す。これで画面の JS (`fetch`・`<img src="/api/art/...">`) を変えずに済む見込み。
    Service Worker 自身に VM を置かない (止められることがあるため)
  - PC のフォルダ: `showDirectoryPicker` で選んだフォルダを Worker の emscripten のファイルシステム (MEMFS) の決まった場所へ
    写し、VM が書いたファイルを書き戻す (書いた所だけ。消したものは消す)。許しは IndexedDB に覚え、次の起動で聞き直せる
    ようにする (Family mruby のブラウザ版の作業フォルダ、fmruby-core の wasm/web/main.js を読んで、要る所だけ写す)
  - 試験のために、フォルダの代わりにファイルの一覧を外から入れる口 (ヘッドレスでは picker を押せないため)
- **エディタの側** (<family-mruby-apps の作業木 (dev/rpg-editor)> の tools/rpg_editor の中に小さく足す。置き場の名前は読んで決める):
  - ブラウザ用の入口: 読み込む Ruby のファイルの一覧 (lib/、rd_engine の tools の要るもの、chunky_png)、`App#call` を
    呼ぶ小さな Ruby、どのフォルダをゲームとして開くか
  - CRuby のサーバと同じ `App` を使い、HTTP・端末・ランタイム (docker)・git・別のプロセスの所は、ブラウザでは
    「この版では使えない」と答える (画面には今の JS のまま出る。消えていなくてよい)
  - 中身の書き方を CRuby と mruby の両方で動くように寄せる所が出たら、寄せる (CRuby の `rake rpg_editor` は全部通るまま)
  - chunky_png はこの PC の gem から取り込む (MIT)。リポジトリに置くかビルドで写すかは読んで決める。置くならライセンスの
    ファイルも
- **配り方**: fmruby-web に `rake serve` (静的なファイルを配る手元のサーバ。picoruby.wasm・環境の JS・エディタの public/ と
  Ruby のファイル) を作る。cross-origin isolation が要らない形なら要らないままにする

## 受け入れ条件

- ヘッドレスの Chromium で、試験の口から star_well (<family-mruby-apps の作業木 (dev/rpg-editor)> の apps/star_well) を入れ、今の画面から次が通る
  (`rake test:browser` に足す。CDP で画面を操作するか、ページから `fetch` を呼ぶかは読んで決める):
  - 地図を開いて 1 マス塗って保存し、書き戻されたファイルが CRuby のサーバで同じ操作をしたものとバイトで同じ
  - イベントの検査・表の保存・焼く (`.rdb` と PNG が CRuby と同じバイト)・出す前の確認が答える
  - モンスターの絵 (`<img src="/api/art/...">`) が表示される
- 1 回の要求の時間を、CRuby のサーバと並べて出す (地図を開く・保存・焼く・出す前の確認)
- 初めの読み込み (picoruby.wasm と Ruby のファイルを読んで、最初の要求に答えるまで) の時間を出す
- `rake test` (gems・editor) が通る。エディタの CRuby の `rake rpg_editor` が通る
- 本物のフォルダの選択 (picker) はユーザが Chromium で確かめる。そのための手順 (`rake serve` → 開く URL → 押すボタン) を
  報告に書く

## 触ってよい範囲

- fmruby-web の全部。コミットしてよい (`<種類>(<場所>): <要約>`、英語)
- <family-mruby-apps の作業木 (dev/rpg-editor)> (dev/rpg-editor) の tools/rpg_editor の中。コミットしてよい (件名は `rpg_editor: …`)。
  画面の JS (public/) は変えないのが目標。変えないと動かない所は最小にして理由を書く
- fmruby-core・<family-mruby-apps の checkout> は触らない。push しない。この PC の Ruby の gem を入れ替えない

## 止まる条件

- Service Worker で中継する形が成り立たず、画面の JS を広く変える必要が出たとき (案を書いて返す)
- エディタの中身を CRuby と mruby で分けて書く (if で VM を見分ける) 必要が 3 か所を超えるとき
- 4 時間を超えるとき (途中までの形で返す)

## 決まり

- 報告は日本語の常体で doc/report/w3.md に置く (書けなければ本文で返す)。plan.md には確定した結果だけ
- コミットのトレーラ: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` と
  `Claude-Session: https://claude.ai/code/session_01Ay4JVQtvCrK2E7qBG9KRWK`
- コードのコメントは英語・ASCII。個人の値 (ホーム以下の絶対パスなど) をコミットに入れない
- 起こしたプロセスは自分の PID だけで止める (`pgrep -x 名前 -a`。`pgrep -f`・`ps | grep` は使わない)。
  ユーザのエディタのサーバ (別に動いている ruby) は触らない。手元のサーバのポートは他と重ならないものを選ぶ
- 一時の置き場は <一時の置き場>/w3/
