# Builds the site of a Rack app or of a Ruby program serving one: its
# directory (config.ru or the program, and whatever it reads, public/ ...)
# put into the VM at /rack, the upstream gems it uses (web/gems.json), and
# the page web/rack/index.html, whose iframe shows the app at app/.
#
#   ruby web/rack_site.rb APP_DIR OUT_DIR [--gems a,b] [--env K=V]... [-- RUBY_ARGS...]
#                                          (rake rack:site APP= GEMS= RUN=)
#
# Without RUBY_ARGS, APP_DIR/config.ru is read by rack's own Rack::Builder
# (web/ruby/lib/fmrb_web/rack_app.rb). With them, the program is run as
# `ruby RUBY_ARGS` from APP_DIR (web/ruby/lib/fmrb_web/program.rb: `app.rb`
# for Sinatra's classic form, `-run -e httpd -- public`, `server.rb`) and
# the WEBrick server it starts answers. --gems: the gems of web/gems.json
# the app needs (with what they need in turn); rack by default, and webrick
# with Ruby's lib (un.rb, optparse) for a program, which always has webrick.
# --env: set in the VM's ENV before the app is read (HOME=/rack: ~ is the
# app's directory, which is /rack in the VM).
#
# The app's requests are those under app/ of the site (the Service Worker's
# prefix /app/): SCRIPT_NAME is the site's path and /app, PATH_INFO the rest.
require_relative "site"

args = ARGV.dup
ruby_args = (i = args.index("--")) ? args.slice!(i..)[1..] : nil
gems = nil
if (i = args.index("--gems"))
  gems = args.delete_at(i + 1).to_s.split(",")
  args.delete_at(i)
end
env = {}
while (i = args.index("--env"))
  k, v = args.delete_at(i + 1).to_s.split("=", 2)
  args.delete_at(i)
  env[k] = v.to_s
end
app_dir, out = args
abort "usage: rack_site.rb APP_DIR OUT_DIR [--gems a,b] [--env K=V]... [-- RUBY_ARGS...]" unless out
app_dir = File.expand_path(app_dir)
if ruby_args.nil? && !File.file?(File.join(app_dir, "config.ru"))
  abort "rack_site: no config.ru in #{app_dir} (or give the program after --)"
end
gems ||= ruby_args ? %w[webrick ruby] : %w[rack]
gems |= %w[webrick] if ruby_args # fmrb_web/program reads it first
boot = env.map { |k, v| "ENV[#{k.inspect}] = #{v.inspect}\n" }.join
boot += if ruby_args
         "require \"fmrb_web/program\"\n" \
           "FmrbWeb.app = FmrbWeb::Program.serve(#{ruby_args.inspect}, chdir: \"/rack\", mount: \"/app\")\n"
       else
         "require \"fmrb_web/rack_app\"\nFmrbWeb.app = FmrbWeb::RackApp.load(\"/rack/config.ru\", mount: \"/app\")\n"
       end

begin
  require_relative "gems"
  FmrbSite.build({
    "name" => File.basename(app_dir),
    "page" => File.join(__dir__, "rack", "index.html"),
    "prefixes" => ["/app/"],
    "ruby_root" => "/rack",
    "ruby" => ["**/*"],
    "upstream_gems" => FmrbGems.closure(gems),
    "boot" => boot
  }, app_dir, out)
rescue FmrbGems::Error => e
  abort "rack_site: #{e.message}"
end
