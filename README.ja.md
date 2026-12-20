# fmruby-web

PicoRuby で、Ruby のアプリをブラウザだけで動かす環境。

VM は PicoRuby.wasm (VM は mruby) で、CRuby に寄せる gem (Struct・Set・mruby-regexp の正規表現・strftime・zlib、
CRuby の prism gem と同じ名前の Prism の構文木) を足してある。アプリの Ruby は Service Worker の後ろの Web Worker で
動き、ページの `fetch` はサーバへの要求と同じ形でアプリに届く。アプリのファイルは使う人の PC のフォルダに置いたまま。
サーバは要らない (サイトは静的なファイルだけ)。

最初の実物は [family-mruby-apps](https://github.com/family-mruby/family-mruby-apps) の RPG エディタ
(`tools/rpg_editor`)。CRuby で動く Ruby をそのまま、画面もそのままで動かす。
[Family mruby](https://github.com/family-mruby/family-mruby) の一部。

[English](README.md)

## 開発版

開発版: https://family-mruby.github.io/fmruby-web/

- **遊ぶ**: エディタで作った RPG を、ブラウザ版の Family mruby (studio) に送って起動する。どのブラウザでも
- **RPG エディタ**: PC のフォルダのゲームを開いて直し、ブラウザで試す。Chromium のデスクトップ版 (Chrome・Edge) だけ
  (File System Access API を使うため)
- **studio**: Family mruby のブラウザ版の開発版
- **Ruby の Web アプリ** (`demos/`): 本物の rack・Sinatra・WEBrick が、タブの中の PicoRuby で動く。config.ru の遊び場・
  小さな Wiki (Sinatra)・WEBrick の文書の例・TODO の JSON API と画面。どれも、同じファイルが CRuby の `rackup` や
  `ruby app.rb` でも動く (`web/demos/apps/`)。できないこと: 要求は 1 つずつ (VM が 1 つ)、少しずつ返す応答
  (チャンク・SSE) は全部できてから返る、そのタブの中だけ (ネットワークのサーバではない)、セッションと Cookie は
  使えない (Service Worker の応答に付けられない)、`/` から始まる絶対パスでアプリ自身を指すとサイトの外に出る、
  PC のブラウザだけで試している

開発版の studio は、同じサイトの公式の studio (`/studio/`) と同じ保存域を使う。両方を同時に開かない。

## 構成

| 場所 | 中身 |
|---|---|
| `picoruby/` | PicoRuby (submodule。`rake setup` がこのビルドで読む部分だけ取る) |
| `lib/upstream/patch/` | PicoRuby への差分。`rake setup` が当てる |
| `lib/gems/` | 自前の gem: `picoruby-zlib`・`picoruby-prism-ast`・`picoruby-png-filter` |
| `build_config/` | ホストの mruby と picoruby.wasm。gem の組み合わせは同じ |
| `web/` | 環境: `vm-worker.js` (Worker の VM)・`sw.js` (Service Worker)・`host.js` (ページの側、PC のフォルダ)・`ruby/` (VM の側)。`site.rb` がアプリのサイトを作り、`serve.rb` が配り、`helper.rb` が PC でページの外の物を受け持つ。`licenses.rb` が picoruby.wasm のライセンスを集め、`play.rb` と `pages/` が開発版の遊ぶページと入口を作る。`gems.json` がサイトに入れる上流の gem (rack など) の版を固定し、`gems.rb` が取ってくる。`rack_site.rb` と `rack/` が Rack のアプリのサイトを作り、`demos.rb` と `demos/` が開発版の見本を作る (`demos/apps/` がアプリ、`demos/pages/` がそのページ) |
| `test/` | gem (CRuby と mruby)、エディタの試験 (mruby)、サイト (headless Chromium) |
| `doc/` | 計画と各段の報告 |

## ビルド

要るもの: Ruby 3.x と rake、git、wasm のビルドに [Emscripten](https://emscripten.org/) (emsdk)、ブラウザの試験に
Node.js と Chromium、エディタには family-mruby-apps の checkout (`EDITOR_DIR=`、既定はこの checkout の隣の
`family-mruby-apps`)。VM を CRuby に寄せる gem `picoruby-cruby-compat` は fmruby-core の `lib/gems` の物
(端末の VM も使う) なので、[fmruby-core](https://github.com/family-mruby/fmruby-core) の checkout をこの checkout の隣に
置く (`FMRB_CORE_DIR=` で別の場所)。

```
git clone https://github.com/family-mruby/fmruby-web.git
cd fmruby-web
rake setup                        # PicoRuby の submodule と差分
source /path/to/emsdk/emsdk_env.sh
rake build                        # build/host (mruby) と build/wasm (picoruby.wasm)
rake test                         # gem を CRuby と mruby で、エディタの試験を mruby で、
                                  # test/rack の見本と開発版の見本 (web/demos/apps) を CRuby の rack と mruby で
```

ブラウザのエディタ:

```
rake site                         # build/site/rpg_editor (静的なファイル)
rake serve                        # 同じものを http://localhost:8791/ で。ページの外の物は手伝い役が受け持つ
                                  # (STUDIO_DIST= で studio)
```

公開:

```
rake publish:build                # build/publish: studio/・rpg_editor/・play/
                                  # (FMRB_CORE_DIR= で studio を作る fmruby-core、
                                  #  STUDIO_DIST= なら作ってある studio)
rake pages                        # build/pages: 上に見本 (demos/)・入口・ライセンスを足し、gh-pages ブランチにコミット (push はしない)
                                  # (studio には開発版の印が付く。FMRB_WEB_DEV=0 なら付けない)
rake serve:pages                  # build/pages を http://localhost:8793/fmruby-web/ で
```

Rack のアプリ (その `config.ru` を VM の中の本物の rack が読む) をブラウザで:

```
rake rack:serve APP=test/rack/form    # http://localhost:8794/ (PORT=)。rake rack:site は作るだけ
```

rack と erb はこのリポジトリに入っていない。`web/gems.json` に固定した版と sha256 で rubygems.org から
取ってくる (`build/gems/` へ)。ネットに出られないときは、`build/gems/cache/`・`FMRB_GEM_CACHE` で
示したディレクトリ・CRuby の gem の置き場にある `.gem` の写しを使う (`FMRB_GEM_OFFLINE=1` ならネットに出ない)。
sha256 が合わない写しはビルドを止める。

ブラウザの試験: `CHROME=<Chromium か headless shell> STUDIO_DIST=<studio> rake test:browser`。

## ライセンス

MIT ([LICENSE](LICENSE))。サイトには、中に入っている物 (PicoRuby・mruby・Prism・mbed TLS・zlib・Emscripten の
ランタイムほか。`web/licenses.rb` がビルドから数える) のライセンスを `licenses/` に置く。
