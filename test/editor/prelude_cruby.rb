# CRuby side: record each failure (the reference run of the checks).
$hx_fails = []
def __hx_fail(line, e)
  $hx_fails << { "line" => line, "class" => e.class.name, "msg" => e.message.to_s[0, 300],
                 "bt" => Array(e.backtrace).first(8) }
  nil
end
