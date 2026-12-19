# Static files: Rack::Static serves /css and /img from public/ (whole and
# by range), the rest goes to the app; Rack::ContentType on the app's answer.
use Rack::Static, urls: ["/css", "/img"], root: "public",
                  header_rules: [[:all, { "cache-control" => "public, max-age=60" }]]
use Rack::ContentType, "text/html; charset=utf-8"

run lambda { |env|
  if env["PATH_INFO"] == "/"
    [200, {}, ["<!DOCTYPE html>\n<html><head><link rel=\"stylesheet\" href=\"css/site.css\"></head>" \
               "<body><h1>Static</h1><img src=\"img/dot.png\"></body></html>\n"]]
  else
    [404, { "content-type" => "text/plain" }, ["not here: #{env['PATH_INFO']}\n"]]
  end
}
