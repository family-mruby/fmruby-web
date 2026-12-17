# Builds the play page: games of the RPG editor's checkout as static files,
# and the page that sends one to the studio beside it and starts it there.
#
#   ruby web/play.rb CHECKOUT OUT_DIR      (rake publish:build, into build/publish/play)
#
# The games are the keys of web/pages/play/titles.json (their names as the
# page shows them). For each, its apps/ID and what it requires
# (app_requires, from the same apps/) are copied into OUT/games/ID/: the
# files the store installs (the checkout's tools/manifest.rb,
# Manifest.install_files: the manifest, the script and app_files; art/,
# scenario/src/, doc/ and tools/ stay out). OUT/games.json lists them, with
# the oldest studio that runs them: the editor's WebTry::STUDIO_MIN, or an
# app's app_min_os when higher (the same rule as the editor's "try in the
# browser"). The page itself is web/pages/play/ as it is.
require "json"
require "fileutils"

checkout, out = ARGV
abort "usage: play.rb CHECKOUT OUT_DIR" unless out
HERE = __dir__
checkout = File.expand_path(checkout)
require File.join(checkout, "tools", "manifest")

def version_cmp(a, b)
  x = a.split(".").map(&:to_i)
  y = b.split(".").map(&:to_i)
  n = [x.size, y.size].max
  (x + [0] * (n - x.size)) <=> (y + [0] * (n - y.size))
end

src = File.read(File.join(checkout, "tools", "rpg_editor", "lib", "web_try.rb"))
min = src.match(/STUDIO_MIN = \{ os: "([\d.]+)", receive: (\d+) \}/) or abort "play: no STUDIO_MIN in the editor's web_try.rb"
titles = JSON.parse(File.read(File.join(HERE, "pages", "play", "titles.json")))
apps_dir = File.join(checkout, "apps")

# the apps a game requires, the deepest first, then the game
def chain(apps_dir, id, seen = [])
  m = Manifest.load(File.join(apps_dir, id))
  deps = Array(m["app_requires"]).reject { |d| seen.include?(d) }
  seen.concat(deps)
  deps.flat_map do |d|
    abort "play: #{id} requires #{d}, not in #{apps_dir}" unless File.directory?(File.join(apps_dir, d))
    chain(apps_dir, d, seen)
  end + [id]
end

FileUtils.rm_rf(out)
FileUtils.mkdir_p(out)
FileUtils.cp_r(File.join(HERE, "pages", "play", "."), out)
FileUtils.rm_f(File.join(out, "titles.json"))
copied = {}
games = titles.map do |id, names|
  ids = chain(apps_dir, id)
  os = min[1]
  apps = ids.map do |a|
    dir = File.join(apps_dir, a)
    m = Manifest.load(dir)
    os = m["app_min_os"] if m["app_min_os"].to_s != "" && version_cmp(m["app_min_os"], os).positive?
    files = Manifest.install_files(m)
    unless copied[a]
      files.each do |f|
        from = File.join(dir, f)
        abort "play: #{a}: #{f} is listed but missing" unless File.file?(from)
        FileUtils.mkdir_p(File.dirname(File.join(out, "games", a, f)))
        FileUtils.cp(from, File.join(out, "games", a, f))
      end
      copied[a] = files.sum { |f| File.size(File.join(dir, f)) }
    end
    { "id" => a, "version" => m["app_version"], "files" => files }
  end
  m = Manifest.load(File.join(apps_dir, id))
  { "id" => id, "title" => names, "description" => { "ja" => m["app_description_ja"], "en" => m["app_description"] },
    "apps" => apps, "studio_min" => { "os" => os, "receive" => min[2].to_i } }
end
File.write(File.join(out, "games.json"), JSON.pretty_generate("studio" => "../studio/", "games" => games) + "\n")
puts "play: #{out} (#{games.map { |g| g['id'] }.join(', ')}; #{copied.size} apps, #{copied.values.sum} bytes)"
