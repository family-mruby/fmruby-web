# R1 の指示書: Rack 互換

> 計画: plan.md の「Rack と WEBrick の互換」

## やること

1. Rack の取り決めをブラウザの擬似サーバに載せる。アプリは `config.ru` で書く:
   - `run app`・`use Middleware, *args`・`map "/path" do ... end` (Rack::Builder)
   - env: `REQUEST_METHOD`・`PATH_INFO`・`SCRIPT_NAME`・`QUERY_STRING`・`CONTENT_TYPE`・`CONTENT_LENGTH`・`HTTP_*`・
     `rack.input` (read・rewind・gets・each)・`rack.errors`・`SERVER_NAME`・`SERVER_PORT`・`rack.url_scheme` など、
     Rack の SPEC が求めるもの
   - 応答: `[status, headers, body]`。body は each に答える物 (配列・each を持つ物・close があれば呼ぶ)
   - 小物: Rack::Request (params・GET・POST、application/x-www-form-urlencoded と JSON の本体)・Rack::Response・
     Rack::Utils (escape・unescape・parse_query・build_query)・Rack::Lint 相当の確かめ (試験用で足りる)・
     Rack::Static (サイトの中のファイル)・Rack::ContentLength・Rack::CommonLogger 相当の 1 行ログ
2. 置き場は環境の部品 (lib/、または web/ruby/lib/)。今のエディタ (FmrbWeb.app) は今のまま動くこと。
   Rack の層 (Builder・Request・Response・Utils・ミドルウェア) はブラウザに依らない部分と、擬似サーバにつなぐ部分を分ける。
   後で Family mruby の端末 (TCPServer の上の小さな HTTP サーバ) でも同じソースを使う (plan.md の R5)。写しを作らずに
   fmruby-core から使える置き方の案を報告に書く (実装は R5)
3. 試験: 同じ config.ru (見本を 2〜3 本、test/ の下) を、CRuby の本物の rack (+ 手元の rackup か Rack::MockRequest) と、
   この VM の両方に同じ要求を投げ、応答 (status・headers の要る所・body) が同じことを比べる。CRuby 側に rack の gem が
   無ければ入れ方を報告に書く (sudo は使わない、`gem install --user-install` まで)
4. ブラウザで 1 本動かす: `rake serve` などの手元のサーバで、config.ru の見本をブラウザの中で動かし、ページを開いて応答を確かめる
   (headless の Chromium は ~/.cache/ms-playwright にある)

## 触ってよい範囲・止まる条件・決まり

- fmruby-web の main。fmruby-core と family-mruby-apps は触らない。上流の picoruby (submodule) は直接触らず、
  既存の setup の仕組み (lib/upstream・setup_patch・setup_copy) を使う
- コードのコメントは ASCII だけ (公開リポジトリ)。PC 固有の値 (パス・ホスト) をコミットに入れない。push しない
- 止まる条件: PicoRuby の VM に足りない機能が見つかり、上流の差し込みが大きくなるとき (何が足りないかを報告)、
  エディタの動きが変わるとき、3 時間を超えるとき
- 報告は doc/report/r1.md。コミットは英語の `feat(rack): ...` など
