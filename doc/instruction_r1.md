# R1 の指示書: 本物の rack をブラウザの擬似サーバで動かす

> 計画: plan.md の「Rack と WEBrick の互換」(R0 の結果と決定まで)。前の段: report/r0.md (足りない物と埋め方の一覧)

R0 で、上流の rack 3.2.9 は手を入れずに PicoRuby で動くと分かった。R1 では、試しの写しを本当の部品にし、
ブラウザの擬似サーバで config.ru を動かせるようにする。WEBrick・un.rb httpd・Sinatra は R2 で扱う (ここでは扱わない)。

## やること

1. **埋め草を部品にする**: report/r0.md の rack の分の写しを、picoruby-cruby-compat (lib/gems) に入れる。
   ほかのアプリにも効く形 (CRuby と同じ名前・引数・返す値) にし、部品ごとに host の試験を足す
   - URI は **VM の URI に足りない名前を足す** (ユーザ決定。CRuby の uri は読まない)
   - Encoding は **今の写しのまま** (ユーザ決定。VM の C は触らない)
   - Array#to_ary が無いため rack の ContentLength が黙って content-length を付けない件を直す
   - VM の C を触らないと埋まらない物 (File が Errno を出す、など) は、Ruby の側で埋められるならそうし、
     無理なら止まる条件に従う
2. **gem をサイトに入れる仕組み**: 上流の gem のソースはリポジトリに入れない。ビルドのときに版を固定して取り
   (rubygems.org、`gem fetch` 相当。版と sha256 をリポジトリの表に持ち、合わなければ止める)、
   サイトのバンドルに .rb と LICENSE を入れる。rack 3.2.9 から始める (R2 で webrick・sinatra などを同じ表に足す)。
   ネットに出られないときの扱い (手元の写しを使う) も決めて報告に書く
3. **擬似サーバと Rack をつなぐ**: 今の `FmrbWeb.app` (`call(req) -> [status, headers, body]`) の前に、要求を Rack の env に直し
   (`rack.input` など SPEC どおり)、config.ru を本物の Rack::Builder で読む層を置く。今のエディタ (RPG エディタを含む) の
   動きは変えない
4. **試験**: 見本の config.ru を 2〜3 本 (test/ の下。form の POST、map と use、Static を含む) 作り、
   ホストの mruby・ブラウザの Worker・CRuby の本物の rack の 3 か所に同じ要求を投げ、応答 (status・要る headers・body) が
   同じことを比べる試験を `rake` の試験に足す
5. **ブラウザで 1 本動かす**: 開発のサーバで config.ru の見本を開き、headless の Chromium で応答を確かめる

## 触ってよい範囲・止まる条件・決まり

- fmruby-web の main。fmruby-core と family-mruby-apps は触らない。上流の picoruby (submodule) は直接触らず、
  既存の setup の仕組み (lib/upstream・setup_patch・setup_copy) を使う
- コードのコメントは ASCII だけ (公開リポジトリ)。PC 固有の値 (パス・ホスト) をコミットに入れない。push しない
- 止まる条件: VM の C の改造が要るとき (何が足りないかを報告)、エディタの動きが変わるとき、
  gem のライセンスが同梱に合わないと分かったとき、3 時間を超えるとき
- 報告は doc/report/r1.md (入れた埋め草の一覧と置き場、gem の取り込みの仕組み、3 か所の比べの結果、読み込む大きさの増え、残り)。
  コミットは英語の `feat(rack): ...`・`feat(compat): ...` など
