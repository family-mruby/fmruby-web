# A form: GET / shows it, POST / answers with what was sent (Rack::Request's
# form parsing, nested names and UTF-8), GET /search echoes the query.
use Rack::ContentLength

FORM = <<~HTML
  <!DOCTYPE html>
  <html><head><meta charset="utf-8"><title>Form</title></head><body>
  <form method="post" action="">
    <input name="name"> <input name="tags[]"> <input name="tags[]">
    <input name="user[city]"> <button>Send</button>
  </form>
  </body></html>
HTML

def page(title, rows)
  items = rows.map { |k, v| "<li>#{Rack::Utils.escape_html(k)}: #{Rack::Utils.escape_html(v)}</li>" }
  "<!DOCTYPE html>\n<html><head><meta charset=\"utf-8\"><title>#{title}</title></head>" \
    "<body><ul>#{items.join}</ul></body></html>\n"
end

run lambda { |env|
  req = Rack::Request.new(env)
  html = { "content-type" => "text/html; charset=utf-8" }
  case [req.request_method, req.path_info]
  when ["GET", "/"]
    [200, html, [FORM]]
  when ["POST", "/"]
    p = req.POST
    rows = [["name", p["name"].to_s], ["chars", p["name"].to_s.length.to_s],
            ["tags", Array(p["tags"]).join("|")], ["city", (p["user"] || {})["city"].to_s],
            ["media_type", req.media_type.to_s]]
    [200, html, [page("Sent", rows)]]
  when ["GET", "/search"]
    rows = req.GET.sort.map { |k, v| [k, v.is_a?(Array) ? v.join("|") : v.to_s] }
    rows << ["query_string", req.query_string]
    [200, html, [page("Search", rows)]]
  else
    [404, { "content-type" => "text/plain" }, ["no #{req.path_info}\n"]]
  end
}
