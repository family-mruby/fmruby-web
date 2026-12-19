# Files of public/ handed out by Rack::Static; anything else goes to the app.
use Rack::Static, urls: ["/css", "/index.html"], root: "public"

run lambda { |env|
  [302, { "location" => "index.html" }, []]
}
