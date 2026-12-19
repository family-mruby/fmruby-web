# WEBrick (the upstream gem, unchanged) answering the page through the
# pseudo server instead of a socket.
#
#   require "fmrb_web/webrick"     # before the program says require "webrick"
#   server = WEBrick::HTTPServer.new(Port: 8000)   # no socket is opened
#   server.mount_proc("/") { |req, res| res.body = "hi" }
#   server.start                   # returns at once; the server is registered
#   FmrbWeb.app = FmrbWeb::WEBrickApp.new(server, mount: "/app")
#
# What is changed in WEBrick after reading it, and why (3 methods):
#   WEBrick::Utils.timeout    runs the block to its end. WEBrick's own watches
#                             the clock from a thread of its own; this VM has none.
#   GenericServer#listen      opens nothing: there is no socket in the page. A
#                             server made with DoNotListen: false (the default)
#                             is made as with true.
#   GenericServer#start       does what start does before its accept loop (the
#                             log line, :Running, the StartCallback) and returns:
#                             there is no loop to wait in (one thread, and the
#                             program must end for the VM to answer requests).
#                             The server is kept in WEBrickApp.servers.
# Each request is then what HTTPServer#run does with one read from a socket
# (WEBrickApp#call): the request's bytes parsed by WEBrick's HTTPRequest,
# serviced, and the response WEBrick writes read back.
require "webrick"
require "stringio"

module WEBrick
  module Utils
    def self.timeout(seconds, _exception = nil)
      yield(seconds)
    end
  end

  class GenericServer
    def listen(_address, _port) = nil

    def start(&_block)
      raise ServerError, "already started." if @status != :Stop

      @logger.info("#{self.class}#start: port=#{@config[:Port]} (in the page, no socket)")
      @status = :Running
      call_callback(:StartCallback)
      FmrbWeb::WEBrickApp.servers << self
      self
    end
  end
end

module FmrbWeb
  # A WEBrick server as FmrbWeb.app (call(req) -> [status, headers, body]).
  # mount: the path the Service Worker hands the VM (the site's prefix); the
  # server sees what comes after it, as if at the top of its own host. A
  # Location that points at that host is moved under the site's path and the
  # mount (as a reverse proxy does), so a redirect stays in the site.
  class WEBrickApp
    HOP = %w[connection keep-alive transfer-encoding].freeze

    def self.servers = (@servers ||= [])

    attr_reader :server, :mount

    def initialize(server, mount: "/app")
      @server = server
      @mount = mount.to_s.chomp("/")
    end

    def call(req)
      raw = (req.respond_to?(:raw_path) && req.raw_path) || req.path.to_s
      base = (req.respond_to?(:base) && req.base).to_s.chomp("/")
      path = raw
      path = raw[@mount.length..] if !@mount.empty? && (raw == @mount || raw.start_with?("#{@mount}/"))
      path = "/#{path}" unless path.start_with?("/")
      qs = req.respond_to?(:query_string) ? req.query_string : nil
      qs = URI.encode_www_form(req.query || {}) if qs.nil?
      body = req.body.to_s.b
      headers = req.headers || {}
      text = String.new("#{req.method.to_s.upcase} #{path}#{qs.to_s.empty? ? '' : "?#{qs}"} HTTP/1.1\r\n").b
      headers.each do |k, v|
        next if k.to_s.downcase == "content-length"

        text << "#{k}: #{v}\r\n"
      end
      text << "Content-Length: #{body.bytesize}\r\n" unless body.empty?
      text << "\r\n" << body
      status, h, out = exchange(text)
      loc = h["location"] || h["Location"]
      if loc
        key = h.key?("location") ? "location" : "Location"
        h[key] = FmrbWeb.location_in_site(loc, headers["host"].to_s, base + @mount)
      end
      [status, h, out]
    end

    # What HTTPServer#run does with one request read from a socket
    # (webrick/httpserver.rb), the socket a StringIO each way
    def exchange(text)
      sv = @server
      config = sv.config
      wreq = WEBrick::HTTPRequest.new(config)
      wres = WEBrick::HTTPResponse.new(config)
      begin
        wreq.parse(StringIO.new(text))
        wres.request_method = wreq.request_method
        wres.request_uri = wreq.request_uri
        wres.request_http_version = wreq.http_version
        wres.keep_alive = false
        target = sv.send(:lookup_server, wreq) || sv
        if (cb = target[:RequestCallback])
          cb.call(wreq, wres)
        end
        target.service(wreq, wres)
      rescue WEBrick::HTTPStatus::EOFError, WEBrick::HTTPStatus::RequestTimeout => e
        wres.set_error(e)
      rescue WEBrick::HTTPStatus::Error => e
        sv.logger.error(e.message)
        wres.set_error(e)
      rescue WEBrick::HTTPStatus::Status => e
        wres.status = e.code
      rescue StandardError => e
        sv.logger.error(e)
        wres.set_error(e, true)
      end
      io = StringIO.new(String.new)
      wres.send_response(io)
      sv.access_log(config, wreq, wres) if wreq.request_line
      read_response(io.string, wreq.request_method == "HEAD")
    end

    private

    # [status, {name => value}, body] of the bytes WEBrick wrote. Names are
    # in lower case, a name given twice is joined with ", ", a chunked body
    # is put together, and the hop-by-hop headers are left out.
    def read_response(bytes, head)
      bytes = bytes.b
      top, rest = bytes.split("\r\n\r\n", 2)
      lines = top.to_s.split("\r\n")
      status = lines.shift.to_s.split(" ", 3)[1].to_i
      h = {}
      chunked = false
      lines.each do |l|
        k, v = l.split(":", 2)
        k = k.to_s.strip.downcase
        v = v.to_s.strip
        chunked = true if k == "transfer-encoding" && v.downcase.include?("chunked")
        next if HOP.include?(k)

        h[k] = h.key?(k) ? "#{h[k]}, #{v}" : v
      end
      body = rest.to_s
      body = dechunk(body) if chunked && !head
      body = String.new if head
      h["content-length"] = body.bytesize.to_s if chunked && !head
      [status, h, body]
    end

    def dechunk(s)
      out = String.new
      pos = 0
      loop do
        eol = s.index("\r\n", pos) or break
        size = s.byteslice(pos, eol - pos).split(";", 2)[0].to_i(16)
        break if size.zero?

        out << s.byteslice(eol + 2, size)
        pos = eol + 2 + size + 2
      end
      out
    end
  end
end
