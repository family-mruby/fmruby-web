# picoruby-prism-ast: the API the CRuby prism gem (1.9) has, on both VMs.
# The whole tree is compared with CRuby's by prism_compare.rb.
require "prism"

test "parse gives a ParseResult with the tree, comments and no errors" do
  r = Prism.parse("x = 1 # one\nputs x\n")
  assert r.success?
  assert_equal false, r.failure?
  assert_equal [], r.errors
  assert_equal Prism::ProgramNode, r.value.class
  assert_equal :program_node, r.value.type
  assert_equal %i[local_variable_write_node call_node], r.value.statements.body.map(&:type)
  assert_equal ["# one"], r.comments.map(&:slice)
  assert_equal [:x], r.value.locals
end

test "Location: byte offsets, lines, columns and slice" do
  src = "a = \"\u3042\"\nfoo(:bar)\n"
  call = Prism.parse(src).value.statements.body[1]
  loc = call.location
  assert_equal 10, loc.start_offset
  assert_equal 19, loc.end_offset
  assert_equal [2, 0, 2, 9], [loc.start_line, loc.start_column, loc.end_line, loc.end_column]
  assert_equal "foo(:bar)", call.slice
  assert_equal 8, loc.start_character_offset
  sym = call.arguments.arguments[0]
  assert_equal "bar", sym.value_loc.slice
  # the prism 2.x name, beside 1.9's (CRuby's gem here is 1.9)
  assert_equal sym.value_loc, sym.content_loc unless GemTest.cruby?
  assert_equal "bar", sym.unescaped
end

test "fields, flags and the names of prism 1.9" do
  body = Prism.parse("unless a then b end\nwhile c do d end\nx&.y\n").value.statements.body
  assert_equal "unless", body[0].keyword_loc.slice
  assert_equal "unless", body[0].keyword
  assert_equal "while", body[1].keyword_loc.slice
  assert_equal "end", body[1].closing
  assert body[2].safe_navigation?
  assert_equal false, body[2].variable_call?
  assert body[2].newline?
  assert_equal %i[node_id location receiver call_operator_loc name message_loc opening_loc arguments closing_loc
                  equal_loc block], body[2].deconstruct_keys(nil).keys
end

test "compact_child_nodes, child_nodes and each_child_node" do
  call = Prism.parse("f(1, *a) { 2 }").value.statements.body[0]
  assert_equal %i[arguments_node block_node], call.compact_child_nodes.map(&:type)
  assert_equal [nil, :arguments_node, :block_node], call.child_nodes.map { |n| n&.type }
  got = []
  call.each_child_node { |n| got << n.type }
  assert_equal %i[arguments_node block_node], got
end

test "Visitor: visit_* and visit_child_nodes" do
  v = Class.new(Prism::Visitor) do
    attr_reader :names
    def visit_call_node(node)
      (@names ||= []) << node.name
      super
    end
  end.new
  Prism.parse("a.b(c(d))").value.accept(v)
  assert_equal %i[b a c d], v.names
end

test "integers, floats, strings and symbols" do
  body = Prism.parse("123456789012345678901234567890\n-7\n1.5\n'a\\'b'\n:\"x y\"\n").value.statements.body
  assert_equal 123456789012345678901234567890, body[0].value
  assert_equal(-7, body[1].value)
  assert_equal 1.5, body[2].value
  assert_equal "a'b", body[3].unescaped
  assert_equal "x y", body[4].unescaped
end

test "errors: type, message, location" do
  r = Prism.parse("def f(\n")
  assert r.failure?
  e = r.errors.first
  assert_equal Prism::ParseError, e.class
  assert e.type.is_a?(Symbol)
  assert e.message.is_a?(String)
  assert_equal 1, e.location.start_line
end

test "parse_file and the filepath and line options" do
  path = File.join(TEST_DIR, "prism_test.rb")
  r = Prism.parse_file(path)
  assert r.success?
  assert_equal "require", r.value.statements.body[0].message
  assert_equal 10, Prism.parse("x", line: 10).value.location.start_line
  assert_raise(ArgumentError) { Prism.parse("x", no_such_option: 1) }
end

# A node's children are held only by C while their parent is filled in, and
# filling it in can run a whole minor GC (the bytes trigger,
# GC.malloc_threshold): a child freed there left its parent pointing at a
# slot reused by some other object (doc/report/w2b.md). A low threshold makes
# that collection happen many times over one parse.
test "the tree survives collections made while it is built" do
  src = File.read(File.join(__dir__, "prism_compare.rb")) * 4
  saved = GC.malloc_threshold if GC.respond_to?(:malloc_threshold)
  GC.malloc_threshold = 16 * 1024 if saved
  begin
    3.times do
      queue = [Prism.parse(src).value]
      count = 0
      until queue.empty?
        n = queue.pop
        count += 1
        kids = n.compact_child_nodes
        assert kids.all? { |k| k.is_a?(Prism::Node) }, "a child of a #{n.type} is #{kids.reject { |k| k.is_a?(Prism::Node) }.map(&:class).uniq.inspect}"
        assert n.location.is_a?(Prism::Location), "the location of a #{n.type} is a #{n.location.class}"
        queue.concat(kids)
      end
      assert count > 1000, "#{count} nodes"
    end
  ensure
    GC.malloc_threshold = saved if saved
  end
end
