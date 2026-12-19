# The examples' answers to test/rack/cases.json, one JSON line each, the same
# on both VMs (rake test:rack and test:rack_web compare them):
#
#   ruby     test/rack/run.rb CASES SCRIPT_NAME LIB...   CRuby
#   picoruby test/rack/run.rb CASES SCRIPT_NAME LIB...   mruby, as in the browser
#
# An example with config.ru: CRuby asks rack's Rack::MockRequest, mruby
# FmrbWeb::RackApp. An example run as a program (cases.json apps: ruby):
# CRuby runs `ruby ARGS` in its directory as a real server on a free port
# and asks it over TCP; mruby runs it with FmrbWeb::Program (WEBrick without
# a socket) and asks FmrbWeb::WEBrickApp.
#
# LIB: the lib/ of the upstream gems (build/gems/*/lib), put on $LOAD_PATH
# (CRuby leaves out Ruby's own lib, ruby-*/lib: it has its own). SCRIPT_NAME:
# where the apps are mounted, %s the app's name (ends in /app, the browser's
# prefix; what is before it is the page's path: /%s/app as
# test/browser/rack.mjs serves them).
require "json"
require "digest"

cases_file, script_name, *libs = ARGV
CRUBY = RUBY_ENGINE == "ruby"
libs = libs.reject { |l| File.basename(File.dirname(l)).start_with?("ruby-") } if CRUBY
libs.reverse_each { |l| $LOAD_PATH.unshift(l) }
HERE = File.expand_path(File.dirname(cases_file))
MOUNT = "/app"
PORT_IN_VM = "8000"
spec = JSON.parse(File.read(cases_file))
compare = spec["compare"]
apps_spec = spec["apps"] || {}

unless CRUBY
  web = File.expand_path("../../web/ruby", __dir__)
  require File.join(web, "fmrb_web")
  require "fmrb_web/rack_app"
  require "fmrb_web/program"
end
require "rack"

