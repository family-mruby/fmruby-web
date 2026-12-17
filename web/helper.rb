# The helper: the few things a page's VM cannot do inside the browser (a
# docker container, git, a folder outside the one the page was given), done
# by rake serve on the PC for the pages it serves. Nothing of the app's
# content is here: the app names its ops in a Ruby file of its own (its
# site.json's "helper"), which defines them with FmrbWeb::Helper.op and
# calls the app's own code (the same code its CRuby version calls).
#
# web/serve.rb answers POST /fmrb-helper/OP with it when started with
# --helper; the page learns the URL, the token and the ops from the
# fmrb-site.json serve.rb hands out (config.helper), and the VM calls them
# with FmrbWeb.helper (web/ruby/fmrb_web.rb). A request is taken only when
#   - it came to 127.0.0.1 with a Host of this server (localhost or 127.0.0.1
#     and its port: a page of another name resolved here is refused),
#   - its Origin is this server's (a page of another origin is refused),
#   - it carries this start's token (X-Fmrb-Helper), and
#   - its op is one the app defined; its arguments are checked by the op.
# An op gets a Hash (the request's JSON) and returns what goes back as
# {"result": ...}; FmrbWeb::Helper::Refused (or an error the op names as
# its refusal) is answered 422 with {"error": message}.
require "json"
require "securerandom"

module FmrbWeb
  module Helper
    class Refused < StandardError; end

    URL = "/fmrb-helper/"
    MAX_BODY = 64 * 1024 * 1024

    @ops = {}
    @refusals = [Refused]
    @lock = Mutex.new

    class << self
      # The checkout the app's ops work in (rake serve's EDITOR_DIR).
      attr_reader :checkout, :token

      def op(name, &blk)
        @ops[name.to_s] = blk
      end

      def ops = @ops.keys.sort

      # Errors of the app's own an op may raise as a refusal (422).
      def refusal(*classes) = @refusals.concat(classes)

      # Loads the app's ops; a new token for this start.
      def start(ops_file, checkout)
        @checkout = File.expand_path(checkout)
        @token = SecureRandom.hex(24)
        load File.expand_path(ops_file)
        raise "helper: #{ops_file} defines no op" if @ops.empty?
      end

      # What the page is told (fmrb-site.json's config.helper).
      def config = { "url" => URL, "token" => @token, "ops" => ops }

      # A request: [status, Hash]. headers have lower-case names.
      def handle(method, op, headers, body, port)
        here = ["localhost:#{port}", "127.0.0.1:#{port}"]
        return [403, { "error" => "the helper answers its own host only" }] unless here.include?(headers["host"])
        return [405, { "error" => "POST only" }] unless method == "POST"
        return [403, { "error" => "the helper answers pages of its own origin only" }] unless here.map { |h| "http://#{h}" }.include?(headers["origin"])

        site = headers["sec-fetch-site"]
        return [403, { "error" => "the helper answers pages of its own origin only" }] if site && site != "same-origin"
        return [403, { "error" => "no token or a wrong one" }] unless same?(headers["x-fmrb-helper"].to_s, @token)

        blk = @ops[op] or return [404, { "error" => "no such op: #{op}" }]
        args = JSON.parse(body.to_s.empty? ? "{}" : body)
        return [400, { "error" => "the body must be a JSON object" }] unless args.is_a?(Hash)

        result = @lock.synchronize { blk.call(args) }
        [200, { "result" => result }]
      rescue JSON::ParserError => e
        [400, { "error" => "JSON: #{e.message}" }]
      rescue *@refusals => e
        [422, { "error" => e.message }]
      rescue StandardError => e
        warn "helper: #{op}: #{e.class}: #{e.message}\n  #{(e.backtrace || [])[0, 6].join("\n  ")}"
        [500, { "error" => "#{e.class}: #{e.message}" }]
      end

      # A path an op takes from the page, relative and inside: segments of
      # letters, digits and . _ - @ + and spaces, none of them . or ..
      # Raises Refused otherwise.
      def rel!(path)
        s = path.to_s
        ok = !s.empty? && s.bytesize < 512 && s.split("/", -1).all? { |p| p.match?(/\A[\w .@+-]+\z/) && !%w[. ..].include?(p) }
        raise Refused, "not a path the helper takes: #{s.inspect}" unless ok

        s
      end

      private

      def same?(a, b)
        return false unless b && a.bytesize == b.bytesize

        a.bytes.zip(b.bytes).reduce(0) { |acc, (x, y)| acc | (x ^ y) }.zero?
      end
    end
  end
end
