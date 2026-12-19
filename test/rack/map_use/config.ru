# map and use: a middleware of our own (a header and a body around the
# app's), rack's own (ETag, Head, MethodOverride), and apps mapped under
# paths with SCRIPT_NAME and PATH_INFO split as Rack::URLMap does.
class Stamp
  def initialize(app, name)
    @app = app
    @name = name
  end

  def call(env)
    status, headers, body = @app.call(env)
    headers["x-stamp"] = @name
    parts = []
    body.each { |s| parts << s }
    body.close if body.respond_to?(:close)
    [status, headers, ["[#{@name}]", *parts]]
  end
end

where = lambda { |label|
  lambda { |env|
    req = Rack::Request.new(env)
    text = "#{label} method=#{req.request_method} script_name=#{req.script_name} " \
           "path_info=#{req.path_info} fullpath=#{req.fullpath}\n"
    [200, { "content-type" => "text/plain; charset=utf-8" }, [text]]
  }
}

use Rack::MethodOverride
use Rack::Head
use Rack::ETag
use Stamp, "outer"

map "/api" do
  use Stamp, "api"
  map "/v1" do
    run where.call("v1")
  end
  run where.call("api")
end

map "/" do
  run where.call("top")
end
