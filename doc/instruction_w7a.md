# W7a の指示書: 公開できる形に整え、遊ぶページと Pages に置く道具を作る

> 計画: plan.md の「開発版の公開」

## やること

1. **公開できる形に整える** (fmruby-web)
   - LICENSE (MIT、著作者は fmruby-core の LICENSE や README と揃える。実在の個人名を新しく書き足さない。fmruby-core と
     family-mruby-apps の書き方を見て合わせる)
   - README.md: 何か (PicoRuby で、ブラウザだけで完結する環境)、構成、ビルドの仕方 (`rake setup` など)、開発版の URL
     (`https://family-mruby.github.io/fmruby-web/`)。英語の README.md と日本語の README.ja.md (公開リポジトリのコメントは
     ASCII だけ、日本語は README.ja.md だけ、の決まり)
   - 手元のパスを一般的な書き方に: Rakefile の既定 (`EDITOR_DIR = "<family-mruby-apps の作業木 (dev/rpg-editor)>"` など) は環境変数で渡す形か、
     隣の checkout を探す形に。doc/ の手元のパスは doc の中なら残してよいが、実在のユーザ名・ドメイン・IP・
     ホスト名・busid は無いこと (`git grep` で確かめる)。開発の公開先のドメインは書かない
   - コードのコメントが ASCII だけか確かめる (日本語のコメントがあれば英語に)。doc/ の日本語の文書はそのままでよい
   - 配る物のライセンス表示: site.rb (と publish:build) で、picoruby.wasm に入っている PicoRuby・mruby・prism・zlib ほか
     (lib/gems と使っている mrbgems を数える) の LICENSE を `licenses/` に写す
2. **遊ぶページ** (`play/` か入口の中): 「星灯りの井戸で遊ぶ」「竜の封印で遊ぶ」。押すと、静的に置いた rd_engine と
   ゲームのファイルを studio の受け口 (`?receive=`) に送って起動する (エディタの web/studio_try.rb・StudioTry と同じ手順を
   JS か、PicoRuby で)。ゲームのファイルは <family-mruby-apps の作業木 (dev/rpg-editor)> (dev/rpg-editor) の apps/rd_engine・star_well・rpg_demo から
   publish:build のときに写す (ストアの app_files と同じ範囲: art/・scenario/src/・doc/・tools/ は除く。.app.toml を読んで
   決める)。Chromium 以外 (Firefox・Safari) でも動く作りにする (File System Access を使わない)
3. **入口のページ** (`index.html`): 開発版であること、遊ぶ・エディタ・studio への入口、公式の studio と保存域を共有すること
   (両方を同時に開かない)、エディタは Chromium のデスクトップ版だけ、ソース (このリポジトリ) への案内。短く
4. **Pages に置く道具**: `rake pages` (仮): publish:build の出力 + 入口 + 遊ぶページ + licenses を 1 つの木にし、gh-pages
   ブランチ (orphan、履歴は 1 コミットずつ置き換えてよい) に入れる。GZIP は付けない。**push はしない** (W7b で親がする)
5. **確かめ**: 受け口つきの studio が要るので、今ある <fmruby-core の作業木 (feature/web-receive)>/wasm/build/dist (古いが受け口はある) で
   `rake serve` か同等で、入口・遊ぶページ (star_well が studio で起動する)・エディタが動くこと。`rake test`・
   `CHROME=... STUDIO_DIST=... rake test:browser` が通ること (CHROME は playwright の headless shell)

## 触ってよい範囲

- fmruby-web (main にコミット、push しない、GitHub のリポジトリも作らない)
- <family-mruby-apps の作業木 (dev/rpg-editor)> は読むだけ (ゲームのファイルを写す元)。<family-mruby-apps の checkout> は触らない
- fmruby-core は読むだけ (今、別のエージェントがエディタの直しで develop をビルドしている。fmruby-core で rake を流さない、
  build/・build-linux/ に触らない)

## 止まる条件

- 遊ぶページに studio 側 (fmruby-core) の変更が要るとき (受け口で足りないとき)
- 3 時間を超えるとき (途中までを返す)

## 決まり

- 報告は日本語の常体で doc/report/w7a.md。plan.md には触らない
- コミット: `feat(web): ...`・`docs: ...`・`build: ...`。トレーラは `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` と
  `Claude-Session: https://claude.ai/code/session_01Ay4JVQtvCrK2E7qBG9KRWK`
- 起こしたプロセスは自分の PID だけで止める (`pgrep -x 名前 -a`。`pgrep -f`・`ps | grep` は使わない)
