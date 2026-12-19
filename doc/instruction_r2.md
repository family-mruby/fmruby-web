# R2 の指示書: WEBrick・`ruby -run -e httpd .`・Sinatra をブラウザの擬似サーバで動かす

> 計画: plan.md の「Rack と WEBrick の互換」。前の段: report/r0.md (WEBrick・Sinatra の足りない物)、report/r1.md (rack の層・gem の取り込み・3 か所の比べ)

## やること

1. **gem を足す**: web/gems.json に webrick 1.9.2・sinatra 4.2.2・mustermann 3.1.1・tilt 2.10.0・rack-protection 4.2.2 と、
   それらが要る物 (logger・base64 など、R0 で要った物) を足す。ライセンスを確かめて同梱する
2. **埋め草**: R0 の WEBrick・Sinatra の分 (Queue・Monitor・Gem::Version・rbconfig・HMAC・Socket の定数・String#encode・
   Thread.current・at_exit・`$0` など) を picoruby-cruby-compat に入れる。R1 と同じく CRuby と同じ名前・答えにし、試験を足す。
   VM の C は触らない
3. **WEBrick**: `require "webrick"` の HTTPServer を、ソケットを開かずに擬似サーバの要求を受ける形にする。上流のソースは変えず、
   読み込んだ後の差し込みは最小にし (R0 では 3 つ)、置き場と理由を書く。mount_proc・servlet (do_GET など)・FileHandler・POST
4. **`ruby -run -e httpd .`**: un.rb の httpd を、サイトの中のフォルダを配る形でブラウザで動かす (un.rb のソースのまま)
5. **Sinatra**: classic 形式の 4 行 (`require "sinatra"` と `get "/" do ... end`) と、Sinatra::Base の子の両方をブラウザで動かす。
   ルート・params・erb・halt・redirect・not_found・例外のページ
   - Service Worker の応答には Set-Cookie を付けられない (R1)。sessions を使う例は今は扱わず、できないことに書く
   - redirect を擬似サーバで正しく返す (R1 で確かめていない所)。Location を持つ 3xx をアプリのフレームが辿れるようにする
6. **試験**: R1 の 3 か所の比べ (CRuby・ホストの mruby・ブラウザの Worker) に、WEBrick・httpd・Sinatra の見本を足す
7. **大きさ**: Sinatra のアプリのサイトで、読み込む大きさ (gzip) と VM の用意の時間を、ソースのままと、前もって .mrb にした場合の両方で測る
   (.mrb の仕組みは作らなくてよい。手で作って比べるだけでよい)

## 触ってよい範囲・止まる条件・決まり

- R1 と同じ (fmruby-web の main だけ、上流の submodule は直接触らない、ASCII のコメント、PC 固有の値を入れない、push しない)
- 止まる条件: VM の C の改造が要るとき、上流の gem のソースを変えないと動かないとき、エディタの動きが変わるとき、3 時間を超えるとき
- 報告は doc/report/r2.md (埋め草、差し込み、3 か所の比べ、大きさと時間、できないこと、残り)。コミットは `feat(webrick): ...`・`feat(sinatra): ...` など
