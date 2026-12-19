# Builds the demos of the development site: Ruby web apps (Rack, Sinatra,
# WEBrick) running in the browser, each on the real upstream gems.
#
#   ruby web/demos.rb OUT_DIR          (rake pages puts them at demos/)
#
# The apps are web/demos/apps/ (the same directories run on CRuby with
# rackup or ruby, and test/rack/run.rb asks them: web/demos/apps/cases.json),
# the pages web/demos/pages/. OUT is one site (one Service Worker scope, one
# picoruby.wasm for all):
#
#   OUT/index.html                the list of the demos
#   OUT/NAME/index.html           a demo's page, and its fmrb-site.json
#   OUT/NAME.bundle               its app and gems (web/site.rb's bundle)
#   OUT/fmrb-web/, fmrb-web-sw.js the VM and the Service Worker (web/site.rb)
#   OUT/demo.js, demo.css, lang.js, style.css   shared by the pages
#   OUT/playground/examples.json  the playground's examples (apps/playground/*)
#   OUT/licenses/                 picoruby.wasm's and the gems' licences
#
# In the pages, %rack%, %sinatra%, %webrick% are the versions of web/gems.json,
# and <!-- about --> is pages/_about.html (what runs, what cannot be done).
require "json"
require "fileutils"
require "tmpdir"
require_relative "site"

module FmrbDemos
  HERE = __dir__
  APPS = File.join(HERE, "demos", "apps")
  PAGES = File.join(HERE, "demos", "pages")

  # name => the app's directory, the gems it needs (web/gems.json), and what
  # the page is told (fmrb-site.json config)
  DEMOS = {
    "playground" => { dir: nil, gems: %w[sinatra rackup webrick ruby],
                      config: { "mode" => "playground", "root" => "/play" } },
    "wiki" => { dir: "wiki", gems: %w[sinatra],
                config: { "mode" => "rack", "config_ru" => "/rack/config.ru", "data" => "/rack/data" } },
    "todo" => { dir: "todo", gems: %w[rack],
                config: { "mode" => "rack", "config_ru" => "/rack/config.ru", "data" => "/rack/data" } },
    "webrick" => { dir: "webrick", gems: %w[webrick ruby],
                   config: { "mode" => "program", "env" => { "HOME" => "/rack" },
                             "programs" => %w[public_html.rb mount_proc.rb servlet.rb] } }
  }.freeze

  # the playground's examples: directory, the command that runs it, labels
  PLAY = [
    ["hello", "rackup", "Hello (a lambda)", "Hello (lambda 1 つ)"],
    ["use", "rackup", "use and map (middleware)", "use と map (ミドルウェア)"],
    ["static", "rackup", "public/ with Rack::Static", "public/ を Rack::Static で"],
    ["sinatra", "ruby app.rb", "Sinatra in 4 lines", "Sinatra の 4 行"],
    ["httpd", "ruby -run -e httpd .", "ruby -run -e httpd .", "ruby -run -e httpd ."]
  ].freeze

  def self.versions
    gems = JSON.parse(File.read(File.join(HERE, "gems.json")))["gems"]
    %w[rack sinatra webrick].to_h { |g| [g, gems.fetch(g)["version"]] }
  end

  def self.page(src, about)
    v = versions
    File.read(src).gsub("<!-- about -->", about).gsub(/%(rack|sinatra|webrick)%/) { v[Regexp.last_match(1)] }
  end

  def self.examples
    PLAY.map do |id, command, en, ja|
      dir = File.join(APPS, "playground", id)
      files = Dir.glob("**/*", base: dir).sort.select { |r| File.file?(File.join(dir, r)) }
      { "id" => id, "command" => command, "label" => { "en" => en, "ja" => ja },
        "files" => files.to_h { |r| [r, File.read(File.join(dir, r))] } }
    end
  end

  def self.build(out)
    FileUtils.rm_rf(out)
    FileUtils.mkdir_p(out)
    about = File.read(File.join(PAGES, "_about.html"))
    Dir.mktmpdir("fmrb-demos-") do |tmp|
      DEMOS.each_with_index do |(name, d), i|
        site_out = File.join(tmp, name)
        app_dir = d[:dir] ? File.join(APPS, d[:dir]) : tmp
        config = d[:config]
        if config["programs"]
          config = config.merge("sources" => config["programs"].to_h { |f| [f, File.read(File.join(app_dir, f))] })
        end
        FmrbSite.build({
          "name" => name,
          "page" => File.join(PAGES, name, "index.html"),
          "prefixes" => ["/app/"],
          "ruby_root" => "/rack",
          # a demo's data (data/) is the visitor's, put in from IndexedDB, so
          # one left by rackup in the directory is not carried
          "ruby" => d[:dir] ? ["*", "{views,public,public_html}/**/*"] : [],
          "upstream_gems" => FmrbGems.closure(d[:gems]),
          "config" => config
        }, app_dir, site_out)
        if i.zero?
          FileUtils.cp_r(File.join(site_out, "fmrb-web"), out)
          FileUtils.cp(File.join(site_out, "fmrb-web-sw.js"), out)
        end
        FileUtils.mkdir_p(File.join(out, "licenses"))
        FileUtils.cp_r(File.join(site_out, "licenses", "."), File.join(out, "licenses"))
        FileUtils.cp(File.join(site_out, "#{name}.bundle"), out)
        FileUtils.mkdir_p(File.join(out, name))
        File.write(File.join(out, name, "index.html"), page(File.join(PAGES, name, "index.html"), about))
        # the bundles' URLs are from the site's top (OUT), as fmrb-site.json says
        FileUtils.cp(File.join(site_out, "fmrb-site.json"), File.join(out, name))
      end
    end
    File.write(File.join(out, "index.html"), page(File.join(PAGES, "index.html"), about))
    %w[demo.js demo.css playground.js].each { |f| FileUtils.cp(File.join(PAGES, f), out) }
    %w[lang.js style.css].each { |f| FileUtils.cp(File.join(HERE, "pages", f), out) }
    File.write(File.join(out, "playground", "examples.json"), JSON.pretty_generate("examples" => examples))
    files = Dir.glob(File.join(out, "**", "*")).select { |f| File.file?(f) }
    puts "demos: #{out} (#{DEMOS.keys.join(', ')}; #{files.size} files, #{(files.sum { |f| File.size(f) } / 1048576.0).round(2)} MB)"
  end

  # The licence files of the gems the demos carry (in OUT/licenses), each
  # with what it covers: for rake pages' licenses/README.txt
  def self.gem_licenses
    names = DEMOS.values.flat_map { |d| FmrbGems.closure(d[:gems]) }.uniq
    names.flat_map do |g|
      what = g == "ruby" ? "Ruby #{FmrbGems.entry(g)['version']}: un.rb and the few files of its lib the demos read" : "#{g} #{FmrbGems.entry(g)['version']}"
      FmrbGems.license_files(g).map { |n, _| [n, "#{what} (demos/)"] }
    end
  end
end

if $PROGRAM_NAME == __FILE__
  out = ARGV[0] or abort "usage: demos.rb OUT_DIR"
  begin
    FmrbDemos.build(File.expand_path(out))
  rescue FmrbGems::Error => e
    abort "demos: #{e.message}"
  end
end
