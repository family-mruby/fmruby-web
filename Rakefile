# fmruby-web: PicoRuby (mruby VM) for the host and for the browser, built
# from our own PicoRuby checkout with the same set of gems.
#
#   rake setup    the submodules this build reads, and our diffs on them
#   rake build    build/host (bin/picoruby, the host mruby) and
#                 build/wasm (bin/picoruby.js + picoruby.wasm)
#   rake test     our gems' tests on CRuby and on the host mruby, then the
#                 RPG editor's checks on the host mruby (test/editor), then
#                 the Rack examples and the demos on both (test/rack, web/demos/apps)
#   rake site     build/site/rpg_editor: the RPG editor in the browser (the
#                 VM in a Worker, web/), static files only
#   rake serve    the same, served on http://localhost:8791/ (PORT=) with the
#                 studio beside it and the helper for what lies outside the
#                 page (the editor on this PC: below)
#   rake publish  the studio, the editor and the play page built together and
#                 copied to FMRB_PUBLISH_DEST (rake publish:build, serve:publish: below)
#   rake pages    the same with the entry page and the licences, as the branch
#                 gh-pages (the trial site on GitHub Pages; not pushed)
#
# EDITOR_DIR= the RPG editor's checkout (family-mruby-apps beside this one
# by default).
#
# emsdk must be on PATH for the wasm build (source $EMSDK/emsdk_env.sh).
require "fileutils"
require "rbconfig"
require "etc"

ROOT = __dir__
PICORUBY_DIR = File.join(ROOT, "picoruby")
BUILD_DIR = File.join(ROOT, "build")

# The RPG editor's checkout (a checkout of family-mruby-apps; its
# tools/rpg_editor/web/site.json says what the browser build takes from it,
# its apps/ hold the games of the play page): EDITOR_DIR=, else
# family-mruby-apps beside this checkout. Passed on to the scripts the tasks
# run (test/editor/run.rb, test/gems/prism_compare.rb).
EDITOR_DIR = File.expand_path(ENV["EDITOR_DIR"] || File.join(ROOT, "..", "family-mruby-apps"))
ENV["EDITOR_DIR"] = EDITOR_DIR

def need_editor!(task)
  return if File.file?(File.join(EDITOR_DIR, "tools", "rpg_editor", "web", "site.json"))

  abort "#{task}: no RPG editor in #{EDITOR_DIR} (EDITOR_DIR= a checkout of family-mruby-apps with tools/rpg_editor/web)"
end

# The submodules of the PicoRuby checkout this build reads: the VM, the
# compiler (with its prism), the bin of mrbc, estalloc (picoruby-machine
# compiles it), Funicular (not in the wasm build since W5; kept for when an
# app draws with it), and Spinel for the AOT of Funicular's VDOM path.
# The others (pico-sdk, rp2040js, mrubyc, littlefs, regex_light) are left out.
PICORUBY_SUBMODULES = %w[
  mrbgems/picoruby-mruby/lib/mruby
  mrbgems/mruby-compiler
  mrbgems/mruby-bin-mrbc
  mrbgems/picoruby-machine/lib/estalloc
  mrbgems/picoruby-funicular
].freeze
SPINEL_SUBMODULE = "mrbgems/picoruby-aot/lib/spinel"

# A diff from lib/upstream/patch applied inside an upstream checkout (git
# apply), the way fmruby-core's rake setup does it. Does nothing when the
# tree already has it. A copy of what was applied is kept in
# tmp/applied_patches/, so when the diff itself is edited the old one is
# taken out first and the new one applied. Stops when it neither applies nor
# is applied, so a submodule move that reshapes the code is noticed.
def setup_patch(patch, dir)
  patch = File.expand_path(patch, ROOT)
  dir = File.expand_path(dir, ROOT)
  prefix = IO.popen(["git", "-C", dir, "rev-parse", "--show-prefix"], &:read).strip
  abort "setup: #{dir} is not the top of a checkout (#{patch})" unless prefix.empty? && $?.success?
  q = ->(file, *a) { system("git", "-C", dir, "apply", *a, file, out: File::NULL, err: File::NULL) }
  rel = dir.delete_prefix("#{ROOT}/")
  kept = File.join(ROOT, "tmp", "applied_patches", "#{rel.gsub(%r{[/.]+}, "_")}__#{File.basename(patch)}")
  keep = -> { FileUtils.mkdir_p(File.dirname(kept)); FileUtils.cp(patch, kept) }
  if q.call(patch, "--reverse", "--check")
    keep.call unless File.exist?(kept) && FileUtils.identical?(patch, kept)
    return
  end
  unless q.call(patch, "--check")
    old_ok = File.exist?(kept) && q.call(kept, "--reverse", "--check")
    abort "setup: #{patch} does not apply in #{rel}; refresh it against the submodule" unless old_ok
    q.call(kept, "--reverse") or abort "setup: taking the earlier #{File.basename(patch)} out of #{rel} failed"
    puts "setup: #{rel} (the earlier #{File.basename(patch)} taken out)"
    unless q.call(patch, "--check")
      q.call(kept)
      abort "setup: #{patch} does not apply in #{rel}; refresh it against the submodule"
    end
  end
  q.call(patch) or abort "setup: git apply #{patch} failed in #{rel}"
  keep.call
  puts "setup: #{rel} (#{File.basename(patch)} applied)"
end

# Spinel's `make deps` fetches the prism gem from rubygems.org into
# vendor/prism. The same gem, when CRuby has it installed, is copied from
# there instead; without it the build falls back to `make deps`.
def setup_spinel_prism
  spinel = File.join(PICORUBY_DIR, SPINEL_SUBMODULE)
  return if File.exist?(File.join(spinel, "vendor/prism/include/prism.h"))
  version = File.read(File.join(spinel, "Makefile"))[/^PRISM_VERSION \?= (\S+)/, 1]
  gem_dir = IO.popen([RbConfig.ruby, "-e", "print Gem::Specification.find_by_name('prism', '#{version}').gem_dir"],
                     err: File::NULL, &:read)
  unless $?.success? && File.exist?(File.join(gem_dir, "include/prism.h"))
    puts "setup: no prism #{version} gem here; Spinel's make deps will fetch it"
    return
  end
  dst = File.join(spinel, "vendor/prism")
  FileUtils.mkdir_p(dst)
  %w[include src config.yml].each { |e| FileUtils.cp_r(File.join(gem_dir, e), dst) if File.exist?(File.join(gem_dir, e)) }
  puts "setup: #{SPINEL_SUBMODULE}/vendor/prism (from the prism #{version} gem)"
end

desc "Fetch the PicoRuby submodules this build reads and apply our diffs"
task :setup do
  sh "git", "-C", ROOT, "submodule", "update", "--init", "picoruby"
  sh "git", "-C", PICORUBY_DIR, "submodule", "update", "--init", *PICORUBY_SUBMODULES
  sh "git", "-C", File.join(PICORUBY_DIR, "mrbgems/mruby-compiler"), "submodule", "update", "--init", "lib/prism"
  sh "git", "-C", PICORUBY_DIR, "submodule", "update", "--init", "--depth", "1", SPINEL_SUBMODULE
  setup_spinel_prism
  # picoruby-wasm: Regexp from mruby-regexp instead of the JS RegExp wrapper
  setup_patch "lib/upstream/patch/picoruby-wasm-regexp.patch", PICORUBY_DIR
  # picoruby-wasm: the build config's linker flags reach the link (zlib's
  # -sUSE_ZLIB=1), and no copy into npm/ unless PICORB_WASM_NPM_DIST is set
  setup_patch "lib/upstream/patch/picoruby-wasm-link.patch", PICORUBY_DIR
end

def picoruby_rake(config)
  env = { "MRUBY_CONFIG" => File.join(ROOT, "build_config", "#{config}.rb"), "MRUBY_BUILD_DIR" => BUILD_DIR }
  sh env, "rake", "-C", PICORUBY_DIR, "-j", Etc.nprocessors.to_s, "all"
end

