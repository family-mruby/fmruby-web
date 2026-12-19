# WEBrick 1.9.2's own example, not one letter changed: a servlet (a
# subclass of WEBrick::HTTPServlet::AbstractServlet) mounted beside the
# files of ~/public_html. Each part between "from" and "end" is copied from
# the documentation of the webrick gem 1.9.2 (the file and section named).
# The documentation's next example (Configurable, "Servlet Configuration")
# is left out: its text does not parse, in CRuby 3.4 nor in PicoRuby (a
# %q{} literal followed by another string literal).
#
#   HOME=$PWD ruby servlet.rb         (CRuby: http://localhost:8000/simple)

# --- from lib/webrick.rb, "Starting an HTTP server" (also README.md, "Usage")
require 'webrick'

root = File.expand_path '~/public_html'
server = WEBrick::HTTPServer.new :Port => 8000, :DocumentRoot => root
# --- end

# --- from lib/webrick/httpservlet/abstract.rb, "A Simple Servlet"
class Simple < WEBrick::HTTPServlet::AbstractServlet
  def do_GET request, response
    status, content_type, body = do_stuff_with request

    response.status = status
    response['Content-Type'] = content_type
    response.body = body
  end

  def do_stuff_with request
    return 200, 'text/plain', 'you got a page'
  end
end
# --- end

# --- from lib/webrick/httpservlet/abstract.rb, "A Simple Servlet"
server.mount '/simple', Simple
# --- end

# --- from lib/webrick.rb, "Starting an HTTP server"
trap 'INT' do server.shutdown end

server.start
# --- end
