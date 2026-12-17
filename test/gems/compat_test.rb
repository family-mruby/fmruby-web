# picoruby-cruby-compat: the same answers as CRuby's own classes.
require "strscan"
require "fileutils"
require "tmpdir"
require "stringio"
require "securerandom"
require "cgi"
require "uri"

test "require of the features is true or false, never an error" do
  %w[strscan fileutils tmpdir stringio securerandom cgi thread].each do |f|
    r = require(f)
    assert r == true || r == false, f
  end
end

test "Encoding.default_external=" do
  Encoding.default_external = Encoding::UTF_8
  assert_equal Encoding::UTF_8, Encoding.default_external
end

test "each_line and lines with chomp:" do
  s = "a\nbb\r\nc"
  out = []
  s.each_line(chomp: true) { |l| out << l }
  assert_equal ["a", "bb", "c"], out
  out = []
  s.each_line { |l| out << l }
  assert_equal ["a\n", "bb\r\n", "c"], out
  assert_equal ["a", "bb", "c"], s.lines(chomp: true)
  assert_equal ["x|", "y"], "x|y".each_line("|").to_a
end

test "strftime %L and %N" do
  t = Time.at(1_700_000_000, 123_456)
  assert_equal "123", t.strftime("%L")
  assert_equal "123456000", t.strftime("%N")
  assert_equal "123456", t.strftime("%6N")
  assert_equal "%L", t.strftime("%%L")
  assert_equal t.strftime("%Y%m%d-%H%M%S") + "-123", t.strftime("%Y%m%d-%H%M%S-%L")
end

test "Process.clock_gettime" do
  a = Process.clock_gettime(Process::CLOCK_MONOTONIC)
  b = Process.clock_gettime(Process::CLOCK_MONOTONIC)
  assert a.is_a?(Float)
  assert b >= a
  assert Process.clock_gettime(Process::CLOCK_MONOTONIC, :millisecond).is_a?(Integer)
  assert (Process.clock_gettime(Process::CLOCK_REALTIME) - Time.now.to_f).abs < 2
end

test "Mutex and ConditionVariable on one thread" do
  m = Mutex.new
  assert_equal 3, m.synchronize { 1 + 2 }
  cv = ConditionVariable.new
  cv.signal
  cv.broadcast
  assert !m.locked?
end

test "StringScanner" do
  s = StringScanner.new("ab 12 あい cd")
  assert_equal "ab", s.scan(/[a-z]+/)
  assert_equal 2, s.pos
  assert_equal nil, s.scan(/[a-z]+/)
  assert_equal 1, s.skip(/\s+/)
  assert_equal "12", s.check(/\d+/)
  assert_equal 3, s.pos
  assert_equal "12", s.scan(/(\d)(\d)/)
  assert_equal "1", s[1]
  assert_equal "2", s[2]
  s.skip(/ /)
  assert_equal "あい", s.scan(/[^ ]+/)
  assert_equal 12, s.pos
  assert_equal " c", s.peek(2)
  assert_equal " cd", s.rest
  assert_equal " c", s.scan_until(/c/)
  assert_equal "d", s.getch
  assert s.eos?
  s.pos = 0
  assert_equal nil, s.scan("zz")
  assert_equal "ab", s.scan("ab")
  s.unscan
  assert_equal 0, s.pos
  assert_equal 2, s.match?(/ab/)
  s.terminate
  assert s.eos?
end

test "FileUtils and Dir.mktmpdir" do
  kept = nil
  Dir.mktmpdir("compat") do |d|
    kept = d
    assert File.directory?(d)
    FileUtils.mkdir_p("#{d}/a/b/c")
    FileUtils.mkdir_p("#{d}/a/b/c")
    assert File.directory?("#{d}/a/b/c")
    File.write("#{d}/a/f.txt", "x")
    FileUtils.cp("#{d}/a/f.txt", "#{d}/a/b")
    assert_equal "x", File.read("#{d}/a/b/f.txt")
    FileUtils.cp_r("#{d}/a", "#{d}/z")
    assert_equal "x", File.read("#{d}/z/b/f.txt")
    FileUtils.mv("#{d}/z/f.txt", "#{d}/z/g.txt")
    assert File.exist?("#{d}/z/g.txt")
    FileUtils.rm_f("#{d}/nothing")
    FileUtils.rm_f(["#{d}/z/g.txt"])
    assert !File.exist?("#{d}/z/g.txt")
    FileUtils.touch("#{d}/t")
    assert File.exist?("#{d}/t")
    assert FileUtils.compare_file("#{d}/a/f.txt", "#{d}/a/b/f.txt")
    # rm_rf removes a link, never what it points at
    Dir.mkdir("#{d}/keep")
    File.write("#{d}/keep/k", "k")
    Dir.mkdir("#{d}/gone")
    File.symlink("#{d}/keep", "#{d}/gone/link")
    FileUtils.rm_rf("#{d}/gone")
    assert !File.exist?("#{d}/gone")
    assert_equal "k", File.read("#{d}/keep/k")
    FileUtils.rm_rf("#{d}/nothing/at/all")
  end
  assert !File.exist?(kept)
  d = Dir.mktmpdir
  assert File.directory?(d)
  FileUtils.rm_rf(d)
  assert !File.exist?(d)