namespace :build do
  desc "Build the host mruby (build/host/bin/picoruby)"
  task :host do
    picoruby_rake("host")
  end

  desc "Build picoruby.wasm (build/wasm/bin); emsdk on PATH"
  task :wasm do
    abort "build:wasm: emcc is not on PATH (source $EMSDK/emsdk_env.sh)" unless system("which emcc > /dev/null")
    picoruby_rake("wasm")
    # the licences of what went into it (web/licenses.rb), for the sites
    sh RbConfig.ruby, File.join(ROOT, "web", "licenses.rb"), File.join(BUILD_DIR, "wasm", "licenses")
  end
end

desc "Build the host mruby and picoruby.wasm"
task build: %w[build:host build:wasm]

HOST_RUBY = File.join(BUILD_DIR, "host", "bin", "picoruby")

namespace :test do
  desc "Our gems' tests on CRuby and on the host mruby; the Prism tree compared"
  task :gems do
    files = Dir[File.join(ROOT, "test", "gems", "*_test.rb")].sort
    sh RbConfig.ruby, File.join(ROOT, "test", "gems", "run.rb"), *files
    sh HOST_RUBY, File.join(ROOT, "test", "gems", "run.rb"), *files
    # the same sources parsed by CRuby's prism and by picoruby-prism-ast
    sh RbConfig.ruby, File.join(ROOT, "test", "gems", "prism_compare.rb"), HOST_RUBY
  end

  desc "The RPG editor's checks on the host mruby (EDITOR_DIR=its checkout)"
  task :editor do
    sh RbConfig.ruby, File.join(ROOT, "test", "editor", "run.rb")
  end

  desc "picoruby.wasm in headless Chromium: the DOM, Regexp, Struct, zlib, Prism; then test:editor_web, test:studio_web, test:newgame_web, test:helper_web, test:play_web, test:rack_web and test:demos_web (CHROME=browser binary)"
  task :browser do
    require "json"
    abort "test:browser: set CHROME to a Chromium (headless shell) binary" unless ENV["CHROME"]
    out = IO.popen(["node", File.join(ROOT, "test", "browser", "drive.mjs")], &:read)
    puts out
    json = out.lines.find { |l| l.start_with?("{") } or abort "test:browser: no result"
    r = JSON.parse(json)
    zexp = File.read(File.join(ROOT, "test", "gems", "zlib_expected.txt"))[/^text 9 (\h+)$/, 1]
    # check.rb's Prism walk, with CRuby's prism
    require "prism"
    walk = lambda do |n, acc|
      l = n.location
      acc << "#{n.type} #{l.start_offset}+#{l.length} #{l.start_line}:#{l.start_column}"
      n.compact_child_nodes.each { |c| walk.call(c, acc) }
      acc
    end
    pexp = walk.call(Prism.parse("s = \"\u3042\"\nfoo(:bar, 1) unless s.empty?\n").value, [])
    want = {
      "dom" => "Hello 1", "funicular" => false, "regexp" => 0, "regexp_miss" => "nil", "regexp_capture" => %w[key val],
      "scan" => [%w[a 1], %w[b 2], %w[c 3]], "struct" => 1, "set" => 2, "strftime" => "123",
      "crc32" => 0xCBF43926, "deflate_text_9" => zexp, "inflate" => true, "strscan" => ["ab", 1, "12"],
      "prism" => pexp
    }
    bad = want.reject { |k, v| r[k] == v }
    bad.each { |k, v| puts "test:browser: #{k} = #{r[k].inspect}, want #{v.inspect}" }
    abort "test:browser: #{bad.size} wrong" unless bad.empty?
    puts "test:browser: ok (#{want.size} checks)"
    Rake::Task["test:editor_web"].invoke
    Rake::Task["test:studio_web"].invoke
    Rake::Task["test:newgame_web"].invoke
    Rake::Task["test:helper_web"].invoke
    Rake::Task["test:play_web"].invoke
    Rake::Task["test:rack_web"].invoke
    Rake::Task["test:demos_web"].invoke
  end
end

SITE_DIR = File.join(BUILD_DIR, "site", "rpg_editor")

def build_site(checkout, out)
  need_editor!("site") if checkout == EDITOR_DIR
  sh RbConfig.ruby, File.join(ROOT, "web", "site.rb"), File.join(checkout, "tools", "rpg_editor", "web", "site.json"),
     checkout, out
end

desc "Build the RPG editor in the browser into build/site/rpg_editor (EDITOR_DIR=its checkout)"
task :site do
  build_site(EDITOR_DIR, SITE_DIR)
end

# ---- the editor on this PC -------------------------------------------------
#
# rake serve: the editor of EDITOR_DIR as the browser version, for use on
# this PC: open http://localhost:8791/ (PORT=) in Chromium. The same site as
# the one put on the internet, and beside it what only this PC has:
#   - the helper (web/helper.rb, in the same process): what the editor's
#     site.json names (its "helper"): the runtime (docker) of EDITOR_DIR's
#     tools/fmrb_dev (its .env: FMRB_APPS_CONTAINER, FMRB_APPS_PORT, FMRB_DEB),
#     git there, its .work/rpg_editor/. Only pages this server hands out
#     learn its token.
#   - the studio (the browser build of Family mruby the editor's "try in the
#     browser" sends games to) at /studio/, beside the editor at /rpg_editor/,
#     as the two are published: STUDIO_DIST= its wasm:dist, else
#     FMRB_CORE_DIR= (default: the fmruby-core beside this checkout)'s
#     wasm/build/dist. Linked, not copied.
SERVE_DIR = File.join(BUILD_DIR, "serve")

desc "The editor (EDITOR_DIR=) as the browser version on this PC, with its helper: http://localhost:8791/ (PORT=, STUDIO_DIST=)"
task serve: :site do
  require "json"
  rm_rf SERVE_DIR
  mkdir_p SERVE_DIR
  ln_s SITE_DIR, File.join(SERVE_DIR, "rpg_editor")
  dist = File.expand_path(ENV["STUDIO_DIST"] || File.join(ENV["FMRB_CORE_DIR"] || File.join(ROOT, "..", "fmruby-core"), "wasm", "build", "dist"))
  if File.file?(File.join(dist, "index.html"))
    ln_s dist, File.join(SERVE_DIR, "studio")
    mouth = File.read(File.join(dist, "main.js")).include?("RECEIVE_VERSION")
    puts "serve: the studio from #{dist}#{mouth ? '' : ' (it has no mouth for the editor: "try in the browser" will say so; STUDIO_DIST= names another)'}"
  else
    puts "serve: no studio in #{dist} (STUDIO_DIST=): \"try in the browser\" will not find it"
  end
  site = JSON.parse(File.read(File.join(EDITOR_DIR, "tools", "rpg_editor", "web", "site.json")))
  args = [SERVE_DIR, ENV["PORT"] || "8791", "/", "--home", "rpg_editor/"]
  args += ["--helper", File.join(EDITOR_DIR, site["helper"]), EDITOR_DIR] if site["helper"] && ENV["HELPER"] != "0"
  sh RbConfig.ruby, File.join(ROOT, "web", "serve.rb"), *args
end

# ---- publishing: the editor beside the studio ---------------------------------
#
# The editor sends games to the browser build of Family mruby (the studio)
# of the same origin, at ../studio/ from its own top; the studio must have
# the mouth that takes them (fmruby-core wasm/web/main.js, ?receive=). Both
# are built here together, so the two put up are of one time:
#
#   build/publish/studio/       fmruby-core's rake wasm:dist (the release bundle)
#   build/publish/rpg_editor/   rake site, and fmrb-publish.json (what was built from)
#   build/publish/play/         the play page (web/play.rb): the games of EDITOR_DIR's
#                               apps/, sent to ../studio/ and started there
#
# Every URL in them is relative, so they may sit under any path
# (/studio/ and /rpg_editor/ of a site, or /fmrb/dev/studio/ ...).
#
#   rake publish:build      FMRB_CORE_DIR= the fmruby-core checkout (default: beside
#                           this one) whose studio is built; STUDIO_DIST= a studio
#                           already built (its wasm/build/dist) instead
#   rake publish            the same, then copied with rsync to FMRB_PUBLISH_DEST
#                           (a directory, or host:path): DEST/studio/,
#                           DEST/rpg_editor/ and DEST/play/, each made the same as the built one
#                           (nothing else in DEST is touched). GZIP=1 adds .gz copies
#                           for nginx's gzip_static
#   rake serve:publish      build/publish served under PREFIX= (default /fmrb/dev/), PORT=
PUBLISH_DIR = File.join(BUILD_DIR, "publish")
PUBLISH_PARTS = %w[studio rpg_editor play].freeze

