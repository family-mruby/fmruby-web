# Wrap, and while mrbc refuses (a jump past 16 bits), stop wrapping inside the
# innermost wrapped block around the line it names.
require "prism"
src, out, pre, mrbc = ARGV
fit = "#{out}.fit.mrb"
tree = Prism.parse(File.read(src)).value
ranges = []
walk = ->(n) { ranges << [n.location.start_line, n.location.end_line] if n.is_a?(Prism::StatementsNode); n.compact_child_nodes.each { |c| walk.(c) } }
walk.(tree)
excl = []
loop do
  ENV["HX_EXCL"] = excl.join(",")
  system("ruby", File.join(__dir__, "wrap.rb"), src, out, pre, exception: true)
  err = `#{mrbc} -o #{fit} #{out} 2>&1`
  break puts("ok, excluded #{excl.inspect}") unless err.include?("error")
  l = err[/:(\d+): /, 1].to_i
  lines = File.readlines(out)
  orig = lines[l..].join[/__hx_fail\((\d+)/, 1].to_i
  r = ranges.select { |a, b| a <= orig && orig <= b && !excl.include?("#{a}-#{b}") && a > 58 }.min_by { |a, b| b - a }
  r ||= ranges.select { |a, b| !excl.include?("#{a}-#{b}") && a > 58 }.max_by { |a, b| b - a }
  abort "stuck at #{orig} line #{l} excl=#{excl} cand=#{ranges.select { |a, b| a <= orig && orig <= b }}" unless r
  excl << "#{r[0]}-#{r[1]}"
end
File.delete(fit) if File.exist?(fit)
