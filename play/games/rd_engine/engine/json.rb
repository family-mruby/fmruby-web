# rd_engine: a JSON reader that walks the text byte by byte
# (a copy of nova_front's NfJson; apps do not share files).
#
# The board's JSON.parse is written in Ruby and steps through the text with
# String#[] by character. On text with Japanese in it every such step
# counts the characters from the start again, so the whole parse grows with
# the square of the length: dungeon_tale's scenario.json (8.6 KB) took about 21 seconds on
# a P4-Nano. Here every step is getbyte (one byte, no counting) and a string
# is cut out whole with byteslice, so the time grows with the length.
#
# Takes standard JSON; numbers with a fraction or an exponent become Floats.
class RdJson
  def self.parse(text)
    new(text).value_at_top
  end

  def initialize(text)
    @s = text
    @i = 0
    @n = text.bytesize
  end

  def value_at_top
    v = value
    space
    fail_at("extra text") if @i < @n
    v
  end

  private

  QUOTE = 34      # "
  BACKSLASH = 92  # \

  def fail_at(what)
    raise ::JSON::ParserError.new("#{what} at byte #{@i}")
  end

  def space
    while @i < @n
      c = @s.getbyte(@i)
      break unless c == 32 || c == 10 || c == 13 || c == 9
      @i += 1
    end
  end

  def value
    space
    case @s.getbyte(@i)
    when 123 then object   # {
    when 91 then array     # [
    when QUOTE then string
    when 116 then word("true", true)
    when 102 then word("false", false)
    when 110 then word("null", nil)
    when nil then fail_at("end of text")
    else number
    end
  end

  def object
    h = {}
    @i += 1
    space
    if @s.getbyte(@i) == 125   # }
      @i += 1
      return h
    end
    while true
      space
      fail_at("expected a key") unless @s.getbyte(@i) == QUOTE
      key = string
      space
      fail_at("expected ':'") unless @s.getbyte(@i) == 58
      @i += 1
      h[key] = value
      space
      c = @s.getbyte(@i)
      @i += 1
      return h if c == 125     # }
      fail_at("expected ',' or '}'") unless c == 44
    end
  end

  def array
    a = []
    @i += 1
    space
    if @s.getbyte(@i) == 93    # ]
      @i += 1
      return a
    end
    while true
      a << value
      space
      c = @s.getbyte(@i)
      @i += 1
      return a if c == 93      # ]
      fail_at("expected ',' or ']'") unless c == 44
    end
  end

  # From the opening quote; the plain runs are cut out whole.
  def string
    @i += 1
    out = nil
    from = @i
    while @i < @n
      c = @s.getbyte(@i)
      if c == QUOTE
        part = @s.byteslice(from, @i - from)
        @i += 1
        return out ? out + part : part
      elsif c == BACKSLASH
        part = @s.byteslice(from, @i - from)
        out = out ? out + part + escape : part + escape
        from = @i
      else
        @i += 1
      end
    end
    fail_at("unterminated string")
  end

  # From the backslash; leaves @i after the escape.
  def escape
    c = @s.getbyte(@i + 1)
    @i += 2
    case c
    when 110 then "\n"   # n
    when 116 then "\t"   # t
    when 114 then "\r"   # r
    when 98 then "\b"    # b
    when 102 then "\f"   # f
    when 117 then unicode
    when nil then fail_at("unterminated string")
    else c.chr           # " \ / and anything else as itself
    end
  end

  # After \u: four hex digits (a surrogate pair is joined), as UTF-8.
  def unicode
    code = hex4
    if code >= 0xD800 && code <= 0xDBFF && @s.getbyte(@i) == BACKSLASH && @s.getbyte(@i + 1) == 117
      @i += 2
      low = hex4
      code = 0x10000 + ((code - 0xD800) << 10) + (low - 0xDC00)
    end
    utf8(code)
  end

  def hex4
    code = 0
    4.times do
      c = @s.getbyte(@i) || fail_at("short \\u escape")
      d = if c >= 48 && c <= 57 then c - 48
          elsif c >= 97 && c <= 102 then c - 87
          elsif c >= 65 && c <= 70 then c - 55
          else fail_at("bad hex digit")
          end
      code = code * 16 + d
      @i += 1
    end
    code
  end

  def utf8(code)
    if code < 0x80
      code.chr
    elsif code < 0x800
      (0xC0 | (code >> 6)).chr + (0x80 | (code & 0x3F)).chr
    elsif code < 0x10000
      (0xE0 | (code >> 12)).chr + (0x80 | ((code >> 6) & 0x3F)).chr + (0x80 | (code & 0x3F)).chr
    else
      (0xF0 | (code >> 18)).chr + (0x80 | ((code >> 12) & 0x3F)).chr +
        (0x80 | ((code >> 6) & 0x3F)).chr + (0x80 | (code & 0x3F)).chr
    end
  end

  def word(text, val)
    fail_at("expected #{text}") unless @s.byteslice(@i, text.length) == text
    @i += text.length
    val
  end

  def number
    from = @i
    neg = @s.getbyte(@i) == 45   # -
    @i += 1 if neg
    int = 0
    digits = 0
    float = false
    while @i < @n
      c = @s.getbyte(@i)
      if c >= 48 && c <= 57
        int = int * 10 + (c - 48) unless float
        digits += 1
      elsif c == 46 || c == 101 || c == 69 || ((c == 43 || c == 45) && float)
        float = true            # . e E, and the exponent's sign
      else
        break
      end
      @i += 1
    end
    fail_at("unexpected character") if digits == 0
    return @s.byteslice(from, @i - from).to_f if float
    neg ? -int : int
  end
end
