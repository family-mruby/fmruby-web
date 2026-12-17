# Core methods CRuby has and the mruby VM does not (or not with these
# arguments). Each is defined only where missing.

class << Encoding
  def default_external = (@default_external ||= Encoding::UTF_8) unless Encoding.respond_to?(:default_external)
  def default_internal = @default_internal unless Encoding.respond_to?(:default_internal)

  unless Encoding.respond_to?(:default_external=)
    def default_external=(enc)
      @default_external = enc
    end
  end

  unless Encoding.respond_to?(:default_internal=)
    def default_internal=(enc)
      @default_internal = enc
    end
  end
end

class String
  # each_line(chomp: true): the separator taken off each line
  alias_method :__compat_each_line, :each_line

  def each_line(separator = "\n", chomp: false, &block)
    return to_enum(:each_line, separator, chomp: chomp) unless block
    return __compat_each_line(separator, &block) unless chomp

    __compat_each_line(separator) do |line|
      block.call(separator == "\n" ? line.chomp : line.delete_suffix(separator))
    end
    self
  end

  def lines(separator = "\n", chomp: false)
    out = []
    each_line(separator, chomp: chomp) { |l| out << l }
    out
  end
end

class IO
  def set_encoding(*) = self unless method_defined?(:set_encoding)
end

module Kernel
  # load(path, module): the file's top-level methods become private methods
  # of the module and its constants the module's, as CRuby's wrap does
  alias_method :__compat_load, :load

  def load(path, wrap = false)
    return __compat_load(path) unless wrap.is_a?(Module)

    before = wrap.instance_methods(false)
    wrap.module_eval(File.read(path), path)
    added = wrap.instance_methods(false) - before
    wrap.send(:private, *added) unless added.empty?
    true
  end
end

module Process
  CLOCK_REALTIME = 0 unless const_defined?(:CLOCK_REALTIME)
  CLOCK_MONOTONIC = 1 unless const_defined?(:CLOCK_MONOTONIC)
  CLOCK_PROCESS_CPUTIME_ID = 2 unless const_defined?(:CLOCK_PROCESS_CPUTIME_ID)

  unless respond_to?(:clock_gettime)
    def self.clock_gettime(id, unit = :float_second)
      t = __clock(id)
      case unit
      when :float_second then t
      when :float_millisecond then t * 1000.0
      when :float_microsecond then t * 1_000_000.0
      when :second then t.to_i
      when :millisecond then (t * 1000).to_i
      when :microsecond then (t * 1_000_000).to_i
      when :nanosecond then (t * 1_000_000_000).to_i
      else raise ArgumentError, "unexpected unit: #{unit}"
      end
    end
  end
end
