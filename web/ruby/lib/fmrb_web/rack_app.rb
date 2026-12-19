# Rack in front of FmrbWeb: a request the page sent (FmrbWeb::Request) made
# into a Rack env as the SPEC says, answered by a Rack app (a config.ru read
# by rack's own Rack::Builder), and the app's [status, headers, body] made
# into FmrbWeb's answer.
#
#   require "fmrb_web/rack_app"
#   FmrbWeb.app = FmrbWeb::RackApp.load("/rack/config.ru", mount: "/app")
#
# mount: the path the Service Worker hands to the VM (the site's prefix);
# what comes after it is PATH_INFO, and SCRIPT_NAME is the page's own path
# up to it (the site may sit under any path), so URLs the app builds from
# Rack::Request (script_name, url) point back into the site.
#
# rack and its helpers are required only by load, so an app that does not
# use Rack (the RPG editor) never reads them.
require "stringio"

module FmrbWeb
  class RackApp
    attr_reader :app, :mount

    # Rack::Builder.parse_file of config_ru, run from its directory (as
    # rackup run there: Rack::Static's root: "public" is beside config.ru).
    def self.load(config_ru, mount: "/app")
      require "rack"
      Dir.chdir(File.dirname(config_ru))
      new(::Rack::Builder.parse_file(File.basename(config_ru)), mount: mount)
    end

    def initialize(app, mount: "/app")
      @app = app
      @mount = mount.to_s.chomp("/")
    end

    # FmrbWeb.app's call: [status, {name => value}, body as bytes]
    def call(req)
      env = env_for(req)
      status, headers, body = @app.call(env)
      h = flat_headers(headers)
      # a redirect to the app's own top is kept in the site (FmrbWeb.location_in_site)
      h.each_key do |k|
        h[k] = FmrbWeb.location_in_site(h[k], env["HTTP_HOST"].to_s, env["SCRIPT_NAME"]) if k.downcase == "location"
      end
      [status.to_i, h, read_body(body, env["REQUEST_METHOD"] == "HEAD")]
    end

    # The Rack env of a request. req has method, path, query (a Hash),
    # headers (names in lower case) and body; and, when the page sent them,
    # raw_path (the path as in the URL, %XX kept), query_string (as in the
    # URL), base (the page's path in front of raw_path) and scheme.
    def env_for(req)
      raw = field(req, :raw_path) || req.path.to_s
      base = field(req, :base).to_s.chomp("/")
      if !@mount.empty? && (raw == @mount || raw.start_with?("#{@mount}/"))
        script_name = base + @mount
        path_info = raw[@mount.length..]
      else
        script_name = base
        path_info = raw
      end
      path_info = "/#{path_info}" unless path_info.start_with?("/")
      qs = field(req, :query_string)
      qs = URI.encode_www_form(req.query || {}) if qs.nil?
      scheme = field(req, :scheme) || "http"
      headers = req.headers || {}
      host = headers["host"].to_s
      name, port = host.split(":", 2)
      body = req.body.to_s.b
      input = StringIO.new(body)
      input.set_encoding(Encoding::BINARY)
      env = {
        "REQUEST_METHOD" => req.method.to_s.upcase,
        "SCRIPT_NAME" => script_name,
        "PATH_INFO" => path_info,
        "QUERY_STRING" => qs.to_s,
        "SERVER_NAME" => name.to_s.empty? ? "localhost" : name,
        "SERVER_PORT" => port || (scheme == "https" ? "443" : "80"),
        "SERVER_PROTOCOL" => "HTTP/1.1",
        "rack.url_scheme" => scheme,
        "rack.input" => input,
        "rack.errors" => $stderr,
        "rack.multithread" => false,
        "rack.multiprocess" => false,
        "rack.run_once" => false,
        "rack.hijack?" => false,
        "rack.response_finished" => []
      }
      headers.each do |k, v|
        k = k.to_s.downcase
        case k
        when "content-type" then env["CONTENT_TYPE"] = v.to_s
        when "content-length" then next
        else env["HTTP_#{k.upcase.tr('-', '_')}"] = v.to_s
        end
      end
      env["CONTENT_LENGTH"] = body.bytesize.to_s unless body.empty?
      env
    end

    private

    def field(req, name)
      req.respond_to?(name) ? req.send(name) : nil
    end

    # A header's values given as an Array (Rack 3) joined, as one line each
    # way can carry them
    def flat_headers(headers)
      h = {}
      (headers || {}).each { |k, v| h[k.to_s] = v.is_a?(Array) ? v.join(", ") : v.to_s }
      h
    end

    # The body's strings as one string of bytes; closed after, as the SPEC
    # asks. A streaming body (call(stream) instead of each) writes into a
    # StringIO.
    def read_body(body, head)
      out = String.new
      if body.respond_to?(:each)
        body.each { |s| out << s.to_s.b unless head }
      elsif body.respond_to?(:call)
        io = StringIO.new(String.new)
        body.call(io)
        out << io.string.b unless head
      end
      out
    ensure
      body.close if body.respond_to?(:close)
    end
  end
end
