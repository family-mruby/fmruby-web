# Zlib: checksums, inflate of what deflate gives, and deflate's bytes the
# same as CRuby's. zlib_expected.txt holds CRuby's deflate bytes (SHA-256)
# for each input and level; on CRuby the test checks the file against the
# real thing, so the mruby run compares with CRuby through it.
require "zlib"
require "digest"

module ZlibCase
  # The inputs: text, repeats, bytes from an LCG, and RGBA rows of the kind
  # chunky_png deflates (filter byte + pixels).
  def self.inputs
    lcg = ->(n, seed) { x = seed; s = String.new; n.times { x = (x * 1103515245 + 12345) & 0x7fffffff; s << ((x >> 16) & 0xff).chr }; s }
    rows = String.new
    40.times do |y|
      rows << 0.chr
      48.times { |x| rows << [(x * 5) & 0xff, (y * 7) & 0xff, ((x ^ y) * 3) & 0xff, 255].pack("C4") }
    end
    {
      "empty" => "",
      "short" => "hello",
      "text" => "The quick brown fox jumps over the lazy dog. " * 40,
      "utf8" => "あいうえお、かきくけこ。" * 30,
      "random" => lcg.(5000, 7),
      "lowent" => lcg.(20000, 3).bytes.map { |b| (b & 3).chr }.join,
      "rgba_rows" => rows,
    }
  end

  LEVELS = [-1, 0, 1, 6, 9].freeze

  def self.expected_path = File.join(TEST_DIR, "zlib_expected.txt")

  def self.table
    out = {}
    inputs.each do |name, data|
      LEVELS.each { |lv| out["#{name} #{lv}"] = Digest::SHA256.hexdigest(Zlib::Deflate.deflate(data.b, lv)) }
    end
    out
  end
end

test "crc32 and adler32" do
  assert_equal 907060870, Zlib.crc32("hello")
  assert_equal 0, Zlib.crc32("")
  assert_equal 0, Zlib.crc32
  assert_equal Zlib.crc32("helloworld"), Zlib.crc32("world", Zlib.crc32("hello"))
  assert_equal 0xCBF43926, Zlib.crc32("123456789")
  assert_equal 103547413, Zlib.adler32("hello")
  assert_equal 1, Zlib.adler32("")
  assert_equal Zlib.adler32("helloworld"), Zlib.adler32("world", Zlib.adler32("hello"))
end

test "inflate gives back what deflate took" do
  ZlibCase.inputs.each do |name, data|
    [-1, 0, 9].each do |lv|
      assert_equal data.b, Zlib::Inflate.inflate(Zlib::Deflate.deflate(data, lv)).b, "#{name} #{lv}"
    end
  end
  assert_equal "abc", Zlib.inflate(Zlib.deflate("abc"))
end

test "Inflate.new with << and finish (chunky_png's IDAT)" do
  data = ZlibCase.inputs["rgba_rows"]
  z = Zlib::Deflate.deflate(data)
  st = Zlib::Inflate.new
  st << z.byteslice(0, 100)
  st << z.byteslice(100, z.bytesize - 100)
  out = st.finish
  st.close
  assert_equal data.b, out.b
end

test "Deflate.new and finish give Deflate.deflate's bytes" do
  data = ZlibCase.inputs["text"]
  d = Zlib::Deflate.new(Zlib::BEST_COMPRESSION)
  d << data.byteslice(0, 10)
  d << data.byteslice(10, data.bytesize - 10)
  assert_equal Zlib::Deflate.deflate(data, 9), d.finish
end

test "deflate and inflate give binary strings (length counts bytes)" do
  d = Zlib::Deflate.deflate("あいう" * 50)
  assert_equal d.bytesize, d.length
  assert_equal Encoding::BINARY, d.encoding
  assert_equal Encoding::BINARY, Zlib::Inflate.inflate(d).encoding
  assert_equal 450, Zlib::Inflate.inflate(d).length
end

test "a broken stream raises Zlib::Error" do
  assert_raise(Zlib::Error) { Zlib::Inflate.inflate("not zlib at all") }
  assert_raise(Zlib::Error) { Zlib::Inflate.inflate(Zlib::Deflate.deflate("abc" * 100).byteslice(0, 8)) }
end

test "deflate bytes are CRuby's" do
  if GemTest.cruby? && ENV["ZLIB_EXPECTED_WRITE"]
    File.write(ZlibCase.expected_path, ZlibCase.table.map { |k, v| "#{k} #{v}\n" }.join)
  end
  exp = {}
  File.read(ZlibCase.expected_path).each_line do |l|
    a = l.split(" ")
    exp["#{a[0]} #{a[1]}"] = a[2]
  end
  act = ZlibCase.table
  assert_equal ZlibCase.inputs.size * ZlibCase::LEVELS.size, exp.size, "zlib_expected.txt entries"
  act.each { |k, v| assert_equal exp[k], v, "deflate #{k}" }
end