# "3.5.3" or "3.5.3 (dev 1a2b3c4d)", from fmrb-publish.json
def studio_label(json)
  os = json[/"os_version": "([^"]*)"/, 1]
  mark = json[/"dev_mark": "([^"]*)"/, 1]
  mark ? "#{os} (dev #{mark})" : os
end

def git_head(dir)
  sha = IO.popen(["git", "-C", dir, "rev-parse", "--short=12", "HEAD"], err: File::NULL, &:read).strip
  dirty = !IO.popen(["git", "-C", dir, "status", "--porcelain", "--untracked-files=no", "--ignore-submodules"], err: File::NULL, &:read).strip.empty?
  sha.empty? ? nil : "#{sha}#{dirty ? '+changes' : ''}"
end

namespace :publish do
  desc "Build the studio, the editor and the play page together into build/publish (FMRB_CORE_DIR=, STUDIO_DIST=, EDITOR_DIR=)"
  task :build do
    require "json"
    dist = ENV["STUDIO_DIST"]
    core = File.expand_path(ENV["FMRB_CORE_DIR"] || File.join(ROOT, "..", "fmruby-core"))
    unless dist
      abort "publish: emcc is not on PATH (source $EMSDK/emsdk_env.sh)" unless system("which emcc > /dev/null")
      abort "publish: #{core} is not a fmruby-core checkout (FMRB_CORE_DIR=)" unless File.file?(File.join(core, "rakelib", "wasm.rake"))
      sh "rake", "-C", core, "wasm:release_bundle", "wasm:dist"
      dist = File.join(core, "wasm", "build", "dist")
    end
    dist = File.expand_path(dist)
    main = File.join(dist, "main.js")
    abort "publish: no studio in #{dist}" unless File.file?(main) && File.file?(File.join(dist, "index.html"))
    unless File.read(main).include?("RECEIVE_VERSION")
      abort "publish: the studio in #{dist} has no mouth for the editor (?receive=); build it from a fmruby-core " \
            "that has it (feature/web-receive, then develop)"
    end
    os = File.read(File.join(dist, "index.html"))[/window\.FMRB_OS_VERSION = '([^']*)'/, 1].to_s
    # A trial studio (fmruby-core's FMRB_WEB_DEV=1) carries the commit it was built from
    mark = File.read(File.join(dist, "index.html"))[/window\.FMRB_DEV_MARK = '([^']*)'/, 1].to_s
    rm_rf PUBLISH_DIR
    mkdir_p PUBLISH_DIR
    cp_r dist, File.join(PUBLISH_DIR, "studio")
    Dir[File.join(PUBLISH_DIR, "studio", "*.gz")].each { |f| rm f }
    build_site(EDITOR_DIR, File.join(PUBLISH_DIR, "rpg_editor"))
    sh RbConfig.ruby, File.join(ROOT, "web", "play.rb"), EDITOR_DIR, File.join(PUBLISH_DIR, "play")
    File.write(File.join(PUBLISH_DIR, "rpg_editor", "fmrb-publish.json"), JSON.pretty_generate(
      "studio" => { "os_version" => os, "dev_mark" => (mark.empty? ? nil : mark),
                    "fmruby_core" => ENV["STUDIO_DIST"] ? nil : git_head(core) },
      "rpg_editor" => git_head(EDITOR_DIR), "fmruby_web" => git_head(ROOT)
    ) + "\n")
    total = Dir.glob(File.join(PUBLISH_DIR, "**", "*")).select { |f| File.file?(f) }.sum { |f| File.size(f) }
    puts "publish: #{PUBLISH_DIR} (studio: Family mruby #{os}#{mark.empty? ? '' : " dev #{mark}"}; #{(total / 1048576.0).round(2)} MB)"
  end
end

desc "Build the studio, the editor and the play page together and copy them to FMRB_PUBLISH_DEST (a directory or host:path)"
task publish: "publish:build" do
  dest = ENV["FMRB_PUBLISH_DEST"].to_s
  abort "publish: set FMRB_PUBLISH_DEST (a directory, or host:path; DEST/studio, DEST/rpg_editor and DEST/play are written)" if dest.empty?
  if ENV["GZIP"] == "1"
    Dir.glob(File.join(PUBLISH_DIR, "**", "*.{wasm,data,js,bundle,json,html}")).each { |f| sh({ "GZIP" => nil }, "gzip", "-9", "-k", "-f", f) } # gzip reads $GZIP as its own options
  end
  remote = dest.match?(%r{\A[^/]+:})
  mkdir_p dest unless remote
  PUBLISH_PARTS.each do |part|
    sh "rsync", "-a", "--delete", "#{File.join(PUBLISH_DIR, part)}/", "#{dest.chomp('/')}/#{part}/"
  end
  puts "publish: #{PUBLISH_DIR} -> #{dest} (#{PUBLISH_PARTS.join(', ')})"
end

# ---- the trial site on GitHub Pages -------------------------------------------
#
# rake pages: rake publish:build's tree with the entry page (web/pages/), the
# licences of everything in it, and .nojekyll, as build/pages; then that tree
# as the one commit of the branch gh-pages (made from nothing each time, with
# no parent: the branch keeps no history). The working tree and the current
# branch are not touched. Nothing is pushed; no .gz copies (Pages compresses).
#
#   build/pages/index.html      the entry: play, the editor, the studio, the source
#   build/pages/{studio,rpg_editor,play}/
#   build/pages/demos/          the Ruby web apps (web/demos.rb): the config.ru
#                               playground, a wiki, WEBrick's examples, a TODO API
#   build/pages/licenses/       picoruby.wasm's (build/wasm/licenses), the gems'
#                               the editor and the demos carry, this repository's, the editor's
#                               and its games' (family-mruby-apps' LICENSE, the
#                               games' art credits), fmruby-core's (the studio),
#                               and index.html listing them
#
#   rake pages              FMRB_CORE_DIR=, STUDIO_DIST=, EDITOR_DIR= as publish:build;
#                           PAGES_BRANCH= (default gh-pages)
#   rake serve:pages        build/pages served under PREFIX= (default /fmruby-web/), PORT=
PAGES_DIR = File.join(BUILD_DIR, "pages")

def pages_licenses(dir)
  require "cgi"
  mkdir_p dir
  cp_r File.join(PUBLISH_DIR, "rpg_editor", "licenses", "."), dir
  notes = File.read(File.join(dir, "README.txt"))
  extra = []
  add = lambda do |from, name, what|
    return puts("pages: no #{from} (#{what}); left out") unless File.file?(from)

    cp from, File.join(dir, name)
    extra << "#{name}\n    #{what}\n"
  end
  add.call(File.join(EDITOR_DIR, "LICENSE"), "family-mruby-apps-LICENSE.txt", "family-mruby-apps: the RPG editor (rpg_editor/) and the games (play/)")
  Dir[File.join(PUBLISH_DIR, "play", "games", "*")].sort.each do |g|
    id = File.basename(g)
    next unless File.file?(File.join(EDITOR_DIR, "apps", id, "art", "CREDITS.md")) # an engine has no pictures of its own

    add.call(File.join(EDITOR_DIR, "apps", id, "art", "CREDITS.md"), "#{id}-art-CREDITS.md", "the pictures of #{id} (play/games/#{id}/)")
  end
  core = File.expand_path(ENV["FMRB_CORE_DIR"] || File.join(ROOT, "..", "fmruby-core"))
  add.call(File.join(core, "LICENSE"), "fmruby-core-LICENSE.txt", "fmruby-core: the studio (studio/)")
  # the upstream gems of the demos (and Ruby's lib they read: un.rb ...)
  demos = File.join(PAGES_DIR, "demos", "licenses")
  if File.directory?(demos)
    require_relative "web/demos"
    FmrbDemos.gem_licenses.each { |name, what| add.call(File.join(demos, name), name, what) }
  end
  File.write(File.join(dir, "README.txt"), notes.sub("in picoruby.wasm and picoruby.js", "of this site") + extra.join)
  items = File.read(File.join(dir, "README.txt")).scan(/^(\S+)\n    (.+)$/)
  li = items.map { |n, w| "<li><a href=\"#{CGI.escapeHTML(n)}\">#{CGI.escapeHTML(n)}</a><br>#{CGI.escapeHTML(w)}</li>" }
  li += Dir.children(dir).sort.reject { |n| n == "README.txt" || n == "index.html" || items.any? { |i, _| i == n } }
            .map { |n| "<li><a href=\"#{CGI.escapeHTML(n)}\">#{CGI.escapeHTML(n)}</a></li>" }
  File.write(File.join(dir, "index.html"), <<~HTML)
    <!DOCTYPE html>
    <html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Licenses</title><link rel="stylesheet" href="../style.css"></head>
    <body><main><h1>Licenses</h1>
    <p class="muted">The licences of the software and the pictures on this site. <a href="../">Back</a></p>
    <ul>
    #{li.join("\n")}
    </ul></main></body></html>
  HTML
