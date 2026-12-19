# The Worker's side of the VM (web/vm-worker.js): a request the page sent
# is answered by the app's handler, Rack-like.
#
#   FmrbWeb.app = handler    # anything with call(req) -> [status, headers, body]
#
# The worker puts each request in /fmrb/io/<id>.req.json (method, path,
# query, headers) and <id>.req.body, starts a task `FmrbWeb.serve(<id>)`,
# and reads back <id>.res.json (status, headers) and <id>.res.body when the
# VM is idle. Files rather than JS values so a body is bytes both ways (a
# PNG as it is). Requests come one at a time.
#
# The separate processes an app starts with Open3 run in this VM instead
# (lib/open3.rb); lib/ is on $LOAD_PATH ahead of the app's files.
require "json"

module FmrbWeb
  IO_DIR = "/fmrb/io"

  # What a request looks like to the app (the CRuby servers' fields). Given
  # when the Service Worker sent them (nil otherwise): raw_path (the path as
  # in the URL, %XX kept), query_string, base (the URL's path in front of
  # raw_path) and scheme, for a Rack env (lib/fmrb_web/rack_app.rb).
  Request = Struct.new(:method, :path, :query, :headers, :body, :raw_path, :query_string, :base, :scheme,
                       keyword_init: true)

  # Raised by exit and abort, so a program run here (Open3) ends without
  # ending the VM.
  class Exit < Exception
    attr_accessor :status
  end

  # What the outside answered with an error (FmrbWeb.host).
  class HostError < StandardError; end

  HOST_DIR = File.join(IO_DIR, "host")

  class << self
    attr_accessor :app

    # What the page gives the app (fmrb-site.json's config, with the page's
    # own URLs made absolute): a Hash with string keys.
    def config = (@config ||= {})
    attr_writer :config
  end

  # Something only the outside can do, which takes time (web/vm-worker.js
  # HOST_OPS: fetch a URL, a request on a BroadcastChannel). The calling task
  # sleeps until the answer is there; the other tasks run meanwhile. Returns
  # the op's result (a Hash), raises HostError with the outside's error.
  def self.host(op, args = {}, timeout: 30)
    @host_seq = (@host_seq || 0) + 1
    base = File.join(HOST_DIR, @host_seq.to_s)
    Dir.mkdir(HOST_DIR) unless File.directory?(HOST_DIR)
    write_bytes("#{base}.call", JSON.generate(args.merge("op" => op.to_s, "timeout_ms" => (timeout * 1000).to_i)))
    deadline = Time.now + timeout + 5
    sleep 0.004 until File.exist?("#{base}.ret") || Time.now > deadline
    raise HostError, "#{op}: no answer within #{timeout}s" unless File.exist?("#{base}.ret")

    r = JSON.parse(read_bytes("#{base}.ret"))
    File.delete("#{base}.ret")
    raise HostError, "#{op}: #{r['error']}" if r["error"]

    r["result"]
  end

  # What the PC's helper did not do (FmrbWeb.helper): its message.
  class HelperError < StandardError; end

  # The helper: a process on the PC beside the page (fmruby-web's rake serve,
  # web/helper.rb) that does the few things outside the page an app names
  # (its site.json's "helper"). The page is told of it in its config
  # ({"url", "token", "ops"}); without it (a site served as static files)
  # helper? is false and an app answers as it would without the PC.
  def self.helper? = config["helper"].is_a?(Hash)

  def self.helper_ops = helper? ? Array(config["helper"]["ops"]) : []

  # One of the helper's ops with args (a Hash, sent as JSON); its result.
  # Raises HelperError with the helper's message when it refused or failed.
  def self.helper(op, args = {}, timeout: 120)
    raise HelperError, "no helper (the page was not served by rake serve)" unless helper?

    h = config["helper"]
    r = begin
      host("helper", { "url" => "#{h['url']}#{op}", "token" => h["token"], "body" => args }, timeout: timeout)
    rescue HostError => e
      raise HelperError, e.message
    end
    raise HelperError, r["error"].to_s if r["error"]

    r["result"]
  end

  # A directory of the VM whose new files go to the PC: after each request
  # they are sent to the helper's op (as {"files": {path from dir: base64}})
  # and removed here. For what an app keeps beside its work but never reads
  # back (copies made before a file is overwritten). Nothing happens
  # without a helper.
  def self.outbox(dir, op)
    @outbox = [dir, op.to_s]
  end

  def self.flush_outbox
    return unless @outbox && helper?

    dir, op = @outbox
    return unless File.directory?(dir)

    files = {}
    walk_files(dir, "") { |rel| files[rel] = File.join(dir, rel) }
    return if files.empty?

    require "base64"
    sent = files.transform_values { |abs| Base64.strict_encode64(read_bytes(abs)) }
    helper(op, { "files" => sent })
    files.each_value { |abs| File.delete(abs) }
  rescue HelperError => e
    $stderr.puts "outbox: #{e.message} (kept in the VM; sent with the next request)"
  end

  def self.walk_files(dir, rel, &blk)
    Dir.children(rel.empty? ? dir : File.join(dir, rel)).sort.each do |n|
      r = rel.empty? ? n : "#{rel}/#{n}"
      abs = File.join(dir, r)
      if File.directory?(abs) then walk_files(dir, r, &blk)
      elsif File.file?(abs) then blk.call(r)
      end
    end
  end

  def self.read_bytes(path) = File.open(path, "rb") { |f| f.read.to_s }

  def self.write_bytes(path, data)
    File.open(path, "wb") { |f| f.write(data) }
  end

  def self.serve(id)
    base = File.join(IO_DIR, id.to_s)
    status, headers, body = begin
      meta = JSON.parse(read_bytes("#{base}.req.json"))
      body = File.exist?("#{base}.req.body") ? read_bytes("#{base}.req.body") : +""
      req = Request.new(method: meta["method"].to_s.upcase, path: meta["path"].to_s, query: meta["query"] || {},
                        headers: meta["headers"] || {}, body: body.force_encoding("UTF-8"),
                        raw_path: meta["raw_path"], query_string: meta["query_string"], base: meta["base"],
                        scheme: meta["scheme"])
      raise "no app (FmrbWeb.app is not set)" unless app

      r = app.call(req)
      flush_outbox
      r
    rescue Exception => e # rubocop:disable Lint/RescueException -- the page must get an answer
      [500, { "Content-Type" => "text/plain; charset=utf-8" },
       "#{e.class}: #{e.message}\n  #{(e.backtrace || [])[0, 8].join("\n  ")}"]
    end
    h = {}
    (headers || {}).each { |k, v| h[k.to_s] = v.to_s }
    write_bytes("#{base}.res.body", body.to_s)
    write_bytes("#{base}.res.json", JSON.generate({ "status" => status.to_i, "headers" => h }))
  end

  # A Location an app answered with, as a reverse proxy passes it back: one
  # on the page's own host (host, the request's Host) whose path is not under
  # prefix (the page's path and the mount: where the app sits in the site)
  # is moved under it, so a redirect the app meant for its own top stays in
  # the site. A relative one, another host's or one under prefix already is
  # left as it is. (lib/fmrb_web/rack_app.rb, lib/fmrb_web/webrick.rb)
  def self.location_in_site(loc, host, prefix)
    return loc if prefix.empty? || loc.nil?

    m = %r{\A([a-zA-Z][a-zA-Z0-9+.\-]*://)([^/?#]*)(.*)\z}.match(loc)
    if m
      return loc unless m[2] == host

      rest = m[3].empty? ? "/" : m[3]
      return loc if rest == prefix || rest.start_with?("#{prefix}/") || rest.start_with?("#{prefix}?")

      "#{m[1]}#{m[2]}#{prefix}#{rest}"
    elsif loc.start_with?("/") && !loc.start_with?("//")
      return loc if loc == prefix || loc.start_with?("#{prefix}/") || loc.start_with?("#{prefix}?")

      prefix + loc
    else
      loc
    end
  end

  # A piece of Ruby the page asked for (web/vm-worker.js run): its error, if
  # any, in /fmrb/io/<id>.run.json.
  def self.run(id)
    err = nil
    begin
      yield
    rescue Exception => e # rubocop:disable Lint/RescueException
      err = "#{e.class}: #{e.message}\n  #{(e.backtrace || [])[0, 8].join("\n  ")}"
    end
    write_bytes(File.join(IO_DIR, "#{id}.run.json"), JSON.generate({ "error" => err }))
  end
end

module Kernel
  def exit(code = 0)
    e = FmrbWeb::Exit.new("exit #{code.inspect}")
    e.status = code == true ? 0 : (code == false ? 1 : code.to_i)
    raise e
  end

  def abort(msg = nil)
    $stderr.puts(msg) if msg
    e = FmrbWeb::Exit.new("abort #{msg}")
    e.status = 1
    raise e
  end
end

ARGV = [] unless Object.const_defined?(:ARGV)
$LOAD_PATH.unshift(File.join(__dir__, "lib")) unless $LOAD_PATH.include?(File.join(__dir__, "lib"))
