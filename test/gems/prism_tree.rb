# Dump the Prism tree of each source in a canonical text, the same on CRuby
# (the prism gem) and on the mruby VM (picoruby-prism-ast), so the two can be
# compared line by line (rake test:gems).
#
#   ruby prism_tree.rb LIST OUT          LIST: one source path per line
#
# Per source: a header line, then one line per node (depth, type, location
# with lines and columns, raw flags, fields), then the comments, errors and
# warnings. Strings are written as hex unless printable ASCII; floats as
# their IEEE bytes.
require "prism"

module PrismTree
  module_function

  SYMBOL_ENCODING = Prism::SymbolFlags::FORCED_UTF8_ENCODING | Prism::SymbolFlags::FORCED_BINARY_ENCODING |
                    Prism::SymbolFlags::FORCED_US_ASCII_ENCODING
  REGEXP_ENCODING = Prism::RegularExpressionFlags::FORCED_UTF8_ENCODING |
                    Prism::RegularExpressionFlags::FORCED_BINARY_ENCODING |
                    Prism::RegularExpressionFlags::FORCED_US_ASCII_ENCODING

  def str(s)
    b = s.b
    b.bytes.all? { |c| c >= 0x20 && c < 0x7f } ? "\"#{b}\"" : "x#{b.unpack1('H*')}"
  end

  def loc(l)
    "#{l.start_offset}+#{l.length}@#{l.start_line}:#{l.start_column}-#{l.end_line}:#{l.end_column}"
  end

  def val(v)
    case v
    when nil then "nil"
    when true, false, Integer then v.to_s
    when Float then "f#{[v].pack('G').unpack1('H*')}"
    when Symbol then ":#{str(v.to_s)}"
    when String then str(v)
    when Prism::Location then loc(v)
    when Prism::Node then "<#{v.type}>"
    when Array then "[#{v.map { |x| val(x) }.join(' ')}]"
    else "?#{v.class}"
    end
  end

  def node(n, depth, out)
    fields = n.deconstruct_keys(nil).reject { |k, _| k == :node_id || k == :location }
    flags = n.send(:flags)
    # A symbol's forced_*_encoding? flags are not compared: prism 1.9 carries
    # the encoding of an earlier string's \x escape over to later symbols
    # (2.x does not), and the mruby VM has no encodings
    flags &= ~SYMBOL_ENCODING if n.type == :symbol_node
    # Prism 2.x changed two more flags, neither of them read by Ruby code
    # that walks the tree: a regexp with \p{..} is forced UTF-8 rather than
    # US-ASCII, and __FILE__ is no longer a static literal
    flags &= ~REGEXP_ENCODING if n.type == :regular_expression_node
    flags &= ~Prism::NodeFlags::STATIC_LITERAL if n.type == :source_file_node
    line = +"#{depth} #{n.type} #{loc(n.location)} f#{flags}"
    fields.each do |k, v|
      # prism 1.9 gives the empty content of :"" a location at offset 0
      v = "empty" if k == :value_loc && v && v.length == 0 && n.unescaped.empty?
      line << " #{k}=#{val(v)}"
    end
    out << line
    n.compact_child_nodes.each { |c| node(c, depth + 1, out) }
  end

  def dump(path, out)
    src = File.read(path)
    r = Prism.parse(src)
    out << "== #{path} #{src.bytesize} #{r.errors.empty? ? 'valid' : 'errors'}"
    node(r.value, 0, out)
    r.comments.each { |c| out << "comment #{c.class.name.split('::').last} #{loc(c.location)}" }
    # compared as sets: prism 2.x lists some warnings in another order
    diag = r.errors.map { |e| "error #{e.type} #{loc(e.location)} #{str(e.message)}" }.sort
    # prism 2.0 no longer warns of `a /b/` (ambiguous_slash)
    diag.concat(r.warnings.reject { |e| e.type == :ambiguous_slash }
                          .map { |e| "warning #{e.type} #{loc(e.location)} #{str(e.message)}" }.sort)
    out.concat(diag)
    out << "data #{r.data_loc ? loc(r.data_loc) : 'nil'}"
  end
end

list, out_path = ARGV
out = []
File.read(list).split("\n").each { |p| PrismTree.dump(p, out) unless p.empty? }
File.open(out_path, "w") { |f| out.each { |l| f.write(l); f.write("\n") } }