end

namespace :pages do
  # The trial site's studio is a development build and says so (fmruby-core's
  # FMRB_WEB_DEV=1: "dev <commit>" on the page and in the OS version it shows).
  # FMRB_WEB_DEV=0 builds it without the mark.
  task :dev_mark do
    ENV["FMRB_WEB_DEV"] ||= "1"
  end
end

desc "Build the trial site (publish:build, the entry page, licences) into build/pages and commit it as gh-pages (no push)"
task pages: ["pages:dev_mark", "publish:build"] do
  require "tmpdir"
  rm_rf PAGES_DIR
  mkdir_p PAGES_DIR
  PUBLISH_PARTS.each { |part| cp_r File.join(PUBLISH_DIR, part), File.join(PAGES_DIR, part) }
  Dir[File.join(PAGES_DIR, "**", "*.gz")].each { |f| rm f }
  %w[index.html style.css lang.js].each { |f| cp File.join(ROOT, "web", "pages", f), PAGES_DIR }
  # the Ruby web apps (Rack, Sinatra, WEBrick) on the upstream gems
  sh RbConfig.ruby, File.join(ROOT, "web", "demos.rb"), File.join(PAGES_DIR, "demos")
  # Pages runs Jekyll unless told not to, and Jekyll drops names that start with _
  touch File.join(PAGES_DIR, ".nojekyll")
  pages_licenses(File.join(PAGES_DIR, "licenses"))
  files = Dir.glob(File.join(PAGES_DIR, "**", "*"), File::FNM_DOTMATCH).select { |f| File.file?(f) }
  total = files.sum { |f| File.size(f) }
  big = files.max_by { |f| File.size(f) }
  puts "pages: #{PAGES_DIR} (#{files.size} files, #{(total / 1048576.0).round(2)} MB; the largest " \
       "#{big.delete_prefix("#{PAGES_DIR}/")} #{(File.size(big) / 1048576.0).round(2)} MB)"

  branch = ENV["PAGES_BRANCH"] || "gh-pages"
  Dir.mktmpdir("fmrb-pages-") do |tmp|
    env = { "GIT_INDEX_FILE" => File.join(tmp, "index") }
    gitdir = File.expand_path(IO.popen(["git", "-C", ROOT, "rev-parse", "--git-dir"], &:read).strip, ROOT)
    git = ["git", "-C", PAGES_DIR, "--git-dir", gitdir, "--work-tree", PAGES_DIR]
    sh env, *git, "add", "-A", "-f", "."
    tree = IO.popen(env, [*git, "write-tree"], &:read).strip
    abort "pages: git write-tree failed" unless $?.success? && !tree.empty?
    msg = "chore(pages): the trial site\n\nfmruby-web #{git_head(ROOT)}, the RPG editor #{git_head(EDITOR_DIR)}, " \
          "the studio #{studio_label(File.read(File.join(PUBLISH_DIR, 'rpg_editor', 'fmrb-publish.json')))}\n"
    commit = IO.popen(["git", "-C", ROOT, "commit-tree", tree, "-m", msg], &:read).strip
    abort "pages: git commit-tree failed" unless $?.success? && !commit.empty?
    sh "git", "-C", ROOT, "update-ref", "refs/heads/#{branch}", commit
    puts "pages: #{branch} = #{commit[0, 12]} (tree #{tree[0, 12]}; not pushed)"
  end
end

namespace :serve do
  desc "Serve build/pages under PREFIX= (default /fmruby-web/) on PORT= (default 8793)"
  task :pages do
    abort "serve:pages: run rake pages first" unless File.directory?(PAGES_DIR)
    sh RbConfig.ruby, File.join(ROOT, "web", "serve.rb"), PAGES_DIR, ENV["PORT"] || "8793", ENV["PREFIX"] || "/fmruby-web/"
  end

  desc "Serve build/publish under PREFIX= (default /fmrb/dev/) on PORT= (default 8792)"
  task :publish do
    abort "serve:publish: run rake publish:build first" unless File.directory?(PUBLISH_DIR)
    sh RbConfig.ruby, File.join(ROOT, "web", "serve.rb"), PUBLISH_DIR, ENV["PORT"] || "8792", ENV["PREFIX"] || "/fmrb/dev/"
  end
end

namespace :test do
  # The editor in the browser against the CRuby server: the same requests,
  # the game folders compared byte for byte, the times side by side. The
  # editor's HEAD is cloned (its checkout is never written).
  desc "The RPG editor in a Worker's VM vs server.rb (CHROME=browser binary, EDITOR_DIR=its checkout)"
  task :editor_web do
    require "json"
    abort "test:editor_web: set CHROME to a Chromium (headless shell) binary" unless ENV["CHROME"]
    work = File.join(ROOT, "tmp", "editor_web")
    co = File.join(work, "co")
    rm_rf work
    mkdir_p work
    need_editor!("test")
    sha = IO.popen(["git", "-C", EDITOR_DIR, "rev-parse", "HEAD"], &:read).strip
    sh "git", "clone", "-q", "--no-checkout", EDITOR_DIR, co
    sh "git", "-C", co, "checkout", "-q", sha
    game = File.join(work, "orig", "star_well")
    mkdir_p File.dirname(game)
    cp_r File.join(co, "apps", "star_well"), game
    site = File.join(work, "site")
    build_site(co, site)
    out = IO.popen(["node", File.join(ROOT, "test", "browser", "editor.mjs"), site, co, game, work], &:read)
    json = out.lines.find { |l| l.start_with?("{") } or abort "test:editor_web: no result\n#{out}"
    r = JSON.parse(json)
    puts "test:editor_web: editor #{sha[0, 12]}"
    b = r["web_boot"]
    puts "  first load: ready #{b['ready_from_navigation_ms']} ms from navigation (Service Worker #{b['sw_ms']}, " \
         "picoruby.wasm #{b['wasm_ms']}, bundles #{b['bundles_ms']} (#{b['bundle_files']} files), Ruby #{b['ruby_ms']}); " \
         "folder put in #{b['mount_ms']} ms, the editor's first /api/project answered #{b['first_project_after_mount_ms']} ms after"
    puts format("  %-12s %10s %10s", "request", "CRuby ms", "browser ms")
    r["cruby"]["t"].each { |k, v| puts format("  %-12s %10.1f %10.1f", k, v, r["web"]["t"][k]) }
    bad = []
    bad << "folders differ: #{r['diff'].join(', ')}" unless r["same"]
    bad << "no file written" if r["changed"].empty?
    bad << "the monster's picture: #{r['img'].inspect}" unless r["img"]["w"].to_i.positive?
    bad << "the picture's bytes differ" unless r["web"]["monster_png"]["sha"] == r["cruby"]["monster_png"]["sha"]
    bad << "bake: #{r['web']['bake']['output']}" unless r["web"]["bake"]["ok"]
    bad << "prestore: #{r['web']['prestore'].size} items, CRuby #{r['cruby']['prestore'].size}" unless r["web"]["prestore"].size == r["cruby"]["prestore"].size
    # the version too: the list fetched (?registry=) as CRuby reads it from git
    bad << "prestore differs from CRuby's" unless r["web"]["prestore"] == r["cruby"]["prestore"]
    bad << "guide #{r['web_only']['guide']}" unless r["web_only"]["guide"] == 200 && r["web_only"]["guide_html"]
    bad << "try #{r['web_only']['try']}" unless r["web_only"]["try"] == 422
    (r["web"]["prestore"] - r["cruby"]["prestore"]).each { |i| puts "  prestore differs: #{i} (CRuby: #{(r['cruby']['prestore'] - r['web']['prestore']).join(' / ')})" }
    bad.each { |m| puts "test:editor_web: #{m}" }
    abort "test:editor_web: #{bad.size} wrong" unless bad.empty?
    puts "test:editor_web: ok (#{r['changed'].size} files written, the same bytes as CRuby's: #{r['changed'].join(', ')})"
  end
