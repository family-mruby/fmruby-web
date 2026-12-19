# WEBrick 1.9.2's own example, not one letter changed: a block answering
# every request (mount_proc). Each part between "from" and "end" is copied
# from the documentation of the webrick gem 1.9.2 (the file and section named).
#
#   HOME=$PWD ruby mount_proc.rb      (CRuby: http://localhost:8000/)

# --- from lib/webrick.rb, "Starting an HTTP server" (also README.md, "Usage")
require 'webrick'

root = File.expand_path '~/public_html'
server = WEBrick::HTTPServer.new :Port => 8000, :DocumentRoot => root
# --- end

# --- from lib/webrick.rb, "Custom Behavior"
server.mount_proc '/' do |req, res|
  res.body = 'Hello, world!'
end
# --- end

# --- from lib/webrick.rb, "Starting an HTTP server"
trap 'INT' do server.shutdown end

server.start
# --- end
