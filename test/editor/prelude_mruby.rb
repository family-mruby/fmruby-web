# mruby side: record failures, and a tolerant require. Prism is the VM's own
# (lib/gems/picoruby-prism-ast).
$hx_fails = []
$hx_missing_req = []
def __hx_fail(line, e)
  $hx_fails << { "line" => line, "class" => e.class.to_s, "msg" => e.message.to_s[0, 300], "bt" => (e.backtrace || [])[0, 8] }
  nil
end
module Kernel
  alias_method :hx_orig_require, :require
  def require(name)
    hx_orig_require(name)
  rescue LoadError => e
    $hx_missing_req << name unless $hx_missing_req.include?(name)
    false
  end
end
require "json"
require "digest"
