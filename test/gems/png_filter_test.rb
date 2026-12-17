# PngFilter.unfilter! (picoruby-png-filter, mruby only): each filter type,
# pixel size and first/later line gives the bytes chunky_png's Ruby loops
# give (their logic, copied here as the reference). On CRuby there is no
# PngFilter; the reference alone runs.
module PngFilterCase
  def self.lcg(n, seed)
    x = seed
    s = String.new
    n.times { x = (x * 1103515245 + 12345) & 0x7fffffff; s << ((x >> 16) & 0xff).chr }
    s.b
  end

  # chunky_png 1.4.0 decode_png_str_scanline_{sub,up,average,paeth}
  def self.reference(stream, pos, prev_pos, len, ps)
    t = stream.getbyte(pos)
    (1..len).each do |i|
      a = i > ps ? stream.getbyte(pos + i - ps) : 0
      b = prev_pos ? stream.getbyte(prev_pos + i) : 0
      c = prev_pos && i > ps ? stream.getbyte(prev_pos + i - ps) : 0
      add = case t
            when 0 then 0
            when 1 then a
            when 2 then b
            when 3 then (a + b) >> 1
            when 4
              p = a + b - c
              pa = (p - a).abs
              pb = (p - b).abs
              pc = (p - c).abs
              pa <= pb ? (pa <= pc ? a : c) : (pb <= pc ? b : c)
            end
      stream.setbyte(pos + i, (stream.getbyte(pos + i) + add) & 0xff)
    end
  end
end

test "PngFilter.unfilter! gives chunky_png's bytes" do
  fast = Object.const_defined?(:PngFilter)
  [1, 2, 3, 4, 8].each do |ps|
    len = ps * 37
    (0..4).each do |type|
      [false, true].each do |later|
        s = PngFilterCase.lcg((len + 1) * 2, ps * 10 + type)
        pos = later ? len + 1 : 0
        s.setbyte(pos, type)
        want = s.dup
        PngFilterCase.reference(want, pos, later ? 0 : nil, len, ps)
        assert want != s || type.zero? || (type == 2 && !later), "the reference changed nothing (type #{type})"
        next unless fast

        got = s.dup
        assert_equal true, PngFilter.unfilter!(got, pos, later ? 0 : nil, len, ps)
        assert_equal want, got, "type #{type}, pixel size #{ps}, #{later ? 'a later line' : 'the first line'}"
      end
    end
  end
  next unless fast

  s = PngFilterCase.lcg(20, 1)
  s.setbyte(0, 9)
  assert_equal false, PngFilter.unfilter!(s.dup, 0, nil, 10, 1)
  assert_raise(IndexError) { PngFilter.unfilter!(s.dup, 0, nil, 20, 1) }
end
