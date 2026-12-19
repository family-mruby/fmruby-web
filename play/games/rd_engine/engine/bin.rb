# rd_engine: RdBin, named chunks of raw bytes in one String.
#
# Large tables of numbers (a map's tiles, what each square is) stay in the
# String the file was read into: a value is one getbyte, nothing is built
# per square. tools/rdbin.rb writes the files; the layout is there.
class RdBin
  MAGIC = "RDB1"

  attr_reader :data

  # data: the whole file, as File.read gives it.
  def initialize(data)
    @data = data
    unless data.bytesize >= 8 && data.getbyte(0) == 82 && data.getbyte(1) == 68 &&
           data.getbyte(2) == 66 && data.getbyte(3) == 49   # "RDB1"
      raise "RdBin: not an RdBin file"
    end
    @chunks = {}
    n = data.getbyte(4)
    i = 0
    while i < n
      at = 8 + i * 12
      @chunks[data.byteslice(at, 4)] = [u32(at + 4), u32(at + 8)]
      i += 1
    end
  end

  def self.read(path) = new(File.read(path))

  def has?(tag) = @chunks.key?(tag)

  # Where a chunk starts in data, and how long it is.
  def offset(tag) = entry(tag)[0]
  def length(tag) = entry(tag)[1]

  # A chunk's bytes as a String of their own (a copy).
  def slice(tag)
    e = entry(tag)
    @data.byteslice(e[0], e[1])
  end

  def u8(at) = @data.getbyte(at)
  def u16(at) = @data.getbyte(at) | (@data.getbyte(at + 1) << 8)
  def u32(at) = u16(at) | (u16(at + 2) << 16)

  def set_u8(at, v)
    @data.setbyte(at, v)
  end

  private

  def entry(tag)
    @chunks[tag] || raise("RdBin: no chunk #{tag}")
  end
end
