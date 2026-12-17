# What the browser build must have (rake test:browser): the JS bridge
# reaching the page's DOM, Regexp from mruby-regexp, Struct, and our gems.
# Funicular is not in the build (W5); it is there when "funicular" says so.
r = {}
begin
  app = JS.document.getElementById("app")
  el = JS.document.createElement("div")
  el[:id] = "hello"
  el[:textContent] = "Hello 1"
  app.appendChild(el)
  r["dom"] = JS.document.getElementById("hello")[:textContent].to_s
rescue Exception => e
  r["dom"] = "#{e.class}: #{e.message}"
end
r["funicular"] = Object.const_defined?(:Funicular)
r["regexp"] = ("a1" =~ /\A[a-z]\d\z/)
r["regexp_miss"] = ("a12" =~ /\A[a-z]\d\z/).inspect
r["regexp_capture"] = [("key=val" =~ /(?<k>\w+)=/) && $~[:k], ("key=val" =~ /=(\w+)/) && $1]
r["scan"] = "a1 b2 c3".scan(/([a-z])(\d)/)
r["struct"] = Struct.new(:a).new(1).a
r["set"] = Set.new([1, 2, 2]).size
r["strftime"] = Time.at(0, 123_456).strftime("%L")
require "zlib"
require "digest"
r["crc32"] = Zlib.crc32("123456789")
r["deflate_text_9"] = Digest::SHA256.hexdigest(Zlib::Deflate.deflate("The quick brown fox jumps over the lazy dog. " * 40, 9))
r["inflate"] = Zlib::Inflate.inflate(Zlib::Deflate.deflate("abc" * 10)) == "abc" * 10
require "strscan"
s = StringScanner.new("ab 12")
r["strscan"] = [s.scan(/\w+/), s.skip(/ /), s.scan(/\d+/)]
require "prism"
# node type and byte location in pre-order; rake test:browser makes the same
# list with CRuby's prism (keep the two in step)
PRISM_SRC = "s = \"\u3042\"\nfoo(:bar, 1) unless s.empty?\n"
walk = lambda do |n, out|
  l = n.location
  out << "#{n.type} #{l.start_offset}+#{l.length} #{l.start_line}:#{l.start_column}"
  n.compact_child_nodes.each { |c| walk.call(c, out) }
  out
end
r["prism"] = walk.call(Prism.parse(PRISM_SRC).value, [])
JS.global[:fmrbWebCheck] = JSON.generate(r)
