# The examples' answers to test/rack/cases.json, one JSON line each, the same
# on both VMs (rake test:rack and test:rack_web compare them):
#
#   ruby     test/rack/run.rb CASES SCRIPT_NAME LIB...   CRuby: rack's Rack::MockRequest
#   picoruby test/rack/run.rb CASES SCRIPT_NAME LIB...   mruby: FmrbWeb::RackApp, as in the browser
#
# LIB: the lib/ of rack and the gems it needs (build/gems/*/lib), put on
# $LOAD_PATH. SCRIPT_NAME: where the apps are mounted, %s the app's name
# (ends in /app, the browser's prefix; what is before it is the page's path:
# /%s/app as test/browser/rack.mjs serves them).
require "json"
require "digest"

cases_file, script_name, *libs = ARGV
libs.reverse_each { |l| $LOAD_PATH.unshift(l) }
HERE = File.expand_path(File.dirname(cases_file))
CRUBY = RUBY_ENGINE == "ruby"
MOUNT = "/app"
spec = JSON.parse(File.read(cases_file))
compare = spec["compare"]

unless CRUBY
  $LOAD_PATH.unshift(File.expand_path("../../web/ruby/lib", HERE))
  require "fmrb_web/rack_app"
  # what FmrbWeb::Request carries (web/ruby/fmrb_web.rb)
  Req = Struct.new(:method, :path, :query, :headers, :body, :raw_path, :query_string, :base, :scheme)
end
require "rack"

apps = {}
spec["cases"].each_with_index do |c, i|
  dir = File.join(HERE, c["app"])
  Dir.chdir(dir)
  apps[c["app"]] ||= if CRUBY
                       Rack::Builder.parse_file("config.ru")
                     else
                       FmrbWeb::RackApp.load(File.join(dir, "config.ru"), mount: MOUNT)
                     end
  app = apps[c["app"]]
  sn = script_name.gsub("%s", c["app"])
  hdrs = c["headers"] || {}
  body = (c["body"] || "").dup.force_encoding("UTF-8")
  qs = c["query"].to_s
  if CRUBY
    uri = c["path"] + (qs.empty? ? "" : "?#{qs}")
    opts = { method: c["method"], input: body.b, script_name: sn }
    hdrs.each { |k, v| opts[k == "content-type" ? "CONTENT_TYPE" : "HTTP_#{k.upcase.tr('-', '_')}"] = v }
    env = Rack::MockRequest.env_for(uri, opts)
    status, headers, rbody = app.call(env)
    out = +""
    rbody.each { |s| out << s.b } unless c["method"] == "HEAD"
    rbody.close if rbody.respond_to?(:close)
    h = {}
    headers.each { |k, v| h[k.to_s] = v.is_a?(Array) ? v.join(", ") : v.to_s }
  else
    raw = MOUNT + c["path"]
    req = Req.new(c["method"], raw, {}, hdrs.merge("host" => "localhost"), body, raw, qs,
                  sn.delete_suffix(MOUNT), "http")
    status, h, out = app.call(req)
  end
  type = h["content-type"].to_s
  r = { "i" => i, "app" => c["app"], "status" => status.to_i,
        "headers" => compare.to_h { |k| [k, h[k]] }.compact,
        "bytes" => out.bytesize, "sha256" => Digest::SHA256.hexdigest(out) }
  r["body"] = out.dup.force_encoding("UTF-8") if type.start_with?("text/") && out.bytesize < 4000
  puts JSON.generate(r)
end