# A location without the scheme and host, and without the mount's path
# (SCRIPT_NAME) in front: where it points inside the app
def app_location(loc, sn)
  return nil if loc.nil?

  l = loc.sub(%r{\A[a-zA-Z][a-zA-Z0-9+.\-]*://[^/?#]*}, "")
  l = l[sn.length..] if !sn.empty? && (l == sn || l.start_with?("#{sn}/") || l.start_with?("#{sn}?"))
  l.empty? ? "/" : l
end

# CRuby: a program as a real server (its pid and port) on a free port;
# stopped when the next app's cases begin, and at the end. A program that
# names its port itself (a.fixed_port: WEBrick's documented examples) is
# moved to the free one by port_shim.rb.
module Real
  def self.start(dir, args, libs, fixed_port: false, env: {})
    require "socket"
    port = TCPServer.open("127.0.0.1", 0) { |s| s.addr[1] }
    argv = args.map { |a| a.gsub("%PORT%", port.to_s) }
    shim = fixed_port ? ["-r", File.join(__dir__, "port_shim.rb")] : []
    env = env.merge("FMRB_TEST_PORT" => port.to_s)
    pid = Process.spawn(env, RbConfig.ruby, *libs.flat_map { |l| ["-I", l] }, *shim, *argv, chdir: dir, in: File::NULL,
                        out: File::NULL, err: File::NULL)
    100.times do
      begin
        TCPSocket.new("127.0.0.1", port).close
        return [pid, port]
      rescue SystemCallError
        sleep 0.1
      end
    end
    Process.kill("KILL", pid)
    abort "run.rb: #{args.join(' ')} did not listen on #{port}"
  end

  def self.ask(port, c)
    require "net/http"
    path = c["path"] + (c["query"].to_s.empty? ? "" : "?#{c['query']}")
    Net::HTTP.start("127.0.0.1", port) do |h|
      req = Net::HTTPGenericRequest.new(c["method"], !c["body"].nil?, c["method"] != "HEAD", path)
      req.delete("accept-encoding")
      (c["headers"] || {}).each { |k, v| req[k] = v }
      req.body = c["body"].b if c["body"]
      res = h.request(req)
      headers = {}
      res.each_header { |k, v| headers[k] = v }
      [res.code.to_i, headers, res.body.to_s.b]
    end
  end

  def self.stop(pid)
    Process.kill("TERM", pid)
    50.times do
      return if Process.wait(pid, Process::WNOHANG)

      sleep 0.1
    end
    Process.kill("KILL", pid)
    Process.wait(pid)
  rescue SystemCallError
    nil
  end
end

apps = {}
real = {}
begin
  spec["cases"].each_with_index do |c, i|
    name = c["app"]
    a = apps_spec[name] || {}
    dir = File.join(HERE, a["dir"] || name)
    env = (a["env"] || {}).transform_values { |v| v.gsub("%DIR%", dir) }
    # one program at a time: the one of the cases before is stopped
    if CRUBY
      real.each { |n, (pid, _)| Real.stop(pid) unless n == name }
      real.select! { |n, _| n == name }
    end
    sn = script_name.gsub("%s", name)
    hdrs = c["headers"] || {}
    body = (c["body"] || "").dup.force_encoding("UTF-8")
    qs = c["query"].to_s
    if CRUBY && a["ruby"]
      real[name] ||= Real.start(dir, a["ruby"], libs, fixed_port: a["fixed_port"], env: env)
      status, h, out = Real.ask(real[name][1], c)
      loc_sn = ""
    elsif CRUBY
      Dir.chdir(dir)
      apps[name] ||= Rack::Builder.parse_file("config.ru")
      uri = c["path"] + (qs.empty? ? "" : "?#{qs}")
      opts = { method: c["method"], input: body.b, script_name: sn, "HTTP_HOST" => "localhost" }
      hdrs.each { |k, v| opts[k == "content-type" ? "CONTENT_TYPE" : "HTTP_#{k.upcase.tr('-', '_')}"] = v }
      env = Rack::MockRequest.env_for(uri, opts)
      status, headers, rbody = apps[name].call(env)
      out = +""
      rbody.each { |s| out << s.b } unless c["method"] == "HEAD"
      rbody.close if rbody.respond_to?(:close)
      h = {}
      headers.each { |k, v| h[k.to_s.downcase] = v.is_a?(Array) ? v.join(", ") : v.to_s }
      loc_sn = sn
    else
      apps[name] ||= if a["ruby"]
                       old = env.to_h { |k, _| [k, ENV[k]] }
                       env.each { |k, v| ENV[k] = v }
                       begin
                         FmrbWeb::Program.serve(a["ruby"].map { |x| x.gsub("%PORT%", PORT_IN_VM) }, chdir: dir, mount: MOUNT)
                       ensure
                         old.each { |k, v| v.nil? ? ENV.delete(k) : ENV[k] = v }
                       end
                     else
                       FmrbWeb::RackApp.load(File.join(dir, "config.ru"), mount: MOUNT)
                     end
      raw = MOUNT + c["path"]
      req = FmrbWeb::Request.new(method: c["method"], path: raw, query: {}, headers: hdrs.merge("host" => "localhost"),
                                 body: body, raw_path: raw, query_string: qs, base: sn.delete_suffix(MOUNT),
                                 scheme: "http")
      status, h0, out = apps[name].call(req)
      h = {}
      h0.each { |k, v| h[k.to_s.downcase] = v }
      loc_sn = sn
    end
    out = out.b
    keep = compare - Array(a["skip"])
    if a["mask"] && out.match?(Regexp.new(a["mask"]))
      # what is masked differs in length from place to place: so does the length
      out = out.gsub(Regexp.new(a["mask"]), "#")
      keep -= ["content-length"]
    end
    type = h["content-type"].to_s
    hs = keep.to_h { |k| [k, k == "location" ? app_location(h[k], loc_sn) : h[k]] }.compact
    r = { "i" => i, "app" => name, "status" => status.to_i, "headers" => hs }
    if c["nobody"]
      r["headers"].delete("content-length") # the body's length goes with it
      text = out.dup.force_encoding("UTF-8")
      r["contains"] = Array(c["contains"]).to_h { |w| [w, text.include?(w)] }
    else
      r["bytes"] = out.bytesize
      r["sha256"] = Digest::SHA256.hexdigest(out)
      r["body"] = out.dup.force_encoding("UTF-8") if type.start_with?("text/") && out.bytesize < 4000
    end
    puts JSON.generate(r)
  end
ensure
  real.each_value { |pid, _| Real.stop(pid) }
end
