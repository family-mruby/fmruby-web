# SecureRandom, CGI's escaping and URI's form decoding.
module SecureRandom
  def self.random_bytes(n = 16)
    if Random.respond_to?(:urandom)
      Random.urandom(n)
    else
      s = String.new
      n.times { s << rand(256).chr }
      s
    end
  end

  def self.hex(n = 16)
    random_bytes(n).unpack1("H*")
  end

  def self.random_number(n = 0)
    return rand if n.nil? || n == 0
    rand(n)
  end

  def self.uuid
    h = hex(16)
    v = (h[16, 1].to_i(16) & 0x3 | 0x8).to_s(16)
    "#{h[0, 8]}-#{h[8, 4]}-4#{h[13, 3]}-#{v}#{h[17, 3]}-#{h[20, 12]}"
  end

  def self.alphanumeric(n = 16)
    chars = [*"A".."Z", *"a".."z", *"0".."9"]
    s = String.new
    n.times { s << chars[rand(chars.size)] }
    s
  end
end

module CGI
  # Everything but a-zA-Z0-9_.-~ as %XX, the space as +
  def self.escape(s)
    out = String.new
    s.to_s.each_byte do |b|
      if (b >= 48 && b <= 57) || (b >= 65 && b <= 90) || (b >= 97 && b <= 122) || b == 95 || b == 46 || b == 45 || b == 126
        out << b.chr
      elsif b == 32
        out << "+"
      else
        out << "%" << b.to_s(16).upcase.rjust(2, "0")
      end
    end
    out
  end

  def self.unescape(s)
    URI.decode_www_form_component(s)
  end

  def self.escapeHTML(s)
    s.to_s.gsub("&", "&amp;").gsub("<", "&lt;").gsub(">", "&gt;").gsub('"', "&quot;").gsub("'", "&#39;")
  end

  def self.unescapeHTML(s)
    s.to_s.gsub("&lt;", "<").gsub("&gt;", ">").gsub("&quot;", '"').gsub("&#39;", "'").gsub("&amp;", "&")
  end

  class << self
    alias escape_html escapeHTML
    alias h escapeHTML
    alias unescape_html unescapeHTML
  end
end

module URI
  unless respond_to?(:decode_www_form_component)
    # "+" as a space and %XX as the byte; the result read as UTF-8
    def self.decode_www_form_component(str, _enc = nil)
      s = str.to_s
      out = String.new
      i = 0
      n = s.bytesize
      while i < n
        b = s.getbyte(i)
        if b == 43
          out << " "
          i += 1
        elsif b == 37
          hex = s.byteslice(i + 1, 2)
          raise ArgumentError, "invalid %-encoding (#{s})" unless hex && hex.bytesize == 2 && hex.match?(/\A[0-9a-fA-F]{2}\z/)
          out << hex.to_i(16).chr
          i += 3
        else
          out << b.chr
          i += 1
        end
      end
      out.force_encoding("UTF-8")
    end
  end

  unless respond_to?(:decode_www_form)
    def self.decode_www_form(str, _enc = nil, separator: "&", use__charset_: false, isindex: false)
      return [] if str.nil? || str.empty?
      str.split(separator).reject(&:empty?).map do |kv|
        k, v = kv.split("=", 2)
        [decode_www_form_component(k), decode_www_form_component(v.to_s)]
      end
    end
  end
end
