# Prism.parse and its kin, over Prism.__parse (src/prism_ast.c).
module Prism
  PARSE_OPTIONS = %i[filepath line version frozen_string_literal encoding main_script partial_script
                     command_line scopes freeze].freeze

  def self.parse(source, **options)
    unknown = options.keys - PARSE_OPTIONS
    raise ArgumentError, "unknown keyword: #{unknown.first.inspect}" unless unknown.empty?
    code = source.to_s.dup
    src = Source.new(code, options[:line] || 1)
    fsl = options[:frozen_string_literal]
    value, comments, magic, data, errors, warnings, offsets =
      __parse(src, code, options[:filepath], options[:line] || 1, options[:version],
              fsl.nil? ? -1 : (fsl ? 1 : 0))
    src.replace_offsets(offsets)
    loc = ->(pair) { Location.new(src, pair[0], pair[1]) }
    ParseResult.new(
      value,
      comments.map { |t, l| (t == 1 ? EmbDocComment : InlineComment).new(loc.call(l)) },
      magic.map { |k, v| MagicComment.new(loc.call(k), loc.call(v)) },
      data && loc.call(data),
      errors.map { |t, m, s, l, lv| ParseError.new(t, m, Location.new(src, s, l), %i[syntax argument load][lv]) },
      warnings.map { |t, m, s, l, lv| ParseWarning.new(t, m, Location.new(src, s, l), %i[default verbose][lv]) },
      src
    )
  end

  def self.parse_file(filepath, **options)
    parse(File.read(filepath), **options, filepath: filepath)
  end

  def self.parse_success?(source, **options)
    parse(source, **options).success?
  end

  def self.parse_failure?(source, **options)
    !parse_success?(source, **options)
  end

  def self.parse_comments(source, **options)
    parse(source, **options).comments
  end
end
