# WEBrick 1.9.2's own example, not one letter changed: a server that hands
# out the files of ~/public_html (WEBrick::HTTPServlet::FileHandler, mounted
# by :DocumentRoot). Each part between "from" and "end" is copied from the
# documentation of the webrick gem 1.9.2 (the file and section named).
#
#   HOME=$PWD ruby public_html.rb     (CRuby: ~ is this directory; http://localhost:8000/)

# --- from lib/webrick.rb, "Starting an HTTP server" (also README.md, "Usage")
require 'webrick'

root = File.expand_path '~/public_html'
server = WEBrick::HTTPServer.new :Port => 8000, :DocumentRoot => root
# --- end

# --- from lib/webrick.rb, "Starting an HTTP server"
trap 'INT' do server.shutdown end

server.start
# --- end