end

test "StringIO" do
  io = StringIO.new
  io.puts "a", ["b", "c"]
  io.print "d", 1
  io << "e"
  io.write("f", "g")
  io.printf("%02d", 7)
  assert_equal "a\nb\nc\nd1efg07", io.string
  io.rewind
  assert_equal "a\n", io.gets
  assert_equal "b", io.gets(chomp: true)
  assert_equal "c\n", io.read(2)
  assert_equal "d1efg07", io.read
  assert_equal nil, io.read(1)
  assert_equal "", io.read
  assert io.eof?
  io = StringIO.new("hello world".dup)
  io.seek(6)
  io.write("WORLD")
  assert_equal "hello WORLD", io.string
  io.pos = 0
  assert_equal "h".ord, io.getbyte
  assert_equal "e", io.getc
  assert_equal ["llo WORLD"], io.readlines
  io = StringIO.new("x\ny\n")
  assert_equal ["x", "y"], io.each_line(chomp: true).to_a
  io = StringIO.new("abc", "rb")
  io.set_encoding(Encoding::BINARY)
  assert_equal "ab", io.read(2)
  b = StringIO.new
  b.set_encoding("ASCII-8BIT")
  b.write([0x89, 0x50].pack("C*"))
  assert_equal 2, b.string.bytesize
end

test "SecureRandom" do
  h = SecureRandom.hex(4)
  assert_equal 8, h.size
  assert h.match?(/\A[0-9a-f]{8}\z/)
  assert_equal 32, SecureRandom.hex.size
  assert_equal 16, SecureRandom.random_bytes(16).bytesize
  assert SecureRandom.uuid.match?(/\A\h{8}-\h{4}-4\h{3}-[89ab]\h{3}-\h{12}\z/)
end

test "CGI.escape and escapeHTML" do
  assert_equal "a+b%26c%3D%E3%81%82%2A~-._", CGI.escape("a b&c=あ*~-._")
  assert_equal "&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;", CGI.escapeHTML("<a href=\"x\">&'</a>")
  assert_equal "<a>&'\"", CGI.unescapeHTML("&lt;a&gt;&amp;&#39;&quot;")
  assert_equal "a b&c=あ", CGI.unescape("a+b%26c%3D%E3%81%82")
end

test "URI.decode_www_form and _component" do
  assert_equal "a b/あ", URI.decode_www_form_component("a+b%2F%E3%81%82")
  assert_equal [["a", "1"], ["b", "x y"], ["c", ""]], URI.decode_www_form("a=1&b=x+y&c=")
  assert_equal [], URI.decode_www_form("")
  assert_raise(ArgumentError) { URI.decode_www_form_component("%zz") }
end

test "load(path, module)" do
  Dir.mktmpdir("compat") do |d|
    File.write("#{d}/defs.rb", "W = 3\ndef twice(x) = x * 2\ndef thrice(x) = x * W\n")
    mod = Module.new
    load("#{d}/defs.rb", mod)
    assert_equal [:thrice, :twice], mod.private_instance_methods(false).sort
    assert !Object.private_method_defined?(:twice)
    mod.send(:public, *mod.private_instance_methods(false))
    mod.extend(mod)
    assert_equal 8, mod.twice(4)
    assert_equal 9, mod.thrice(3)
  end
end

test "Set keeps the order things were added in" do
  require "set"
  s = Set.new([300, 5, 17, 2, 9].sort)
  assert_equal [2, 5, 9, 17, 300], s.to_a
  sub = Class.new(Set) { def initialize(e) = super(e.sort.freeze) }
  assert_equal [[2, 0], [5, 1], [9, 2]], sub.new([9, 2, 5]).each_with_index.to_a
  s << 2 << 1
  assert_equal [2, 5, 9, 17, 300, 1], s.to_a
  assert s.include?(17)
  assert_equal nil, s.add?(5)
  assert_equal Set[1, 2], Set[2, 1]
  assert_equal [1, 3], (Set[1, 2, 3] - [2]).to_a
  assert_equal [2], (Set[1, 2] & [2, 4]).to_a
  assert_equal [1, 2, 4], (Set[1, 2] | [2, 4]).to_a
  assert Set[1, 2].subset?(Set[1, 2, 3])
  assert_equal Set[1, 2], [1, 2, 2].to_set
  assert_equal({ true => Set[2, 4], false => Set[1, 3] }, Set[1, 2, 3, 4].classify(&:even?))
  h = { Set[1, 2] => :a }
  assert_equal :a, h[Set[1, 2]]
end
