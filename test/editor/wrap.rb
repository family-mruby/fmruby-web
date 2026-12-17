# Wrap each statement of a test script (top level, and the bodies of blocks and
# begin/if at those levels, but not lambdas or defs) in begin/rescue so that a
# failure is recorded with its line and the script goes on.
require "prism"
src = File.binread(ARGV[0])
res = Prism.parse(src)
abort res.errors.map(&:message).join("\n") unless res.success?
edits = []
heredoc_end = lambda do |node|
  e = node.location.end_offset
  stack = [node]
  until stack.empty?
    n = stack.pop
    if n.respond_to?(:opening_loc) && n.respond_to?(:closing_loc) && n.opening_loc && n.closing_loc &&
       n.opening_loc.slice.start_with?("<<")
      e = [e, n.closing_loc.end_offset].max
    end
    stack.concat(n.compact_child_nodes)
  end
  e
end
skip_block = lambda do |call|
  (call.receiver.nil? && %i[lambda proc define_method loop].include?(call.name)) ||
    (call.receiver.is_a?(Prism::ConstantReadNode) && call.receiver.name == :Thread)
end
descend = nil
$hx_depth = 0
MAXD = (ENV["HX_DEPTH"] || 9).to_i
wrap_stmts = lambda do |stmts|
  return unless stmts.is_a?(Prism::StatementsNode)
  return if $hx_depth >= MAXD
  return if $hx_depth >= 1 && (ENV["HX_EXCL"] || "").split(",").include?("#{stmts.location.start_line}-#{stmts.location.end_line}")
  $hx_depth += 1
  stmts.body.each do |s|
    edits << [s.location.start_offset, "begin\n"]
    edits << [heredoc_end.call(s), "\nrescue Exception => __hxe\n__hx_fail(#{s.location.start_line}, __hxe)\nend\n"]
    descend.call(s)
  end
  $hx_depth -= 1
  if false
  end
end
descend = lambda do |n|
  case n
  when Prism::LambdaNode, Prism::DefNode, Prism::ClassNode, Prism::ModuleNode then nil
  when Prism::CallNode
    if n.block.is_a?(Prism::BlockNode) && !skip_block.call(n)
      wrap_stmts.call(n.block.body) if n.block.body.is_a?(Prism::StatementsNode)
    end
    n.compact_child_nodes.each { |c| descend.call(c) unless c.equal?(n.block) || c.is_a?(Prism::StatementsNode) }
  when Prism::BeginNode
    return if n.rescue_clause || n.ensure_clause
    wrap_stmts.call(n.statements)
  when Prism::IfNode, Prism::UnlessNode
    return if n.statements && n.statements.location.start_offset < n.predicate.location.start_offset
    return if n.is_a?(Prism::IfNode) && n.if_keyword_loc.nil?
    wrap_stmts.call(n.statements)
    sub = n.respond_to?(:subsequent) ? n.subsequent : n.else_clause
    descend.call(sub) if sub
  when Prism::ElseNode
    wrap_stmts.call(n.statements)
  when Prism::LocalVariableWriteNode, Prism::MultiWriteNode
    descend.call(n.value)
  else
    nil
  end
end
wrap_stmts.call(res.value.statements)
out = src.dup
edits.sort_by { |o, _| -o }.each { |o, t| out.insert(o, t) } # stable enough: same offsets keep order reversed
File.binwrite(ARGV[1], File.binread(ARGV[2]) + "\n" + out)
