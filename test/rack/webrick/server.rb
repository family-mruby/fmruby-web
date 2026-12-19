# WEBrick as its documentation shows it: a proc, a servlet with do_GET and
# do_POST, the files of a directory (FileHandler) and a redirect.
#
#   ruby server.rb [PORT]
require "webrick"

port = (ARGV[0] || 8000).to_i
root = File.join(__dir__, "htdocs")
server = WEBrick::HTTPServer.new(Port: port, DocumentRoot: root)

server.mount_proc("/hello") do |req, res|
  res.content_type = "text/plain; charset=utf-8"
  res.body = "Hello, #{req.query['name'] || 'world'}!\n"
end

class FormServlet < WEBrick::HTTPServlet::AbstractServlet
  def do_GET(req, res)
    res.content_type = "text/html; charset=utf-8"
    res.body = <<~HTML
      <!DOCTYPE html>
      <html><head><meta charset="utf-8"><title>Form</title></head><body>
      <form method="post" action="form"><input name="name"> <button>Send</button></form>
      </body></html>
    HTML
  end

  def do_POST(req, res)
    res.content_type = "text/plain; charset=utf-8"
    res.body = req.query.keys.sort.map { |k| "#{k}: #{req.query[k]}\n" }.join
  end
end
server.mount("/form", FormServlet)

server.mount_proc("/go") do |_req, res|
  res.set_redirect(WEBrick::HTTPStatus::Found, "/hello?name=redirect")
end

trap("INT") { server.shutdown }
server.start