end

namespace :test do
  # A game made in an empty folder from the editor's page (the form that
  # shows when the folder has no game; POST /api/new_here).
  desc "The editor makes a game in an empty folder (CHROME=)"
  task :newgame_web do
    abort "test:newgame_web: set CHROME to a Chromium (headless shell) binary" unless ENV["CHROME"]
    work = File.join(ROOT, "tmp", "newgame_web")
    co = File.join(work, "co")
    rm_rf work
    mkdir_p work
    need_editor!("test")
    sha = IO.popen(["git", "-C", EDITOR_DIR, "rev-parse", "HEAD"], &:read).strip
    sh "git", "clone", "-q", "--no-checkout", EDITOR_DIR, co
    sh "git", "-C", co, "checkout", "-q", sha
    pub = File.join(work, "pub")
    mkdir_p pub
    build_site(co, File.join(pub, "rpg_editor"))
    out = IO.popen(["node", File.join(ROOT, "test", "browser", "newgame.mjs"), pub, File.join(co, "apps", "star_well"), work, "-"], &:read)
    line = out.lines.find { |l| l.start_with?("test:newgame_web:") } or abort "test:newgame_web: no result\n#{out}"
    puts line
    abort unless line.include?(": ok ")
  end

  # The editor beside the studio, both under /fmrb/dev/ (rake publish's
  # shape): try in the browser twice, the balance twice with one seed, the
  # store's list, and the studio refused when too old or without the mouth.
  desc "The editor and the studio of one origin under a path (CHROME=, STUDIO_DIST= or FMRB_CORE_DIR=, NO_RECEIVE_DIST=)"
  task :studio_web do
    require "json"
    abort "test:studio_web: set CHROME to a Chromium (headless shell) binary" unless ENV["CHROME"]
    dist = File.expand_path(ENV["STUDIO_DIST"] || File.join(ENV["FMRB_CORE_DIR"] || File.join(ROOT, "..", "fmruby-core"), "wasm", "build", "dist"))
    mouth = File.file?(File.join(dist, "main.js")) && File.read(File.join(dist, "main.js")).include?("RECEIVE_VERSION")
    abort "test:studio_web: no studio with the mouth in #{dist}" if !mouth && ENV["STUDIO_DIST"]
    unless mouth
      puts "test:studio_web: skipped: no studio with the mouth for the editor in #{dist} (STUDIO_DIST= names one; " \
           "fmruby-core's wasm:dist from feature/web-receive or later)"
      next
    end
    none = ENV["NO_RECEIVE_DIST"] && File.expand_path(ENV["NO_RECEIVE_DIST"])
    abort "test:studio_web: #{none} has the mouth (NO_RECEIVE_DIST= is for one without)" if none && File.read(File.join(none, "main.js")).include?("RECEIVE_VERSION")
    work = File.join(ROOT, "tmp", "studio_web")
    co = File.join(work, "co")
    rm_rf work
    mkdir_p work
    need_editor!("test")
    sha = IO.popen(["git", "-C", EDITOR_DIR, "rev-parse", "HEAD"], &:read).strip
    sh "git", "clone", "-q", "--no-checkout", EDITOR_DIR, co
    sh "git", "-C", co, "checkout", "-q", sha
    pub = File.join(work, "pub")
    mkdir_p pub
    cp_r dist, File.join(pub, "studio")
    build_site(co, File.join(pub, "rpg_editor"))
    game = File.join(work, "orig", "star_well")
    mkdir_p File.dirname(game)
    cp_r File.join(co, "apps", "star_well"), game
    reg = File.join(work, "registry.json")
    File.write(reg, IO.popen(["git", "-C", co, "show", "HEAD:registry.json"], &:read))
    out = IO.popen(["node", File.join(ROOT, "test", "browser", "studio.mjs"), pub, game, work, reg, *none], &:read)
    json = out.lines.find { |l| l.start_with?("{") } or abort "test:studio_web: no result\n#{out}"
    r = JSON.parse(json)
    puts "test:studio_web: editor #{sha[0, 12]}, studio #{dist}"
    t1 = r["try1"]
    t2 = r["try2"]
    b = r["balance"]
    puts "  Service Worker scope #{r['sw_scope']}"
    puts "  try 1: #{t1['ms']} ms, #{t1['tabs']} tab: #{t1['log'].to_s.lines.last(4).join.strip}"
    puts "  try 2: #{t2['ms']} ms, #{t2['tabs']} tab: #{t2['log'].to_s.lines.last(4).join.strip}"
    puts "  pictures: #{work}/try1.png, try2.png"
    puts "  balance: #{b['first']['total']} groups in #{b['first']['seconds']} s and #{b['second']['seconds']} s, " \
         "the longest answer #{b['first']['longest_answer_ms']} ms, the same rows: #{b['same']}"
    puts "  prestore: #{r['prestore'].map { |i| "#{i['state']} #{i['label']} (#{i['detail']})" }.join(' / ')}"
    puts "  too old: #{r['old']['error']}"
    puts "  no mouth: #{r['none'] ? r['none']['error'] : '(skipped: NO_RECEIVE_DIST not given)'}"
    bad = []
    bad << "the Service Worker's scope #{r['sw_scope']}" unless r["sw_scope"] == "/fmrb/dev/rpg_editor/"
    bad << "try 1: #{t1['error']}" unless t1["ok"] && t1["log"].include?("を起動 (pid")
    bad << "try 1 sent nothing" unless t1["log"][/ファイル (\d+) 個を送った/, 1].to_i.positive?
    sent2 = t2["log"].to_s.lines.last(5).join
    bad << "try 2: #{t2['error']}" unless t2["ok"]
    bad << "try 2 did not stop the game before" unless sent2.include?("止めて開き直しました")
    n1 = t1["log"][/ファイル (\d+) 個を送った/, 1].to_i
    n2 = sent2[/ファイル (\d+) 個を送った/, 1].to_i
    bad << "try 2 sent #{n2} files (the first #{n1})" unless n2.positive? && n2 < n1 && sent2.include?("変わっていない")
    bad << "#{t2['tabs']} studio tabs after try 2" unless t2["tabs"] == 1
    bad << "no picture of the studio" unless t1["shot"] && t2["shot"]
    bad << "balance: #{b['first']['error'] || b['first']['state']}" unless b["first"]["state"] == "done" && b["first"]["rows"].to_i.positive?
    bad << "balance: the two runs differ" unless b["same"]
    v = r["prestore"].first
    bad << "prestore version: #{v.inspect}" unless v && v["state"] != "note"
    bad << "too old: #{r['old'].inspect}" unless !r["old"]["ok"] && r["old"]["error"].to_s.include?("古いので試せません")
    bad << "no mouth: #{r['none'].inspect}" if r["none"] && !(!r["none"]["ok"] && r["none"]["error"].to_s.match?(/受け取る(口|機能)が無い/))
    bad.each { |m| puts "test:studio_web: #{m}" }
    abort "test:studio_web: #{bad.size} wrong" unless bad.empty?
    puts "test:studio_web: ok"
  end
end

