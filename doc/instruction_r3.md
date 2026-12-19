# R3 の指示書: Rack・WEBrick・Sinatra の見本を開発版のサイトに並べる

> 計画: plan.md の「Rack と WEBrick の互換」(看板・できないこと・配り方まで)。前の段: report/r1.md・r2.md

## やること

1. **見本を 4 つ作る** (ユーザが 4 つとも選んだ)。どれも本物の gem の上で動かし、同じものが CRuby の `rackup`・`ruby app.rb` でも動くこと
   1. **config.ru の遊び場**: 左で config.ru (と小さな public/) を書き、右でその場で動くページを見る。use (ミドルウェア) の例と、
      Sinatra の 4 行と `ruby -run -e httpd .` の例を選べる
   2. **小さな Wiki** (Sinatra): ページの作成・編集・一覧。中身は Markdown で、VM のファイルに残る (今ある保存の仕組みを使う。
      Studio の /home との共有は R4 で扱うので、ここでは置き場を 1 か所にまとめておく)
   3. **WEBrick の教科書の例**: WEBrick の README・文書にある mount_proc・servlet・FileHandler の例を、文字を変えずに動かす
      (取った元と版を見本に書く)
   4. **TODO の JSON API と画面**: GET/POST/DELETE の API と、それを使う 1 枚の画面 (fetch で API を呼ぶ)
2. **ページ**: 開発版のサイト (web/pages) の入口から見本へ行けるようにする。各見本のページに、何が動いているか
   (本物の rack 3.2.9・Sinatra 4.2.2・WEBrick 1.9.2 が、PicoRuby の wasm の中で、上流のソースのまま動いている) と、
   **できないこと** (要求は 1 つずつ、少しずつ返す応答はできない、そのタブの中だけ、セッションと Cookie、`/` から始まる絶対パス、
   PC のブラウザだけ) を短く書く。日本語と英語 (今の lang.js の仕組み)。言葉は「開発版」(「試し版」と書かない)
3. **ライセンス**: サイトの licenses/ に、使った gem と Ruby の COPYING・BSDL が載ることを確かめる
4. **試験**: 見本ごとに、R1・R2 と同じ 3 か所の比べ (CRuby・ホストの mruby・ブラウザ) に要求を足す。遊び場は、書いた config.ru が
   動くことを headless の Chromium で確かめる
5. **サイトを組む**: `rake pages` で開発版のサイトを組んでよい (gh-pages の ref が手元で書き換わる)。push と公開はしない
   (親がユーザの許可を得てから行う)

## 触ってよい範囲・止まる条件・決まり

- fmruby-web の main。fmruby-core と family-mruby-apps は触らない。上流の gem のソースは変えない
- コードのコメントは ASCII だけ。PC 固有の値をコミットに入れない。push しない
- 止まる条件: VM の C の改造が要るとき、上流の gem のソースを変えないと動かないとき、エディタの動きが変わるとき、
  見本の中身 (何を見せるか) を 4 つから変える必要が出たとき、3 時間を超えるとき
- 報告は doc/report/r3.md (見本ごとの中身と画面の写し、試験、大きさ、できないこと、残り)。コミットは `feat(demos): ...` など
