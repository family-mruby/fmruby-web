# A static file server for a built site (rake serve, rake serve:publish):
# files as they are, nothing computed. Listens on 127.0.0.1 only.
#
#   ruby web/serve.rb DIR [PORT] [PREFIX] [--home PATH] [--helper OPS_FILE CHECKOUT]
#
# PREFIX (default /) is the path DIR is served under: with /fmrb/dev/, DIR's
# studio/index.html is http://localhost:PORT/fmrb/dev/studio/index.html, as a
# host serving the site under that path would. A directory asked for without
# its slash is redirected to it (relative URLs depend on it), as nginx does.
# --home PATH: the top (/) redirects there (rake serve: rpg_editor/).
#
# --helper: this server is also the PC's helper (web/helper.rb) with the ops
# OPS_FILE defines, working in CHECKOUT. Then every fmrb-site.json it hands
# out carries config.helper (the helper's URL, this start's token, the ops),
# POST /fmrb-helper/OP is answered, and any request whose Host is not this
# server's own (localhost or 127.0.0.1 and the port) is refused.
require "socket"
require "json"

args = ARGV.dup
helper = nil
home = nil
if (i = args.index("--helper"))
  helper = args[i + 1, 2]
  abort "usage: serve.rb DIR [PORT] [PREFIX] [--home PATH] [--helper OPS_FILE CHECKOUT]" unless helper&.size == 2
  args.slice!(i, 3)
end
if (i = args.index("--home"))
  home = args[i + 1]
  args.slice!(i, 2)
end
dir = File.expand_path(args[0] || abort("usage: serve.rb DIR [PORT] [PREFIX] [--home PATH] [--helper OPS_FILE CHECKOUT]"))
port = Integer(args[1] || 8790)
prefix = "/#{args[2].to_s.delete_prefix('/').delete_suffix('/')}/".sub(%r{\A//\z}, "/")
TYPES = { ".html" => "text/html; charset=utf-8", ".js" => "text/javascript; charset=utf-8",
          ".mjs" => "text/javascript; charset=utf-8", ".css" => "text/css; charset=utf-8",
          ".json" => "application/json; charset=utf-8", ".wasm" => "application/wasm",
          ".png" => "image/png", ".svg" => "image/svg+xml", ".txt" => "text/plain; charset=utf-8",
          ".md" => "text/plain; charset=utf-8" }.freeze
if helper
  require_relative "helper"
  FmrbWeb::Helper.start(*helper)
end
server = TCPServer.new("127.0.0.1", port)
port = server.addr[1]
puts "serve: #{dir} at http://localhost:#{port}#{prefix}#{home} (Ctrl-C to stop)"
puts "serve: the helper (#{FmrbWeb::Helper.ops.join(', ')}) for #{FmrbWeb::Helper.checkout}" if helper
$stdout.flush
trap("INT") { server.close; exit }

def answer(s, status, type, body, extra = "")
  reason = { 200 => "OK", 301 => "Moved Permanently", 302 => "Found", 400 => "Bad Request", 403 => "Forbidden",
             404 => "Not Found", 405 => "Method Not Allowed", 413 => "Payload Too Large", 422 => "Unprocessable Entity",
             500 => "Internal Server Error" }[status] || "Status"
  s.write("HTTP/1.1 #{status} #{reason}\r\nContent-Type: #{type}\r\nContent-Length: #{body.bytesize}\r\n" \
          "Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n#{extra}Connection: close\r\n\r\n", body)
end

loop do
  sock = server.accept
  Thread.new(sock) do |s|
    line = s.gets("\r\n").to_s
    headers = {}
    while (h = s.gets("\r\n")) && h != "\r\n"
      k, v = h.split(":", 2)
      headers[k.strip.downcase] = v.to_s.strip if v
    end
    method, url = line.split(" ")
    path, query = url.to_s.split("?", 2)
    path = path.to_s.gsub("%20", " ")
    if helper && !["localhost:#{port}", "127.0.0.1:#{port}"].include?(headers["host"])
      answer(s, 403, "text/plain", "this server answers localhost only")
      next
    end
    if helper && path.start_with?(FmrbWeb::Helper::URL)
      len = headers["content-length"].to_i
      if len > FmrbWeb::Helper::MAX_BODY
        answer(s, 413, "application/json", JSON.generate({ "error" => "too large" }))
        next
      end
      body = len.positive? ? s.read(len).to_s : ""
      status, obj = FmrbWeb::Helper.handle(method, path.delete_prefix(FmrbWeb::Helper::URL), headers, body, port)
      answer(s, status, "application/json; charset=utf-8", JSON.generate(obj))
      next
    end
    if home && path == "/"
      answer(s, 302, "text/plain", "", "Location: #{prefix}#{home}\r\n")
      next
    end
    file = nil
    if path.start_with?(prefix)
      file = File.expand_path("./#{path.delete_prefix(prefix)}", dir)
      file = nil unless file == dir || file.start_with?("#{dir}/")
    end
    if file && File.directory?(file) && !path.end_with?("/")
      loc = "#{path}/#{query ? "?#{query}" : ''}"
      answer(s, 301, "text/plain", "", "Location: #{loc}\r\n")
      next
    end
    file = File.join(file, "index.html") if file && File.directory?(file)
    if file && File.file?(file)
      body = File.binread(file)
      if helper && File.basename(file) == "fmrb-site.json"
        site = JSON.parse(body)
        site["config"] = (site["config"] || {}).merge("helper" => FmrbWeb::Helper.config)
        body = JSON.pretty_generate(site)
      end
      answer(s, 200, TYPES[File.extname(file)] || "application/octet-stream", body)
    else
      answer(s, 404, "text/plain", "not found")
    end
  rescue StandardError => e
    warn "serve: #{e.class}: #{e.message}"
  ensure
    s.close
  end
rescue IOError
  break
end
