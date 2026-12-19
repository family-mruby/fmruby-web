# Builds the site of a Rack app: its directory (config.ru and whatever it
# reads, public/ ...) put into the VM at /rack, rack from web/gems.json, and
# the page web/rack/index.html, whose iframe shows the app at app/.
#
#   ruby web/rack_site.rb APP_DIR OUT_DIR      (rake rack:site APP=)
#
# The app's requests are those under app/ of the site (the Service Worker's
# prefix /app/): SCRIPT_NAME is the site's path and /app, PATH_INFO the rest.
# Rack::Builder.parse_file reads config.ru from /rack, the current directory
# (web/ruby/lib/fmrb_web/rack_app.rb).
require_relative "site"

app_dir, out = ARGV
abort "usage: rack_site.rb APP_DIR OUT_DIR" unless out
app_dir = File.expand_path(app_dir)
abort "rack_site: no config.ru in #{app_dir}" unless File.file?(File.join(app_dir, "config.ru"))

begin
  FmrbSite.build({
    "name" => File.basename(app_dir),
    "page" => File.join(__dir__, "rack", "index.html"),
    "prefixes" => ["/app/"],
    "ruby_root" => "/rack",
    "ruby" => ["**/*"],
    "upstream_gems" => %w[rack erb],
    "boot" => "require \"fmrb_web/rack_app\"\nFmrbWeb.app = FmrbWeb::RackApp.load(\"/rack/config.ru\", mount: \"/app\")\n"
  }, app_dir, out)
rescue FmrbGems::Error => e
  abort "rack_site: #{e.message}"
end
