# fmruby-web

An environment that runs Ruby apps inside the browser, on PicoRuby.

The VM is PicoRuby.wasm (the mruby VM), with gems that bring it closer to
CRuby (Struct, Set, Regexp from mruby-regexp, strftime, zlib, and the Prism
syntax tree under the names of CRuby's prism gem). An app's Ruby runs in a
Web Worker behind a Service Worker, so the page's `fetch` reaches the app as
requests do a server; the app's files are kept in a folder of the user's PC.
The site is static files and uses no server.

The first app is the RPG editor of
[family-mruby-apps](https://github.com/family-mruby/family-mruby-apps)
(`tools/rpg_editor`), with the same Ruby source and page as on CRuby.
fmruby-web is part of [Family mruby](https://github.com/family-mruby/family-mruby).

[日本語](README.ja.md)

## Development build

A development build: https://family-mruby.github.io/fmruby-web/

- **Play**: an RPG made with the editor, sent to the browser build of Family
  mruby (the studio) and started there. It runs in PC browsers that have
  BroadcastChannel.
- **RPG editor**: open a game in a folder of your PC, edit it and try it in
  the browser. It uses the File System Access API, so it needs desktop
  Chromium (Chrome, Edge).
- **studio**: a development build of the browser build of Family mruby.
- **Ruby web apps** (`demos/`): rack, Sinatra and WEBrick, their upstream
  source unchanged, running on PicoRuby inside the tab: a config.ru
  playground, a small wiki (Sinatra), the examples of WEBrick's
  documentation, a TODO JSON API and its page. CRuby runs the same files with
  `rackup` or `ruby app.rb` (`web/demos/apps/`). Limits:
  - requests are answered one at a time (one VM)
  - a response sent bit by bit (chunked, SSE) arrives when it is complete
  - an app runs inside its tab; it is not a server on the network
  - no sessions or cookies (a Service Worker's response cannot set them)
  - an absolute path starting with `/` to the app itself leaves the site
  - tested in browsers on a PC

The development build's studio keeps its files in the same storage as the official
studio (`/studio/` of the same site): do not open both at once.

## Layout

| Path | What |
|---|---|
| `picoruby/` | PicoRuby (a submodule; `rake setup` takes the parts this build reads) |
| `lib/upstream/patch/` | our diffs on PicoRuby, applied by `rake setup` |
| `lib/gems/` | our gems: `picoruby-zlib`, `picoruby-prism-ast`, `picoruby-png-filter` |
| `build_config/` | the host mruby and picoruby.wasm, with the same gems |
| `web/` | the environment: `vm-worker.js` (the VM in a Worker), `sw.js` (the Service Worker), `host.js` (the page's side, the PC's folder), `ruby/` (the VM's side); `site.rb` builds an app's site, `serve.rb` serves one, `helper.rb` does what lies outside the page on your PC, `licenses.rb` gathers the licences of picoruby.wasm, `play.rb` and `pages/` make the development build's play and entry pages; `gems.json` pins the upstream gems a site carries (rack ...), `gems.rb` fetches them, `rack_site.rb` and `rack/` make a Rack app's site, `demos.rb` and `demos/` the demos of the development build (`demos/apps/`: the apps, `demos/pages/`: their pages) |
| `test/` | the gems on CRuby and on mruby, the editor's checks on mruby, the sites in headless Chromium |
| `doc/` | the plan and the reports of each step (Japanese) |

## Building

Needs Ruby 3.x with rake, git, [Emscripten](https://emscripten.org/) (emsdk)
for the wasm build, Node.js and a Chromium for the browser tests, and a
checkout of family-mruby-apps for the editor (`EDITOR_DIR=`, by default
`family-mruby-apps` beside this checkout). The VM's gem that brings it
closer to CRuby, `picoruby-cruby-compat`, is fmruby-core's (its `lib/gems`;
the boards' VM has it too): a checkout of
[fmruby-core](https://github.com/family-mruby/fmruby-core) beside this one
(`FMRB_CORE_DIR=` names another).

```
git clone https://github.com/family-mruby/fmruby-web.git
cd fmruby-web
rake setup                        # the PicoRuby submodules and our diffs
source /path/to/emsdk/emsdk_env.sh
rake build                        # build/host (mruby) and build/wasm (picoruby.wasm)
rake test                         # the gems on CRuby and mruby, the editor's checks on mruby,
                                  # test/rack's examples and the demos (web/demos/apps) on
                                  # CRuby's rack and on mruby
```

The editor in the browser:

```
rake site                         # build/site/rpg_editor: static files
rake serve                        # the same on http://localhost:8791/, with the helper
                                  # for what lies outside the page (STUDIO_DIST= a studio)
```

Publishing:

```
rake publish:build                # build/publish: studio/, rpg_editor/, play/
                                  # (FMRB_CORE_DIR= the fmruby-core whose studio is built,
                                  #  or STUDIO_DIST= one already built)
rake pages                        # build/pages: the above, the demos (demos/), the entry page
                                  # and the licences,
                                  # committed as the branch gh-pages (not pushed); its studio
                                  # is marked as a development build (FMRB_WEB_DEV=0: not)
rake serve:pages                  # build/pages on http://localhost:8793/fmruby-web/
```

A Rack app (its `config.ru`, read by rack in the VM) in the browser:

```
rake rack:serve APP=test/rack/form    # http://localhost:8794/ (PORT=); rake rack:site builds only
```

rack and erb are not in this repository: they are fetched from rubygems.org
at the versions and sha256 pinned in `web/gems.json` (into `build/gems/`).
Without the network, a copy of the `.gem` in `build/gems/cache/`, in a
directory named by `FMRB_GEM_CACHE`, or in CRuby's own gem cache is used
(`FMRB_GEM_OFFLINE=1` never goes to the network); a copy whose sha256 differs
stops the build.

Browser tests: `CHROME=<a Chromium or its headless shell> STUDIO_DIST=<a studio> rake test:browser`.

## License

MIT (see [LICENSE](LICENSE)). The sites carry the licences of what they are
made of in `licenses/` (PicoRuby, mruby, Prism, mbed TLS, zlib, Emscripten's
runtime and others: `web/licenses.rb` counts them from the build).
