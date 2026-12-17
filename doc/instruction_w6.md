# W6 の指示書: ローカル版をブラウザ版にそろえる (手伝い役)

> 計画: plan.md の W6。前の段: report/w3.md・w5.md

## 目的

手元でも、エディタは `rake serve` で配ったブラウザ版を Chromium で開いて使う (VM は picoruby.wasm だけ)。CRuby の手元版
(tools/rpg_editor/server.rb) にあって、ブラウザ版で「使えません」と答えている機能を、**手伝い役**が受け持って、手元版の
機能をそろえる。CRuby の手元版は消さない (試験の基準として残す)。

## 決まっていること (ユーザ、2026-12-17)

- 手伝い役は手元で動く独立したプロセスで、`rake serve` が兼ねる (起動は 1 つ)。CRuby で書く
- 手伝い役が受け持つのは、ページの外の物を使う処理だけ。エディタの中身は持たない
- 手伝い役がいないとき (インターネットの公開版) は、今のまま「使えません」と答える

## やること

1. **棚卸し**: CRuby の手元版にあってブラウザ版に無い機能を、エディタの lib/・server.rb・web/entry.rb を読んで全部挙げる
   (目安: ランタイム (docker) で試す、端末で試す、git で版を比べる、フォルダの外の控え (.work/rpg_editor/backup)、
   フォルダの隣への「新しいゲーム」、ほかにあれば)。それぞれ、手伝い役で受け持つか・ブラウザ版の形に直すか・やめるかを
   報告に書く。**やめる (手元版でできたことができなくなる) ものが出たら止まって返す**
2. **手伝い役** (fmruby-web の web/、`rake serve` の中):
   - 127.0.0.1 だけで待ち受ける。起動ごとの合言葉を持ち、`rake serve` が配るページにだけ渡す。Origin を確かめる
   - できることは、棚卸しで決めた処理の一覧だけ。任意のコマンド・任意のパスは受けない
   - ゲームのファイルは、ページから送る (フォルダの選択は PC のパスを教えないため)。変わった所だけ送る (WebTry と同じ考え)
   - 手伝い役の処理の中身は、なるべくエディタの今のコード (CRuby で動く lib/ の該当部分) を呼ぶ形にし、写しを作らない
3. **振り分け**: Service Worker か VM の側で、手伝い役が要る要求だけを手伝い役へ送る。どちらに置くかは読んで決める
   (手伝い役がいるかは、ページの設定 (`FmrbWeb.config` など) で知る)
4. **待ちを縮める**: 保存・焼く・出す前の確認が CRuby の約 3 倍 (W3)。道具 (make_maps.rb・bake_gfx.rb ほか) を要求ごとに
   load し直している分を、1 回読んで関数を呼ぶ形にするなどで削る。**目標: 焼くと出す前の確認が 1 秒を切る** (W3 は約 2 秒)。
   出力のバイトは今と同じ (`rake test:editor_web` の比べ)
5. **始め方を 1 つに**: 手元で使う人のコマンドを 1 つにする (例: fmruby-web で `rake serve EDITOR_DIR=… GAME=…`)。
   エディタの文書 (tools/rpg_editor の README か doc の始め方) に書く。CRuby の server.rb の始め方は「試験の基準・
   古い形」として残す
6. **両方を保つ仕組み**:
   - エディタの側から 1 つのコマンドで mruby とブラウザの試験を流せるようにする (例: エディタの Rakefile に
     `rake rpg_editor:web`。fmruby-web が手元に無ければ飛ばすと言う)
   - エディタの文書に、中身の書き方の決まりを短く書く (中身は CRuby と PicoRuby の両方で動く書き方にする・使ってよい
     標準ライブラリの一覧・別のプロセスやスレッドを中身で使わない)

## 受け入れ条件

- 手元 (`rake serve` + ヘッドレスの Chromium) で、棚卸しで受け持つと決めた機能が全部動く。ランタイム (docker) で試すは、
  決まりの container 名・ポート (FMRB_APPS_CONTAINER・FMRB_APPS_PORT を自分用に。fmrb-apps-runtime は使わない) で
  star_well が起動するところまで (画面の写しで確かめる)。端末で試すは、端末が要るので、手伝い役が正しい命令を作るところまで
  (実際に端末へ送らない)
- 手伝い役が、合言葉の無い要求・別の Origin・一覧に無い処理を断る (試験)
- 焼く・出す前の確認の時間 (W3 の表と並べる)。出力は CRuby と同じバイト
- `rake test` (fmruby-web)・`rake test:browser`・作業木の `rake rpg_editor` (CRuby) が通る
- 公開版 (手伝い役なし) は今のまま (`rake test:studio_web` が通る)

## 触ってよい範囲

- fmruby-web の全部。コミットしてよい
- <family-mruby-apps の作業木 (dev/rpg-editor)> の tools/rpg_editor の中。コミットしてよい (`rpg_editor: …`)。画面の JS は変えないのが目標
- fmruby-core・<family-mruby-apps の checkout>・サイトの checkout は触らない。push しない。公開 (rake publish) はしない
- docker: 自分用の container 名とポートで。終わったら自分の container を止めて消す。他の container に触らない

## 止まる条件

- 棚卸しで「やめる」ものが出たとき
- 手伝い役に任意のコマンドやパスを通さないと作れない機能が出たとき
- 画面の JS を広く変える必要が出たとき
- 4 時間を超えるとき (途中までの形で返す)

## 決まり

- 報告は日本語の常体で doc/report/w6.md に置く。plan.md は触らない (親が直す)
- 動く所まで進むたびにコミットする (途中で止まったときに失うものを減らす)
- コミットのトレーラ: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` と
  `Claude-Session: https://claude.ai/code/session_01Ay4JVQtvCrK2E7qBG9KRWK`
- コードのコメントは英語・ASCII。個人の値 (ホーム以下の絶対パス・ホスト名など) をコミットに入れない
- 起こしたプロセスは自分の PID だけで止める (`pgrep -x 名前 -a`。`pgrep -f`・`ps | grep` は使わない)。ユーザのエディタの
  サーバ (別に動いている ruby) ・ブラウザ・sim に触らない。ポートは他と重ならないものを
- 一時の置き場は <一時の置き場>/w6/
