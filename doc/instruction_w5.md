# W5 の指示書: 公開の用意と、ブラウザ版で足りない機能

> 計画: plan.md。前の段: report/w3.md

## 決まっていること (ユーザ、2026-12-16)

- 公開先は Family mruby のブラウザ版 (studio、family-mruby.github.io/studio/) と**同じ origin**。エディタは同じサイトの
  別の場所 (例: /rpg_editor/) に置く
- 戦闘バランスの乱数は **VM ごとに同じならよい** (手元版とブラウザ版で表が違ってよい)
- **公開 (サイトのリポジトリへの push・workflow) はこの段ではしない**。サイトに置く形を手元で作り、手元で同じ origin を
  再現して確かめるところまで。公開はユーザの許しを得て親が行う

## やること

1. **同じ origin の再現**: 手元のサーバで、studio (fmruby-core の `rake wasm:dist` の出力、wasm/build/dist) を /studio/ に、
   エディタのサイト (`rake site`) を /rpg_editor/ に、同時に配る (`rake serve` を広げるか、別の rake を作る)。
   サイトの本物の形は `rake wasm:site` の出力 (fmruby-core/rakelib の wasm:site を読む) に合わせる。
   Service Worker の scope がサイトの他の場所 (studio・console など) に及ばないこと
2. **ブラウザで試す**: エディタから、今開いているゲームを studio に入れて起動する
   - studio の /flash/home は IDBFS (fmruby-core wasm/web/main.js の 1394 行あたり)。エディタの今の手元版は
     「ブラウザ版でここから」でセーブを /flash/home に置き、kill してから起動し直している (tools/rpg_editor/lib/web_try.rb、
     fmruby-core の drive の口)
   - 同じ origin なら、エディタのページから studio のページへ (BroadcastChannel・postMessage・同じ IndexedDB など) で
     ファイルを渡して起動を頼める。**studio 側に小さな受け口を足す**のがよいか、IDBFS の中身を外から書くのがよいかを読んで
     決める (後者は emscripten の内部の形に頼るので避けたい)。studio 側を変えるなら fmruby-core の wasm/web/ に足し、
     fmruby-core の作業ブランチ (`feature/web-receive` など、develop から) にコミットする
   - 変わった所だけ送る・前のゲームを止めて起動し直す、は手元版 (web_try.rb) と同じ考えで
3. **戦闘バランスの実行**: ブラウザでは今「使えない」と答えている。VM の中で走らせる (別のスレッド・プロセスを使わない形)。
   重いので、要求の答えを長く止めないよう、別の Worker の VM で走らせるか、短く区切って進み具合を返す。画面の JS
   (balance.js) が期待する答えの形は変えない
4. **出す前の確認の「版」**: 一覧 (registry.json) を fetch で取って比べる (取る先は手元版が git で見ている物と同じ内容のもの。
   公開の場所を読んで決める)。取れないときは今の note のまま
5. **picoruby.wasm の Funicular**: 外した場合の大きさを測り、外すかを決めて報告に書く (外すなら外す。エディタは使わない)
6. **公開の形**: サイトのリポジトリ (`<サイトの checkout>`、読むだけ) の置き方に合わせて、
   `rake site` の出力をそこに置く手順 (rake のタスク) を作る。**実際にそのリポジトリへ書き込みはしない** (FMRB_SITE_DIR を
   一時の写しに向けて確かめる)

## 受け入れ条件

- 同じ origin の再現で、ヘッドレスの Chromium で次が通る (`rake test:browser` に足す):
  - エディタ (/rpg_editor/) で star_well を開き、「ブラウザで試す」で studio (/studio/) が起動して star_well のタイトルが出る
    (studio の画面を撮って確かめる。fmruby-core の drive の口か web の画面の写しで)
  - もう一度押すと、変わった所だけ送り、前のゲームを止めて起動し直す
  - 戦闘バランスの実行が答えを返し、同じ種で 2 回流すと同じ表 (VM の中で)
  - 出す前の確認の「版」が一覧と比べた結果になる
- studio の既存の動き (起動・作業フォルダ・設定) を壊していない: fmruby-core の `rake regress` (studio を変えた場合)
- `rake test` (fmruby-web) と、作業木の `rake rpg_editor` (CRuby) が通る
- 公開の手順 (rake のタスクと、親が流すコマンド) を報告に書く

## 触ってよい範囲

- fmruby-web の全部。コミットしてよい
- <family-mruby-apps の作業木 (dev/rpg-editor)> の tools/rpg_editor の中。コミットしてよい (`rpg_editor: …`)。画面の JS は変えないのが目標。変えるなら最小にし
  理由を書く
- fmruby-core の wasm/web/ と、その rake (wasm 関連) だけ。**本体の checkout (<fmruby-core の checkout>) では作業しない**
  (ユーザの別の作業とぶつかる)。変えるときは worktree を作る:
  `git -C <fmruby-core の checkout> worktree add <fmruby-core の作業木 (feature/web-receive)> -b feature/web-receive develop`、
  その中で `rake setup` してからビルド (`rake wasm:web`・`wasm:dist`、`source $EMSDK/emsdk_env.sh`)。件名は `feat(wasm): …` の形。
  終わったら worktree の build の大きい生成物は消す (worktree とブランチは残す)。sim・実機は使わない。
  studio を変えない場合は、本体の checkout の wasm/build/dist を読むだけで使ってよい
- サイトのリポジトリは読むだけ。push しない (どのリポジトリも)

## 止まる条件

- studio の受け口が、studio の既存の動き (作業フォルダ・保存) を変えないと作れないとき
- 画面の JS を広く変える必要が出たとき
- 4 時間を超えるとき (途中までの形で返す)

## 決まり

- 報告は日本語の常体で doc/report/w5.md に置く。plan.md は触らない (親が直す)
- コミットのトレーラ: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` と
  `Claude-Session: https://claude.ai/code/session_01Ay4JVQtvCrK2E7qBG9KRWK`
- コードのコメントは英語・ASCII。個人の値 (ホーム以下の絶対パス・ホスト名など) をコミットに入れない
- 起こしたプロセスは自分の PID だけで止める (`pgrep -x 名前 -a`。`pgrep -f`・`ps | grep` は使わない)。ユーザのエディタの
  サーバ・ブラウザ・sim には触らない。ポートは他と重ならないものを
- 一時の置き場は <一時の置き場>/w5/
