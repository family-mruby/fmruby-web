# R0 の指示書: 本物の rack・webrick・有名どころが PicoRuby でどこまで動くかの見込みと、ruby.wasm との比べ

> 計画: plan.md の「Rack と WEBrick の互換」(看板・配り方・段の分け方もそこ)

調べる段。互換の層はまだ作らない。結果を見てユーザが「何を看板の証拠にするか」と「本物を動かすか、自前の層か」を決める。

## やること

1. 次の上流のソース (pure Ruby の部分) を、fmruby-web の VM (ホストの mruby と、要ればブラウザの Worker) で読み込み、
   最小のアプリを動かしてみる。版は今の最新の安定版。取ってきたソースはリポジトリに入れない (作業用の一時の場所)
   - rack (Rack::Builder・Request・Response・Utils・Lint・MockRequest)
   - webrick と un.rb の `httpd` (`ruby -run -e httpd .` の中身)
   - Sinatra (+ Mustermann・Tilt・rack-protection) の 4 行のアプリ
   - Cuba、Roda の最小のアプリ (2026-12-19 ユーザの指示で外した。試さない)
2. それぞれについて、止まった所と足りない物を一覧にする (文法・組み込みのクラスとメソッド・正規表現・Encoding・Thread/Mutex・
   ObjectSpace・autoload・File/IO・require の解決・C 拡張への依存など)。直せば進むかを数か所試してよいが、深追いしない。
   1 つにつき「動いた / 何か所埋めれば動く見込み / 重すぎる」の見積もりと、埋める場所 (picoruby-cruby-compat・上流の差し込み・
   VM の改造) を書く
3. 比べ: ruby.wasm (公式の配布の、ブラウザで動かす最小の構成) と fmruby-web の picoruby.wasm で、
   - 読み込む大きさ (wasm と付随のファイル、圧縮あり・なし)
   - ページを開いてから Ruby が 1 行動くまでの時間 (headless の Chromium、新しいプロファイル、数回の中央値)
   - 最小の Rack アプリを 1 つ応答させた後のメモリ (VM のヒープと、Worker の使ったメモリの目安)
   ruby.wasm の側は npm か公式の CDN の配布物を使う。取ってきた物は一時の場所に置き、リポジトリに入れない
4. 本物の rack を PicoRuby で読んだときのメモリ (ヒープの増え) を測り、Modern の端末 (PSRAM・VM プール) に載るかの目安を書く

## 触ってよい範囲・止まる条件・決まり

- fmruby-web の main。コードの変更は試しだけで、残すなら別のコミット (コメントは ASCII だけ)。fmruby-core と family-mruby-apps は触らない
- 外から取ってくるソースや配布物は、取った URL と版を報告に書く。取った物は実行する前に中身を見る (インストールの台本は流さない)
- PC 固有の値をコミットに入れない。push しない
- 止まる条件: 3 時間を超えるとき、外のパッケージの導入に sudo が要るとき
- 報告は doc/report/r0.md (表で: 対象・結果・足りない物・見積もり。比べの数字。端末の目安。勧め)。コミットは英語の `docs(report): ...`
