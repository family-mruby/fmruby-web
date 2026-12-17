# W1 の指示書: PicoRuby の木と gem の組み合わせ

> 計画: plan.md。下見の結果: report/w0.md (仕掛けと設定は tmp/w0/、git の外)

## 目的

fmruby-web が自分の PicoRuby の木を持ち、`rake setup` と `rake build` で、手元の mruby (ホスト用) とブラウザ用の
picoruby.wasm を同じ gem の組み合わせで作れるようにする。エディタの中身の試験のうち Prism を使わない部分が mruby で通る。

## やること

1. **PicoRuby の submodule**: fmruby-web に `picoruby/` として足す。指すコミットは fmruby-core の PicoRuby の木と同じ
   (`git -C <fmruby-core の checkout>/components/picoruby-esp32/picoruby rev-parse HEAD`)
2. **`rake setup`**: PicoRuby の要る submodule を初期化する (Funicular の `mrbgems/picoruby-funicular` を含む。木が記録して
   いるコミットのものを使う)。要らない submodule (pico-sdk・rp2040js など) は取らない。上流への差分は lib/upstream/ に
   差分のファイル (git apply) で置き、setup が当てる。当て直しても壊れない (2 回流して同じ) 形にする。fmruby-core の
   rakelib/setup.rake の `setup_patch` を読んで、要る部分だけ写す
   - 差分の 1 つ目: picoruby-wasm の正規表現を、自前の JS RegExp (`regexp.c`・`mrb_regexp_init`・add_conflict) から
     mruby-regexp に切り替える
   - spinel の submodule が要るなら取る (github.com/matz/spinel、PicoRuby の木が記録しているコミット)。picoruby-wasm.rb の
     `conf.aot` を外さずに済むならそうする
3. **ビルドの設定**: build_config/ に host 用と wasm 用の 2 つ。gem は W0 の cfg/w0-host.rb・w0-wasm.rb を元に、
   struct・set・strftime・regexp ほか W0 で足したもの。ホスト用は W0 と同じ (MRB_INT64・boxing なし) でよい。wasm 用の
   整数幅・boxing は picoruby-wasm のまま
4. **CRuby に寄せる gem** (lib/gems/ の自分の gem。エディタに依存しない形):
   - zlib: `Zlib.crc32`、`Zlib::Deflate.deflate`・`Zlib::Inflate.inflate` (chunky_png が使う範囲)。zlib の C を使い、
     **CRuby と同じバイトの deflate** になること (同じ入力・同じ圧縮の強さで CRuby の Zlib と一致を試験で確かめる)。
     emscripten は `-sUSE_ZLIB=1` が使える。ホスト用はシステムの zlib でよい
   - W0 の差し替え (tmp/w0/h/shims.rb): StringScanner・FileUtils と Dir.mktmpdir・Mutex と ConditionVariable (単一スレッド)・
     SecureRandom.hex・CGI.escape と escapeHTML・URI.decode_www_form(_component)・StringIO・Encoding.default_external=・
     Process.clock_gettime・`Kernel#load(path, mod)`・strftime の `%L`・`each_line(chomp:)`。gem の置き方 (1 つにまとめるか
     分けるか) は読んで決める。`require "fileutils"` などは何もしない形で通す (`require` が既にあればそれに合わせる)。
     rm_rf はシンボリックリンクの先を消さない
5. **試験**: `rake test` で、(a) 自分の gem の試験を CRuby と mruby の両方で流す、(b) エディタの中身の試験を W0 の仕掛け
   (tmp/w0/h/) を元に mruby で流す。(b) のエディタは <family-mruby-apps の作業木 (dev/rpg-editor)> (dev/rpg-editor) を読む。Prism は W0 と同じ
   仮の形 (CRuby で作った JSON) でよい。仕掛けは fmruby-web の test/ の下に置く
6. **エディタの側を寄せる** (<family-mruby-apps の作業木 (dev/rpg-editor)>、dev/rpg-editor に直接コミットしてよい。apps の件名は `rpg_editor: …`):
   balance_sim.rb の FakeStage に `def open(*) = nil`、試験の `lazy.flat_map` を mruby でも 2 値に分かれる書き方へ。
   `each_line(chomp:)`・`%L` は gem の側で直すならエディタは触らない。エディタの `rake rpg_editor` が CRuby で全部通る
   ことは保つ

## 受け入れ条件

- 空の clone で `rake setup && rake build` が通り、build/ にホスト用の mruby と picoruby.wasm ができる。`rake setup` を
  2 回流しても同じ
- `rake test`: 自分の gem の試験が CRuby と mruby の両方で通る。zlib の deflate が CRuby と同じバイト
- エディタの中身の試験を mruby で流して、W0 の 248 件より減らない。焼いた PNG のバイト一致の 5 件が通る見込み (zlib) なので、
  通った数と、残る失敗の一覧 (試験の仕掛けの限界・別のプロセス・web_try の作り直し) を出す
- エディタの `rake rpg_editor` (CRuby) が全部通る
- picoruby.wasm をヘッドレスの Chromium で読み込み、Funicular の最小のコンポーネント 1 つが描けて、`"a1" =~ /\A[a-z]\d\z/` と
  `Struct.new(:a).new(1).a` が動く (正規表現の切り替えの確認)

## 触ってよい範囲

- fmruby-web (<fmruby-web の checkout>) の全部。コミットしてよい (件名は `feat(setup): …` のような
  `<種類>(<場所>): <要約>`、英語。トレーラは下記)
- <family-mruby-apps の作業木 (dev/rpg-editor)> の上の 6 だけ
- **fmruby-core とその PicoRuby の木は読むだけ**。触らない。<family-mruby-apps の checkout> (ユーザの checkout) も触らない
- 取ってよい外のもの: PicoRuby の木が記録している submodule (GitHub の公開のもの)、emsdk の port の zlib
- 端末・sim・docker は使わない。push しない

## 止まる条件

- PicoRuby の上流の C を、差分で済まない規模で書き換える必要が出たとき
- Funicular の中心を書き換える必要が出たとき
- zlib の deflate が CRuby と同じバイトにならず、原因が分からないとき
- 3 時間を超えるとき (途中までの形で返す)

## 決まり

- 報告は日本語の常体で、本文として返す (ファイルに書けなければ親が置く)
- コミットのトレーラ:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` と
  `Claude-Session: https://claude.ai/code/session_01Ay4JVQtvCrK2E7qBG9KRWK`
- コードのコメントは英語・ASCII
- 個人の値 (ホーム以下の絶対パス・ホスト名など) をコミットに入れない。パスは相対か、手元に依らない書き方
- 起こしたプロセスは自分の PID だけで止める。`pgrep -x 名前 -a` の行から選び、`pgrep -f` や `ps | grep` は使わない
- build/ の大きい生成物は終わりに残してよい (fmruby-web の build/ は git の外)。木の外の一時の置き場は
  <一時の置き場>/w1/