namespace :test do
  # The editor on this PC (rake serve's shape: serve.rb with the helper): a
  # save's backup kept on the PC, the version from git, try in the runtime
  # (RUNTIME=1 with FMRB_APPS_CONTAINER and FMRB_APPS_PORT of its own: the
  # runtime of a clone is started for it and removed after), a new game
  # refused where it would be lost, the bake and the pre-store check timed,
  # and the helper refusing what is not its page's.
  desc "The editor with rake serve's helper (CHROME=, EDITOR_DIR=; RUNTIME=1 with FMRB_APPS_CONTAINER, FMRB_APPS_PORT, FMRB_DEB)"
  task :helper_web do
    require "json"
    abort "test:helper_web: set CHROME to a Chromium (headless shell) binary" unless ENV["CHROME"]
    runtime = ENV["RUNTIME"] == "1"
    if runtime && (ENV["FMRB_APPS_CONTAINER"].to_s.empty? || ENV["FMRB_APPS_PORT"].to_s.empty? ||
                   ENV["FMRB_APPS_CONTAINER"] == "fmrb-apps-runtime")
      abort "test:helper_web: RUNTIME=1 needs FMRB_APPS_CONTAINER and FMRB_APPS_PORT of the test's own (not fmrb-apps-runtime)"
    end
    work = File.join(ROOT, "tmp", "helper_web")
    co = File.join(work, "co")
    rm_rf work
    mkdir_p work
    need_editor!("test")
    sha = IO.popen(["git", "-C", EDITOR_DIR, "rev-parse", "HEAD"], &:read).strip
    sh "git", "clone", "-q", "--no-checkout", EDITOR_DIR, co
    sh "git", "-C", co, "checkout", "-q", sha
    serve = File.join(work, "serve")
    build_site(co, File.join(serve, "rpg_editor"))
    site = JSON.parse(File.read(File.join(co, "tools", "rpg_editor", "web", "site.json")))
    game = File.join(work, "orig", "star_well")
    mkdir_p File.dirname(game)
    cp_r File.join(co, "apps", "star_well"), game
    fmrb_dev = File.join(co, "tools", "fmrb_dev.rb")
    out = nil
    begin
      if runtime
        t0 = Time.now
        sh RbConfig.ruby, fmrb_dev, "up"
        puts "test:helper_web: runtime #{ENV['FMRB_APPS_CONTAINER']} up in #{(Time.now - t0).round(1)} s"
      end
      # without RUNTIME, a container of a name no one uses: try must say it is not up
      env = runtime ? { "RUNTIME" => "1" } : { "RUNTIME" => "0", "FMRB_APPS_CONTAINER" => "fmrb-web-helper-test-none" }
      out = IO.popen([env, "node", File.join(ROOT, "test", "browser", "helper.mjs"), serve,
                      File.join(co, site["helper"]), co, game, work], &:read)
    ensure
      sh RbConfig.ruby, fmrb_dev, "down" if runtime
    end
    json = out.lines.find { |l| l.start_with?("{") } or abort "test:helper_web: no result\n#{out}"
    r = JSON.parse(json)
    t = r["times"]
    puts "test:helper_web: editor #{sha[0, 12]} on port #{r['port']} (the VM ready in #{r['boot']['ms']} ms at #{r['boot']['path']})"
    puts "  helper ops: #{r['page_config']['ops'].join(', ')}"
    puts "  backup: #{r['backup']['backup']} on the PC: #{r['backup']['on_pc']}, the text before: #{r['backup']['same_as_before']}"
    puts format("  bake %.0f ms (VM %.0f), again %.0f ms; pre-store check %.0f ms (VM %.0f), again %.0f ms (W3: 2,136 and 2,002)",
                t["bake_1"]["ms"], t["bake_1"]["vm"], t["bake_2"]["ms"], t["prestore_1"]["ms"], t["prestore_1"]["vm"], t["prestore_2"]["ms"])
    puts "  version: #{r['version_item']}"
    puts "  new game: #{r['new_game']['status']} #{r['new_game']['error']}"
    puts "  try 1: #{r['try1'].reject { |k, _| k == 'errors' }.to_json}"
    puts "  try 2: #{r['try2'].to_json}" if r["try2"]
    r["security"].each { |k, v| puts "  #{k}: #{v.is_a?(Hash) && v['status'] ? "#{v['status']} #{v['body']}" : v.to_json}" }
    bad = []
    bad << "the top: #{r['home']['status']}" unless r["home"]["status"] == 302
    bad << "the page has no helper" unless r["page_config"]["helper"]
    bad << "backup: #{r['backup'].inspect}" unless r["backup"]["on_pc"] && r["backup"]["same_as_before"]
    bad << "bake failed" unless r["bake_ok"]
    bad << "version: #{r['version_item'].inspect}" unless r["version_item"] && !r["version_item"].start_with?("note")
    bad << "new game: #{r['new_game'].inspect}" unless r["new_game"]["status"] == 422 && r["new_game"]["error"].to_s.include?("含むフォルダ")
    t1 = r["try1"]
    if runtime
      bad << "try 1: #{t1.inspect}" unless t1["status"] == 200 && t1["running"] && t1["sent_files"].to_i.positive? && t1["shot"]
      t2 = r["try2"] || {}
      bad << "try 2: #{t2.inspect}" unless t2["status"] == 200 && t2["running"] && t2["sent_files"].to_i < t1["sent_files"].to_i && t2["kept_on_pc"] && t2["shot"]
    else
      bad << "try without the runtime: #{t1.inspect}" unless t1["status"] == 422 && t1["error"].to_s.include?("not running")
    end
    s = r["security"]
    want = { "ok" => 200, "no_token" => 403, "wrong_token" => 403, "other_origin" => 403, "no_origin" => 403, "cross_site" => 403,
             "other_host" => 403, "other_host_site" => 403, "get" => 405, "no_op" => 404, "keep_up" => 422, "keep_abs" => 422,
             "keep_other" => 422, "stage_id" => 422, "put_up" => 422, "not_json" => 400 }
    want.each { |k, v| bad << "#{k}: #{s[k].inspect}, want #{v}" unless s[k]["status"] == v }
    bo = s["browser_other_origin"]
    bad << "another origin read the token: #{bo['site']}" unless bo["site"].start_with?("blocked")
    bad << "another origin called the helper: #{bo['helper']}" unless bo["helper"].start_with?("blocked")
    bad.each { |m| puts "test:helper_web: #{m}" }
    abort "test:helper_web: #{bad.size} wrong" unless bad.empty?
    puts "test:helper_web: ok"
  end
end

namespace :test do
  # The trial site of rake pages (build/pages), under /fmruby-web/ as Pages
  # serves it: the entry, play (star_well, then rpg_demo in the same studio
  # tab), a studio too old refused, the editor booting.
  desc "The trial site of rake pages: the entry, the play page, the editor (CHROME=)"
  task :play_web do
    require "json"
    abort "test:play_web: set CHROME to a Chromium (headless shell) binary" unless ENV["CHROME"]
    unless File.file?(File.join(PAGES_DIR, "play", "games.json"))
      puts "test:play_web: skipped: no #{PAGES_DIR} (rake pages first)"
      next
    end
    work = File.join(ROOT, "tmp", "play_web")
    rm_rf work
    mkdir_p work
    out = IO.popen(["node", File.join(ROOT, "test", "browser", "play.mjs"), PAGES_DIR, work], &:read)
    json = out.lines.find { |l| l.start_with?("{") } or abort "test:play_web: no result\n#{out}"
    r = JSON.parse(json)
    p1 = r["play1"]
    p2 = r["play2"]
    puts "test:play_web: entry cards #{r['entry']['cards'].join(' ')}; links #{r['links'].map { |k, v| "#{k} #{v}" }.join(', ')}"
    puts "  buttons: #{r['buttons'].join(' / ')}"
    puts "  play 1: #{p1['state']} in #{p1['ms']} ms, #{p1['tabs']} tab: #{p1['log'].to_s.lines.last(2).join.strip}"
    puts "  play 2: #{p2['state']} in #{p2['ms']} ms, #{p2['tabs']} tab: #{p2['log'].to_s.lines.last(3).join.strip}"
    puts "  pictures: #{work}/play1.png, play2.png"
    puts "  too old: #{r['old']['error']}"
    puts "  editor: the VM ready in #{r['editor']['boot_ms']} ms, Service Worker scope #{r['editor']['sw_scope']}"
    bad = []
    bad << "entry cards #{r['entry']['cards']}" unless r["entry"]["cards"] == %w[play/ rpg_editor/ studio/ demos/]
    r["links"].each { |k, v| bad << "#{k}: #{v}" unless v == 200 }
    bad << "play 1: #{p1['error']}" unless p1["state"] == "done" && p1["pid"]
    bad << "play 1: #{p1['tabs']} studio tabs" unless p1["tabs"] == 1
    bad << "play 2: #{p2['error']}" unless p2["state"] == "done" && p2["pid"]
    bad << "play 2 did not stop the game before" unless p2["log"].to_s.match?(/(Stopped|止めました).*\(pid #{p1['pid']}\)/)
    bad << "play 2: #{p2['tabs']} studio tabs" unless p2["tabs"] == 1
    bad << "no picture of the studio" unless p1["shot"] && p2["shot"]
    bad << "too old: #{r['old'].inspect}" unless r["old"]["state"] == "failed" && r["old"]["error"].to_s.match?(/3\.4\.0/)
    bad << "the editor's scope #{r['editor']['sw_scope']}" unless r["editor"]["sw_scope"] == "/fmruby-web/rpg_editor/"
    bad.each { |m| puts "test:play_web: #{m}" }
    abort "test:play_web: #{bad.size} wrong" unless bad.empty?
    puts "test:play_web: ok"
  end
end

# ---- Rack: a config.ru in the browser ----------------------------------------
#
# rack, webrick, sinatra and what they need come from rubygems.org (and
# un.rb with a few more of Ruby's lib from Ruby's source) at the versions
# pinned in web/gems.json (web/gems.rb; build/gems/). A Rack app's site is
# web/rack_site.rb's: the app's directory, its gems, and the page
# web/rack/index.html. A program serving with WEBrick (Sinatra's classic
# form, `ruby -run -e httpd`, a WEBrick script) is given as RUN=.
#
#   rake rack:site APP=dir    build/site/rack/NAME (NAME: the directory's name)
#                             GEMS=sinatra,rackup  the gems it needs (rack by default)
#                             RUN="app.rb"         run as `ruby app.rb` instead of config.ru
#   rake rack:serve APP=dir   the same on http://localhost:8794/ (PORT=)
#   rake test:rack            test/rack's examples on CRuby (rack's MockRequest, or the
#                             program as a real server over TCP) and the host mruby
#                             (FmrbWeb::RackApp, FmrbWeb::Program): the same answers
#   rake test:rack_web        the same three ways, the third in the browser's Worker (CHROME=)
RACK_CASES = File.join(ROOT, "test", "rack", "cases.json")
# the demos of the development site (rake pages: web/demos.rb), asked the same
# way; they keep files (the wiki, the TODO list), so each place gets a fresh
# copy of their directory
DEMO_APPS = File.join(ROOT, "web", "demos", "apps")
DEMO_CASES = File.join(DEMO_APPS, "cases.json")
# what test/rack's examples use, with what they need (web/gems.json needs)
RACK_GEMS = %w[rack erb webrick ruby sinatra rackup].freeze

def rack_gem_libs
  require_relative "web/gems"
  FmrbGems.closure(RACK_GEMS).map { |g| File.join(FmrbGems.dir(g), "lib") }
rescue FmrbGems::Error => e
  abort "rack: #{e.message}"
end

def rack_site(app_dir)
  app_dir = File.expand_path(app_dir)
  out = File.join(BUILD_DIR, "site", "rack", File.basename(app_dir))
  opts = []
  opts += ["--gems", ENV["GEMS"]] if ENV["GEMS"]
  opts += ["--", *ENV["RUN"].split] if ENV["RUN"]
  sh RbConfig.ruby, File.join(ROOT, "web", "rack_site.rb"), app_dir, out, *opts
  out
end

# The cases file a place asks: test/rack's as it is, the demos' from a fresh
# copy of web/demos/apps (under tmp/rack_demos/PLACE)
def rack_cases(cases, place)
  return cases unless cases == DEMO_CASES

  dir = File.join(ROOT, "tmp", "rack_demos", place)
  rm_rf dir, verbose: false
  mkdir_p File.dirname(dir), verbose: false
  cp_r DEMO_APPS, dir, verbose: false
  File.join(dir, "cases.json")
end

# test/rack/run.rb's lines on one VM (CRuby or the host mruby)
def rack_answers(ruby, script_name, cases = RACK_CASES, place = "x")
  out = IO.popen([ruby, File.join(ROOT, "test", "rack", "run.rb"), rack_cases(cases, place), script_name, *rack_gem_libs], &:read)
  abort "test:rack: #{ruby} failed:\n#{out}" unless $?.success?
  out.lines.select { |l| l.start_with?("{") }.map { |l| JSON.parse(l) }
end

# Each place's answers against the first's: the lines that differ
def rack_compare(named)
  (first_name, first), *rest = named.to_a
  bad = []
  rest.each do |name, got|
    bad << "#{name}: #{got.size} answers, #{first_name} #{first.size}" if got.size != first.size
    first.each_with_index do |want, i|
      next if got[i] == want

      bad << "case #{i} (#{want['app']}): #{first_name} #{want.reject { |k, _| k == 'body' }.to_json} " \
             "#{name} #{got[i].to_h.reject { |k, _| k == 'body' }.to_json}"
    end
  end
  bad
end

# The WEBrick demos say their parts are copied from WEBrick's documentation
# ("# --- from FILE, SECTION" ... "# --- end"): each part must be found, line
# for line, in that file of the gem (its comment marks taken off; the
# indentation is not compared, the rest of each line is)
def webrick_doc_parts
  require_relative "web/gems"
  gem = FmrbGems.dir("webrick")
  bad = []
  n = 0
  Dir[File.join(DEMO_APPS, "webrick", "*.rb")].sort.each do |prog|
    File.read(prog).scan(/^# --- from (\S+), "[^"]+"[^\n]*\n(.*?)^# --- end$/m).each do |file, part|
      n += 1
      doc = File.read(File.join(gem, file)).lines.map { |l| l.sub(/\A\s*#/, "").strip }
      want = part.lines.map(&:strip)
      found = (0..doc.size - want.size).any? { |i| doc[i, want.size] == want }
      bad << "#{File.basename(prog)}: a part is not in #{file}: #{part.lines.first.strip}" unless found
    end
  end
  bad << "no parts found in the WEBrick demos" if n.zero?
  [n, bad]
end

namespace :rack do
  desc "Build a Rack app's site into build/site/rack/NAME (APP= its directory, with config.ru)"
  task :site do
    abort "rack:site: APP= a directory with config.ru or a program (RUN=) (test/rack/form ...)" unless ENV["APP"]
    rack_site(ENV["APP"])
  end

  desc "A Rack app's site on http://localhost:8794/ (APP=, PORT=)"
  task :serve do
    abort "rack:serve: APP= a directory with config.ru or a program (RUN=) (test/rack/form ...)" unless ENV["APP"]
    out = rack_site(ENV["APP"])
    sh RbConfig.ruby, File.join(ROOT, "web", "serve.rb"), out, ENV["PORT"] || "8794", "/"
  end
end

namespace :test do
  desc "test/rack's examples and the demos (web/demos/apps) on CRuby's rack and the host mruby: the same answers"
  task :rack do
    require "json"
    n, bad = webrick_doc_parts
    [RACK_CASES, DEMO_CASES].each do |cases|
      named = { "CRuby" => rack_answers(RbConfig.ruby, "/%s/app", cases, "cruby"),
                "mruby" => rack_answers(HOST_RUBY, "/%s/app", cases, "mruby") }
      b = rack_compare(named)
      b.each { |m| puts "test:rack: #{m}" }
      bad += b
      puts "test:rack: #{cases.delete_prefix("#{ROOT}/")}: #{named['CRuby'].size} requests#{b.empty? ? ', the same on CRuby and mruby' : ''}"
    end
    puts "test:rack: the WEBrick demos' #{n} parts are in WEBrick's documentation" if bad.empty?
    abort "test:rack: #{bad.size} wrong" unless bad.empty?
    puts "test:rack: ok (the same status, headers and bytes on CRuby and mruby)"
  end

  desc "test/rack's examples and the demos on CRuby, the host mruby and the browser's Worker: the same answers (CHROME=)"
  task :rack_web do
    require "json"
    abort "test:rack_web: set CHROME to a Chromium (headless shell) binary" unless ENV["CHROME"]
    work = File.join(ROOT, "tmp", "rack_web")
    rm_rf work
    bad = []
    total = 0
    [RACK_CASES, DEMO_CASES].each_with_index do |cases, k|
      pub = File.join(work, "pub#{k}")
      mkdir_p pub
      spec = JSON.parse(File.read(cases))
      src = File.dirname(cases)
      apps = spec["cases"].map { |c| c["app"] }.uniq
      apps.each do |a|
        how = (spec["apps"] || {})[a] || {}
        opts = []
        opts += ["--gems", how["gems"].join(",")] if how["gems"]
        (how["env"] || {}).each { |e, v| opts += ["--env", "#{e}=#{v.gsub('%DIR%', '/rack')}"] }
        opts += ["--", *how["ruby"].map { |x| x.gsub("%PORT%", "8000") }] if how["ruby"]
        sh RbConfig.ruby, File.join(ROOT, "web", "rack_site.rb"), File.join(src, how["dir"] || a), File.join(pub, a), *opts
      end
      out = IO.popen(["node", File.join(ROOT, "test", "browser", "rack.mjs"), pub, cases], &:read)
      res = out.lines.find { |l| l.start_with?("RESULT ") } or abort "test:rack_web: no result\n#{out}"
      r = JSON.parse(res.delete_prefix("RESULT "))
      web = out.lines.select { |l| l.start_with?("{") }.map { |l| JSON.parse(l) }
      total += web.size
      named = { "CRuby" => rack_answers(RbConfig.ruby, "/%s/app", cases, "cruby"),
                "mruby" => rack_answers(HOST_RUBY, "/%s/app", cases, "mruby"), "browser" => web }
      bad += rack_compare(named)
      puts "test:rack_web: #{cases.delete_prefix("#{ROOT}/")}: #{r['browser']}; the VM ready in #{r['boot'].map { |a, v| "#{a} #{v} ms" }.join(', ')}"
      r["page"].each { |a, v| puts "  #{a}: #{v.to_json}" }
      pg = r["page"]
      if cases == RACK_CASES
        bad << "the form's page: #{pg['form'].to_json}" unless pg["form"]["title"] == "Form"
        bad << "the form sent from its page: #{pg['form_sent'].inspect}" unless pg["form_sent"].to_s.include?("name: \u3042 Ruby")
        bad << "the static page: #{pg['static'].to_json}" unless pg["static"]["css"].to_i.positive? && pg["static"]["img"] == 2
        bad << "the WEBrick page: #{pg['webrick'].to_json}" unless pg["webrick"]["title"] == "WEBrick" && pg["webrick"]["css"].to_i.positive?
        bad << "the Sinatra page: #{pg['sinatra_base'].to_json}" unless pg["sinatra_base"]["title"] == "Greeter"
        bad << "Sinatra's classic page: #{pg['sinatra_classic'].to_json}" unless pg["sinatra_classic"]["text"] == "Hello world!"
        # a redirect followed in the frame lands in the site, where the app sent it
        { "webrick" => ["/webrick/app/hello", "Hello, redirect!"], "httpd" => ["/httpd/app/docs/", "Index of /docs/"],
          "sinatra_base" => ["/sinatra_base/app/hi/redirected", "Hi redirected"] }.each do |a, (path, text)|
          got = pg["#{a}_redirect"] || {}
          bad << "#{a}: the frame followed the redirect to #{got.to_json}" unless got["path"] == path && got["text"].to_s.include?(text)
        end
      else
        # the demos' own pages in the frame (after the cases: the state they left)
        { "todo" => "TODO", "wiki" => "Pages", "webrick/public_html" => "public_html", "webrick/servlet" => "public_html",
          "playground/static" => "Static", "playground/httpd" => "httpd" }.each do |a, title|
          bad << "the page of #{a}: #{pg[a].to_json}" unless pg[a] && pg[a]["title"] == title
        end
        bad << "the WEBrick page has no CSS: #{pg['webrick/public_html'].to_json}" unless pg["webrick/public_html"]["css"].to_i.positive?
        { "webrick/mount_proc" => "Hello, world!", "playground/sinatra" => "Hello world!" }.each do |a, text|
          bad << "the page of #{a}: #{pg[a].to_json}" unless pg[a] && pg[a]["text"] == text
        end
      end
      r["follow"].each do |f|
        next if f["status"] == 200 && f["redirected"] && f["path"].start_with?("/#{f['app']}/app/")

        bad << "case #{f['i']} (#{f['app']}): a redirect followed by fetch: #{f.to_json}"
      end
      puts "  redirects followed: #{r['follow'].map { |f| "#{f['app']} -> #{f['path']}" }.join(', ')}"
    end
    bad.each { |m| puts "test:rack_web: #{m}" }
    abort "test:rack_web: #{bad.size} wrong" unless bad.empty?
    puts "test:rack_web: ok (#{total} requests, the same status, headers and bytes on CRuby, mruby and in the browser)"
  end
end

namespace :test do
  # The demos' pages (web/demos.rb, built afresh into tmp/demos_web) in
  # headless Chromium, used as a visitor would (test/browser/demos.mjs).
  # SHOTS= where the pictures go (default tmp/demos_web/shots).
  desc "The demos of the development site in headless Chromium: the playground runs a typed config.ru, the wiki keeps a page, the TODO page, WEBrick's examples (CHROME=)"
  task :demos_web do
    require "json"
    abort "test:demos_web: set CHROME to a Chromium (headless shell) binary" unless ENV["CHROME"]
    work = File.join(ROOT, "tmp", "demos_web")
    rm_rf work
    sh RbConfig.ruby, File.join(ROOT, "web", "demos.rb"), File.join(work, "site", "demos")
    shots = File.expand_path(ENV["SHOTS"] || File.join(work, "shots"))
    out = IO.popen(["node", File.join(ROOT, "test", "browser", "demos.mjs"), File.join(work, "site"), "demos/", shots], &:read)
    res = out.lines.find { |l| l.start_with?("RESULT ") } or abort "test:demos_web: no result\n#{out}"
    r = JSON.parse(res.delete_prefix("RESULT "))
    puts "test:demos_web: #{r['browser']}; the VM ready in #{r['boot'].map { |k, v| "#{k} #{v} ms" }.join(', ')}"
    %w[play_first play_typed play_sinatra play_static_css wiki_html todo_items webrick_simple webrick_proc webrick_source].each do |k|
      puts "  #{k}: #{r[k].to_json}"
    end
    puts "  pictures: #{r['shots'].join(' ')}"
    bad = []
    bad << "the list: #{r['list']}" unless r["list"] == %w[playground/ wiki/ webrick/ todo/]
    bad << "the list in Japanese: #{r['list_ja']}" unless r["list_ja"].to_s.include?("\u30d6\u30e9\u30a6\u30b6")
    bad << "the first example: #{r['play_first']}" unless r["play_first"].include?("SCRIPT_NAME: /demos/app")
    bad << "the typed config.ru: #{r['play_typed']}" unless r["play_typed"].start_with?("TYPED HERE: /")
    bad << "the request sent: #{r['play_send']}" unless r["play_send"].include?("x-stamp: made by Stamp") && r["play_send"].include?("-> 200")
    bad << "Sinatra's 4 lines: #{r['play_sinatra']}" unless r["play_sinatra"] == "Hello world!"
    bad << "httpd: #{r['play_httpd']}" unless r["play_httpd"].include?("hello.txt")
    bad << "the static example's CSS: #{r['play_static_css']}" unless r["play_static_css"] == "rgb(43, 94, 167)"
    bad << "the wiki's page: #{r['wiki_html']}" unless r["wiki_html"].to_s.include?("<strong>Sinatra</strong>")
    bad << "the wiki's page not kept: #{r['wiki_kept']}" unless r["wiki_kept"].to_s.include?("Ruby \u306e\u30e1\u30e2")
    bad << "the TODO list: #{r['todo_items']}" unless r["todo_items"] == ["[x] \u725b\u4e73\u3092\u8cb7\u3046", "[ ] R3 \u306e\u5831\u544a"]
    bad << "servlet.rb: #{r['webrick_simple']}" unless r["webrick_simple"].start_with?("you got a page")
    bad << "mount_proc.rb: #{r['webrick_proc']}" unless r["webrick_proc"].start_with?("Hello, world!")
    bad.each { |m| puts "test:demos_web: #{m}" }
    abort "test:demos_web: #{bad.size} wrong" unless bad.empty?
    puts "test:demos_web: ok"
  end
end

desc "Run the tests (gems on both VMs and the Prism tree, the editor on mruby, the Rack examples on both VMs)"
task test: %w[test:gems test:editor test:rack]

desc "Remove build/"
task :clean do
  rm_rf BUILD_DIR
end
