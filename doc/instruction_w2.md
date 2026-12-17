# W2 の指示書: Prism の構文木の API

> 計画: plan.md。前の段: report/w1.md、下見: report/w0.md (仮の Prism 約 120 行は tmp/w0/h/、W1 で test/editor/ に写した)

## 目的

mruby (ホスト用と picoruby.wasm) で、CRuby の prism gem と同じ名前と形で Ruby のソースを構文木にして読めるようにする。
エディタの中身の試験を、仮の Prism (CRuby で作った JSON) を使わずに mruby で流して通す。

## やること

1. **版を揃える**: PicoRuby の木の libprism (mrbgems/mruby-compiler/lib/prism) は 2.1.0、この PC の CRuby の prism gem は 1.9.0。
   エディタが使う範囲 (ノード約 58 種、Location の start_offset・end_offset・start_line・slice、Visitor、compact_child_nodes、
   parse の結果の errors。エディタの lib/ を grep して数え直す) で、1.9.0 と 2.1.0 の差を調べる。
   - 差が無い (または API の層で吸収できる) なら、mruby の側は 2.1.0 の libprism の上に、CRuby 1.9.0 と同じ見え方を作る
   - 差があって、CRuby の側の prism gem を 2.1.0 に上げないと揃わないなら、**止まって返す** (この PC の Ruby の gem を
     入れ替えるかはユーザが決める)
2. **gem**: lib/gems/ に自分の gem (名前は読んで決める。picoruby-prism は上流に [WIP] があるので、ぶつからない名前か、
   上流のものを差分で置き換えるかを読んで決める)
   - C の側: libprism で parse し、ノードを Ruby のオブジェクトにする。ノードの種類・フィールド・述語 (`?` のもの) は
     prism の定義 (lib/prism の config.yml) から生成する (ERB などの生成の道具は CRuby で動かしてよい。生成物を
     コミットするか毎回作るかは読んで決める)
   - Ruby の側: `Prism.parse`・`parse_file` (使っていれば)、`ParseResult` (value・errors・success? など使っている所)、
     `Location`、`Visitor` (visit_* と visit_child_nodes)、`compact_child_nodes`・`child_nodes`、`type`、`slice`
   - mruby-compiler の libprism を、コンパイラと同じものを使い、2 つ目の写しを持たない
   - 文字の位置は CRuby と同じバイトの位置 (start_offset はバイト)
3. **試験**: `rake test:gems` に Prism の試験を足し、同じソースを CRuby の prism と mruby で parse して、木の形 (ノードの型・
   フィールド・位置) が一致することを確かめる (エディタの lib/ と試験のソース全部を材料にしてよい)
4. **エディタの中身の試験**: test/editor/ の仮の Prism (JSON) をやめ、mruby の Prism で流す。CRuby の側を流すのは基準を作るとき
   だけでよい (エディタの HEAD が変わらなければ前の結果を使う)。**`rake test` の日々の時間を W1 の約 9 分から縮める**
   (目安 5 分以内。縮まらなければ理由を書く)
5. ブラウザ: `rake test:browser` に、picoruby.wasm で短いソースを parse してノードの型と位置が CRuby と同じことの確認を足す

## 受け入れ条件

- `rake test:gems`: Prism の木の一致が CRuby と mruby で通る (材料のソースの数を出す)
- `rake test:editor`: 仮の Prism を使わずに、mruby で W1 の 253 件より減らない。known_failures.txt は増えない
- `rake test` の時間 (W1 は約 9 分) を出す
- `rake test:browser` が通る
- picoruby.wasm の大きさ (W1 は 2.88 MB) の増えを出す

## 触ってよい範囲

- fmruby-web の全部。コミットしてよい (`<種類>(<場所>): <要約>`、英語)
- <family-mruby-apps の作業木 (dev/rpg-editor)> は読むだけ (この段では変えない。変える必要が出たら、どこをなぜかを報告に書いて返す)
- fmruby-core・<family-mruby-apps の checkout> は触らない。push しない。この PC の Ruby の gem を入れ替えない

## 止まる条件

- 1 で CRuby の prism gem を上げないと揃わないと分かったとき
- libprism (上流) の C を差分で済まない規模で変える必要が出たとき
- 3 時間を超えるとき (途中までの形で返す)

## 決まり

- 報告は日本語の常体で本文として返す
- コミットのトレーラ: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` と
  `Claude-Session: https://claude.ai/code/session_01Ay4JVQtvCrK2E7qBG9KRWK`
- コードのコメントは英語・ASCII。個人の値 (ホーム以下の絶対パスなど) をコミットに入れない
- 起こしたプロセスは自分の PID だけで止める (`pgrep -x 名前 -a`。`pgrep -f`・`ps | grep` は使わない)
- 一時の置き場は <一時の置き場>/w2/
