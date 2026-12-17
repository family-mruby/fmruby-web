# Zlib: the part of CRuby's that chunky_png and the RPG editor use.
module Zlib
  NO_COMPRESSION = 0
  BEST_SPEED = 1
  BEST_COMPRESSION = 9
  DEFAULT_COMPRESSION = -1
  FILTERED = 1
  HUFFMAN_ONLY = 2
  RLE = 3
  FIXED = 4
  DEFAULT_STRATEGY = 0
  MAX_WBITS = 15
  DEF_MEM_LEVEL = 8
  MAX_MEM_LEVEL = 9
  NO_FLUSH = 0
  SYNC_FLUSH = 2
  FULL_FLUSH = 3
  FINISH = 4

  def self.crc32(str = nil, crc = 0)
    return crc if str.nil?
    h, l = __crc32(str.to_s, (crc >> 16) & 0xffff, crc & 0xffff)
    (h << 16) | l
  end

  def self.adler32(str = nil, adler = 1)
    return adler if str.nil?
    h, l = __adler32(str.to_s, (adler >> 16) & 0xffff, adler & 0xffff)
    (h << 16) | l
  end

  def self.deflate(str, level = DEFAULT_COMPRESSION)
    Deflate.deflate(str, level)
  end

  def self.inflate(str)
    Inflate.inflate(str)
  end

  # What CRuby's deflate and inflate give: a binary string, so #length and
  # #[] count bytes (chunky_png writes a chunk's length with #length)
  def self.__binary(s)
    s.force_encoding(Encoding::BINARY)
  end

  class ZStream
    def close
      @closed = true
      nil
    end

    def closed?
      !!@closed
    end

    alias end close
    alias ended? closed?
  end

  # Input is kept and deflated as one piece at finish: the bytes are those
  # of Deflate.deflate over everything given (no partial flushes).
  class Deflate < ZStream
    def self.deflate(str, level = DEFAULT_COMPRESSION)
      Zlib.__binary(Zlib.__deflate(str.to_s, level, MAX_WBITS, DEF_MEM_LEVEL, DEFAULT_STRATEGY))
    end

    def initialize(level = DEFAULT_COMPRESSION, window_bits = MAX_WBITS, mem_level = DEF_MEM_LEVEL,
                   strategy = DEFAULT_STRATEGY)
      @args = [level || DEFAULT_COMPRESSION, window_bits || MAX_WBITS, mem_level || DEF_MEM_LEVEL,
               strategy || DEFAULT_STRATEGY]
      @buf = String.new
    end

    def <<(str)
      @buf << str.to_s
      self
    end

    def deflate(str, flush = NO_FLUSH)
      @buf << str.to_s
      flush == FINISH ? finish : ""
    end

    def finish
      out = Zlib.__binary(Zlib.__deflate(@buf, *@args))
      @buf = String.new
      out
    end
  end

  # Input is kept until it holds the whole stream; inflate gives "" until then.
  class Inflate < ZStream
    def self.inflate(str)
      out, finished, _used = Zlib.__inflate(str.to_s, MAX_WBITS)
      raise BufError, "buffer error" unless finished
      Zlib.__binary(out)
    end

    def initialize(window_bits = MAX_WBITS)
      @wbits = window_bits || MAX_WBITS
      @buf = String.new
      @done = false
    end

    def <<(str)
      @buf << str.to_s unless str.nil?
      self
    end

    def inflate(str)
      self << str
      return "" if @done
      out, finished, used = Zlib.__inflate(@buf, @wbits)
      return "" unless finished
      @done = true
      @rest = @buf.byteslice(used, @buf.bytesize - used)
      Zlib.__binary(out)
    end

    def finish
      out, finished, _used = Zlib.__inflate(@buf, @wbits)
      raise BufError, "buffer error" unless finished
      Zlib.__binary(out)
    end

    def finished?
      @done
    end
  end
end
