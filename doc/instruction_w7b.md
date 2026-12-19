# W7b の指示書: 受け口のマージ、開発版の印、開発版の木を作る

> 計画: plan.md の「開発版の公開」。前の段: report/w7a.md

## やること

1. **fmruby-core**: feature/web-receive (29b7a70d) を develop にマージする (衝突は develop 側に合わせて解く)。
   `rake regress` を流す
2. **開発版の印** (fmruby-core のブラウザ版): 版の番号 (FMRB_OS_VERSION 3.5.3) は変えない。ページ (タイトル・
   版の表示) と OS の版の表示 (Config・about など、ブラウザ版で版を出している所) に「開発版 (develop の短いコミット)」
   を出す。公開のビルド (`rake wasm:site`) では出さず、開発版のビルドだけで出す (環境変数などで切り替える)。
   エディタの版の確かめ (STUDIO_MIN、os 3.5.3・receive 1) はそのまま通ること
3. **ビルドした PC の絶対パスを wasm から消す**: core_web.wasm に `__FILE__` の絶対パス (ユーザ名入り) が残る。
   wasm のビルドに `-ffile-prefix-map=<リポジトリの親>=.` 相当を足し、`strings core_web.wasm core_web.data` に
   ホームのパスが残らないことを確かめる。core_web.data の NSF (flash/usr/share/sounds/nsf、git に入っている物) は
   そのままでよい
4. **開発版の木**: develop (マージ後) で `rake setup && rake wasm:mruby` (印あり)。fmruby-web で
   `FMRB_CORE_DIR=<fmruby-core> EDITOR_DIR=<family-mruby-apps の作業木 (dev/rpg-editor)> rake pages`。`rake test:browser` と `test:play_web` を流す
5. 報告に、gh-pages の木の一覧と大きさ、私的な値の grep (木の全ファイルの strings) を書く

## 触ってよい範囲

- fmruby-core develop (本体の checkout。`git status` でユーザの変更を避ける。`rake clean_all` しない)、fmruby-web main
- **push しない、GitHub のリポジトリを作らない** (親がユーザに聞く)

## 止まる条件

- マージの衝突が受け口の動きに関わり、どちらに合わせるか決められないとき
- 開発版の印に、ブラウザ版以外 (端末・sim) の表示の変更が要るとき
- 3 時間を超えるとき

## 決まり

- 報告は日本語の常体で fmruby-web の doc/report/w7b.md (fmruby-core 側に書く物があれば core の doc/wasm/ の下)。
  plan.md には触らない
- コミット: fmruby-core は `feat(wasm): ...`・`build(wasm): ...`、英語の本文。トレーラは
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` と
  `Claude-Session: https://claude.ai/code/session_01Ay4JVQtvCrK2E7qBG9KRWK`
- 文書・コミットに実在の値を書かない。起こしたプロセスは自分の PID だけで止める (`pgrep -x 名前 -a`)
