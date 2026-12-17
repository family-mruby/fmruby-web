# The parts of the CRuby prism gem's Ruby layer that the node classes stand
# on: Source, Location, comments, diagnostics, the parse results, Node and
# BasicVisitor. Offsets are in bytes, as in CRuby. The node classes come from
# the generated prism_ast_nodes.rb; Prism.parse is in 90_parse.rb.
module Prism
  VERSION = "1.9.0"

  class Source
    attr_reader :source, :start_line, :offsets

    def initialize(source, start_line = 1, offsets = [])
      @source = source
      @start_line = start_line
      @offsets = offsets
    end

    def replace_start_line(start_line)
      @start_line = start_line
    end

    def replace_offsets(offsets)
      @offsets = offsets
    end

    def lines
      @source.lines
    end

    def slice(byte_offset, length)
      @source.byteslice(byte_offset, length)
    end

    def line(byte_offset)
      @start_line + find_line(byte_offset)
    end

    def line_start(byte_offset)
      @offsets[find_line(byte_offset)]
    end

    def line_end(byte_offset)
      @offsets[find_line(byte_offset) + 1] || @source.bytesize
    end

    def column(byte_offset)
      byte_offset - line_start(byte_offset)
    end

    def character_offset(byte_offset)
      @source.byteslice(0, byte_offset).length
    end

    def character_column(byte_offset)
      character_offset(byte_offset) - character_offset(line_start(byte_offset))
    end

    private

    # The index of the line that holds byte_offset (a binary search)
    def find_line(byte_offset)
      left = 0
      right = @offsets.length - 1
      while left <= right
        mid = left + (right - left) / 2
        o = @offsets[mid]
        return mid if o == byte_offset
        if o < byte_offset
          left = mid + 1
        else
          right = mid - 1
        end
      end
      left - 1
    end
  end

  class Location
    attr_reader :source, :start_offset, :length

    def initialize(source, start_offset, length)
      @source = source
      @start_offset = start_offset
      @length = length
    end

    def copy(source: self.source, start_offset: self.start_offset, length: self.length)
      Location.new(source, start_offset, length)
    end

    def chop
      copy(length: length == 0 ? length : length - 1)
    end

    def end_offset
      @start_offset + @length
    end

    def slice
      @source.slice(@start_offset, @length)
    end

    def source_lines
      @source.lines
    end

    def slice_lines
      line_start = @source.line_start(@start_offset)
      line_end = @source.line_end(end_offset)
      @source.slice(line_start, line_end - line_start)
    end

    def start_line
      @source.line(@start_offset)
    end

    def end_line
      @source.line(end_offset)
    end

    def start_line_slice
      offset = @source.line_start(@start_offset)
      @source.slice(offset, @start_offset - offset)
    end

    def start_column
      @source.column(@start_offset)
    end

    def end_column
      @source.column(end_offset)
    end

    def start_character_offset
      @source.character_offset(@start_offset)
    end

    def end_character_offset
      @source.character_offset(end_offset)
    end

    def start_character_column
      @source.character_column(@start_offset)
    end

    def end_character_column
      @source.character_column(end_offset)
    end

    def deconstruct_keys(keys)
      { start_offset: start_offset, end_offset: end_offset }
    end

    def ==(other)
      other.is_a?(Location) && other.start_offset == start_offset && other.end_offset == end_offset
    end

    def join(other)
      raise "Incompatible sources" if source != other.source
      raise "Incompatible locations" if start_offset > other.start_offset
      Location.new(source, start_offset, other.end_offset - start_offset)
    end

    def adjoin(string)
      line_suffix = @source.slice(end_offset, @source.line_end(end_offset) - end_offset)
      idx = line_suffix.index(string)
      raise "Could not find #{string}" if idx.nil?
      Location.new(source, start_offset, length + idx + string.bytesize)
    end

    def inspect
      "#<Prism::Location @start_offset=#{@start_offset} @length=#{@length} start_line=#{start_line}>"
    end
  end

  class Comment
    attr_reader :location

    def initialize(location)
      @location = location
    end

    def deconstruct_keys(keys)
      { location: location }
    end

    def slice
      location.slice
    end
  end

  class InlineComment < Comment
    def trailing?
      !location.start_line_slice.strip.empty?
    end

    def inspect
      "#<Prism::InlineComment @location=#{location.inspect}>"
    end
  end

  class EmbDocComment < Comment
    def trailing?
      false
    end

    def inspect
      "#<Prism::EmbDocComment @location=#{location.inspect}>"
    end
  end

  class MagicComment
    attr_reader :key_loc, :value_loc

    def initialize(key_loc, value_loc)
      @key_loc = key_loc
      @value_loc = value_loc
    end

    def key
      key_loc.slice
    end

    def value
      value_loc.slice
    end

    def deconstruct_keys(keys)
      { key_loc: key_loc, value_loc: value_loc }
    end
  end

  class ParseError
    attr_reader :type, :message, :location, :level

    def initialize(type, message, location, level)
      @type = type
      @message = message
      @location = location
      @level = level
    end

    def deconstruct_keys(keys)
      { type: type, message: message, location: location, level: level }
    end

    def inspect
      "#<Prism::ParseError @type=#{type.inspect} @message=#{message.inspect} @location=#{location.inspect} @level=#{level.inspect}>"
    end
  end

  class ParseWarning
    attr_reader :type, :message, :location, :level

    def initialize(type, message, location, level)
      @type = type
      @message = message
      @location = location
      @level = level
    end

    def deconstruct_keys(keys)
      { type: type, message: message, location: location, level: level }
    end

    def inspect
      "#<Prism::ParseWarning @type=#{type.inspect} @message=#{message.inspect} @location=#{location.inspect} @level=#{level.inspect}>"
    end
  end

  class Result
    attr_reader :comments, :magic_comments, :data_loc, :errors, :warnings, :source

    def initialize(comments, magic_comments, data_loc, errors, warnings, source)
      @comments = comments
      @magic_comments = magic_comments
      @data_loc = data_loc
      @errors = errors
      @warnings = warnings
      @source = source
    end

    def deconstruct_keys(keys)
      { comments: comments, magic_comments: magic_comments, data_loc: data_loc, errors: errors, warnings: warnings }
    end

    def success?
      errors.empty?
    end

    def failure?
      !success?
    end
  end

  class ParseResult < Result
    attr_reader :value

    def initialize(value, comments, magic_comments, data_loc, errors, warnings, source)
      @value = value
      super(comments, magic_comments, data_loc, errors, warnings, source)
    end

    def deconstruct_keys(keys)
      super.merge(value: value)
    end
  end

  module NodeFlags
    NEWLINE = 1
    STATIC_LITERAL = 2
  end

  # The base of the generated node classes. The parser (src/prism_ast.c) sets
  # @source, @node_id, @location, @flags and the fields directly.
  class Node
    attr_reader :source, :node_id, :location, :flags
    protected :flags

    def newline?
      (@flags & NodeFlags::NEWLINE) != 0
    end

    def static_literal?
      (@flags & NodeFlags::STATIC_LITERAL) != 0
    end

    def start_offset
      @location.start_offset
    end

    def end_offset
      @location.end_offset
    end

    def slice
      @location.slice
    end

    def slice_lines
      @location.slice_lines
    end

    def source_lines
      @location.source_lines
    end
    alias script_lines source_lines

    # The keys of the node's fields, as the CRuby prism gem lists them
    def deconstruct_keys(keys)
      all = self.class::KEYS
      h = {}
      (keys || all).each { |k| h[k] = __send__(k) if all.include?(k) }
      h
    end

    def breadth_first_search(&block)
      queue = [self]
      until queue.empty?
        node = queue.shift
        return node if yield(node)
        queue.concat(node.compact_child_nodes)
      end
      nil
    end
    alias find breadth_first_search

    def tunnel(line, column)
      queue = [self]
      result = []
      until queue.empty?
        node = queue.shift
        result << node
        found = node.compact_child_nodes.find do |child|
          loc = child.location
          loc.start_line <= line && line <= loc.end_line &&
            (loc.start_line != line || loc.start_column <= column) &&
            (loc.end_line != line || column < loc.end_column)
        end
        queue << found if found
      end
      result
    end

    def inspect
      s = slice
      s = "#{s[0, 40]}..." if s.length > 40
      "#<#{self.class} #{s.inspect}>"
    end
  end

  class BasicVisitor
    def visit(node)
      node&.accept(self)
    end

    def visit_all(nodes)
      nodes.each { |node| node&.accept(self) }
    end

    def visit_child_nodes(node)
      node.each_child_node { |n| n.accept(self) }
    end
  end
end
