# Builds a site: an app's page and the environment, static files only.
#
#   ruby web/site.rb SITE_JSON CHECKOUT OUT_DIR      (rake site)
#
# SITE_JSON (the app's, e.g. tools/rpg_editor/web/site.json of the editor's
# checkout) names, with paths from CHECKOUT:
#   page       the page that holds the VM -> OUT/index.html
#   static     {dir in OUT: dir in CHECKOUT}, copied as they are (the app's JS)
#   ruby       globs of the files put into the VM, under ruby_root there
#   entry      the Ruby the VM requires once they are in
#   gems       CRuby gems (pure Ruby) taken from this PC, their lib/ at
#              /gems/NAME/lib in the VM (on $LOAD_PATH), their licence in OUT/licenses/
#   prefixes   the paths the Service Worker hands to the VM
#   open       Ruby that opens a folder in the VM, %s its path
#   config     what the page gives the app's Ruby (FmrbWeb.config), as it is;
#              the page may make some of it absolute (the app's page decides)
# OUT gets fmrb-web/ (host.js, vm-worker.js, picoruby.js and .wasm, the
# environment's Ruby as env.bundle), fmrb-web-sw.js at the top (its scope),
# NAME.bundle (the app's Ruby), fmrb-site.json (what the page reads) and
# licenses/ (what picoruby.wasm is made of, web/licenses.rb, and the gems').
# Every URL in the site is relative to its top, so OUT may be served under
# any path.
require "json"
require "fileutils"

site_json, checkout, out = ARGV
abort "usage: site.rb SITE_JSON CHECKOUT OUT_DIR" unless out
HERE = __dir__
ROOT = File.expand_path("..", HERE)
site = JSON.parse(File.read(site_json))
checkout = File.expand_path(checkout)

# 4-byte little-endian length of the JSON list [[path, size]..], the list,
# then the files' bytes (web/vm-worker.js unpacks it)
def bundle(path, files)
  list = files.map { |vm, data| [vm, data.bytesize] }
  head = JSON.generate(list).b
  File.open(path, "wb") do |f|
    f.write([head.bytesize].pack("V"), head)
    files.each { |_, data| f.write(data) }
  end
  files.size
end

FileUtils.rm_rf(out)
FileUtils.mkdir_p(File.join(out, "fmrb-web"))
wasm = File.join(ROOT, "build", "wasm", "bin")
%w[picoruby.js picoruby.wasm].each do |f|
  src = File.join(wasm, f)
  abort "site: #{src} is not built (rake build:wasm)" unless File.file?(src)
  FileUtils.cp(src, File.join(out, "fmrb-web", f))
end
# the licences of picoruby.wasm: gathered by rake build:wasm, again here when
# the wasm is newer than they are
lic_dir = File.join(ROOT, "build", "wasm", "licenses")
if !File.file?(File.join(lic_dir, "README.txt")) || File.mtime(File.join(lic_dir, "README.txt")) < File.mtime(File.join(wasm, "picoruby.wasm"))
  require_relative "licenses"
  FmrbLicenses.gather(lic_dir)
end
FileUtils.mkdir_p(File.join(out, "licenses"))
FileUtils.cp_r(File.join(lic_dir, "."), File.join(out, "licenses"))
%w[host.js vm-worker.js].each { |f| FileUtils.cp(File.join(HERE, f), File.join(out, "fmrb-web", f)) }
FileUtils.cp(File.join(HERE, "sw.js"), File.join(out, "fmrb-web-sw.js"))
env = Dir.glob("**/*", base: File.join(HERE, "ruby")).sort.select { |r| File.file?(File.join(HERE, "ruby", r)) }
n_env = bundle(File.join(out, "fmrb-web", "env.bundle"), env.map { |r| ["/fmrb/ruby/#{r}", File.binread(File.join(HERE, "ruby", r))] })

FileUtils.cp(File.join(checkout, site["page"]), File.join(out, "index.html"))
(site["static"] || {}).each { |dst, src| FileUtils.cp_r(File.join(checkout, src, "."), File.join(out, dst)) }

files = []
Array(site["ruby"]).each do |g|
  Dir.glob(g, base: checkout).sort.each do |rel|
    next unless File.file?(File.join(checkout, rel))

    files << ["#{site['ruby_root']}/#{rel}", File.binread(File.join(checkout, rel))]
  end
end
boot = +""
Array(site["gems"]).each do |name|
  spec = Gem::Specification.find_by_name(name)
  Dir.glob("lib/**/*.rb", base: spec.gem_dir).sort.each do |rel|
    files << ["/gems/#{name}/#{rel}", File.binread(File.join(spec.gem_dir, rel))]
  end
  lic = Dir[File.join(spec.gem_dir, "{LICENSE,LICENSE.*,MIT-LICENSE,COPYING}")].first
  abort "site: no licence file in the gem #{name}" unless lic
  FileUtils.cp(lic, File.join(out, "licenses", "#{name}-#{spec.version}-#{File.basename(lic)}"))
  boot << "$LOAD_PATH << #{"/gems/#{name}/lib".inspect}\n"
end
boot << "require #{"#{site['ruby_root']}/#{site['entry']}".inspect}\n"
name = site["name"]
n_app = bundle(File.join(out, "#{name}.bundle"), files)
File.write(File.join(out, "fmrb-site.json"), JSON.pretty_generate(
  "name" => name, "prefixes" => site["prefixes"], "bundles" => ["fmrb-web/env.bundle", "#{name}.bundle"],
  "boot" => boot, "open" => site["open"], "config" => site["config"] || {}
))
puts "site: #{out} (environment #{n_env} files, #{name} #{n_app} files)"
