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

# --- what rack needs (R1); the same answers as CRuby's ---------------------
require "tempfile"
require "time"

test "a file that is not there raises Errno::ENOENT, a SystemCallError" do
  e = begin
    File.open("/no/such/dir/file")
  rescue SystemCallError => x
    x
  end
  assert e.is_a?(Errno::ENOENT), e.class.to_s
  assert_equal Errno::ENOENT::Errno, e.errno
  assert e.message.start_with?("No such file or directory"), e.message
  assert_raise(Errno::ENOENT) { File.read("/no/such/file") }
  assert_raise(Errno::ENOENT) { File.mtime("/no/such/file") }
  Dir.mktmpdir do |d|
    assert_raise(Errno::EEXIST) { Dir.mkdir(d) }
  end
end

test "Errno classes made as CRuby makes them" do
  assert Errno::EMFILE < SystemCallError
  assert SystemCallError < StandardError
  assert_equal Errno::ENOENT, SystemCallError.new("x", Errno::ENOENT::Errno).class
  assert_equal "No such file or directory - x", Errno::ENOENT.new("x").message
  assert_equal Errno::EAGAIN, Errno::EWOULDBLOCK
  # a subclass, as rack's multipart parser makes one
  k = Class.new(Errno::EMFILE)
  assert_raise(SystemCallError) { raise k, "too many" }
end

test "ruby2_keywords marks a method and changes nothing" do
  c = Class.new do
    def m(*args) = args
    ruby2_keywords(:m) if respond_to?(:ruby2_keywords, true)
  end
  assert Module.private_method_defined?(:ruby2_keywords) || Module.method_defined?(:ruby2_keywords)
  assert_equal [1, { a: 2 }], c.new.m(1, a: 2)
  pr = proc { |*a| a }
  assert_equal pr, pr.ruby2_keywords
end

test "Array#to_ary is the array itself" do
  a = [1, 2]
  assert a.respond_to?(:to_ary)
  assert a.to_ary.equal?(a)
end

test "Regexp::NOENCODING and FIXEDENCODING" do
  assert_equal 32, Regexp::NOENCODING
  assert_equal 16, Regexp::FIXEDENCODING
  assert_equal 0, Regexp.new("^/a", Regexp::NOENCODING) =~ "/ab"
end

test "Encoding.find, name_list and the errors" do
  assert_equal Encoding::UTF_8, Encoding.find("utf-8")
  assert_equal Encoding::BINARY, Encoding.find("binary")
  assert_equal Encoding::US_ASCII, Encoding.find("US-ASCII")
  assert_equal Encoding::UTF_8, Encoding.find(Encoding::UTF_8)
  assert_raise(ArgumentError) { Encoding.find("no-such-encoding") }
  names = Encoding.name_list
  assert names.include?("UTF-8") && names.include?("ASCII-8BIT") && names.include?("BINARY")
  assert Encoding::CompatibilityError < EncodingError
  assert Encoding::UndefinedConversionError < EncodingError
  assert_equal false, "x".encoding.dummy?
  assert_equal true, Encoding::ISO_2022_JP.dummy?
end

test "StringIO keeps the encoding set and gives the string's otherwise" do
  assert_equal Encoding::BINARY, StringIO.new("a".b).external_encoding
  assert_equal Encoding::UTF_8, StringIO.new(+"a").external_encoding
  io = StringIO.new(+"a")
  io.set_encoding(Encoding::BINARY)
  assert_equal Encoding::BINARY, io.external_encoding
  io = StringIO.new(+"a")
  io.binmode
  assert_equal Encoding::BINARY, io.external_encoding
end

test "StringScanner#concat and <<" do
  s = StringScanner.new(+"ab")
  s.scan(/a/)
  s << "cd"
  assert_equal "bcd", s.rest
  s.concat("e")
  assert_equal "bcde", s.rest
  assert_equal 1, s.pos
end

test "Tempfile: a file of its own, removed on close!" do
  t = Tempfile.new(["fmrb", ".bin"])
  path = t.path
  assert path.end_with?(".bin")
  assert File.exist?(path)
  t.binmode
  t.write("abc")
  t.rewind
  assert_equal "abc", t.read
  assert_equal 3, t.size
  t.close!
  assert !File.exist?(path)
  kept = nil
  Tempfile.create("fmrb") do |f|
    kept = f.path
    f.write("x")
    assert File.exist?(kept)
  end
  assert !File.exist?(kept)
  t = Tempfile.new("fmrb")
  t.unlink
  assert_equal nil, t.path
  t.close
end

test "Time#httpdate and Time.httpdate" do
  t = Time.at(784_111_777)
  assert_equal "Sun, 06 Nov 1994 08:49:37 GMT", t.httpdate
  assert_equal 784_111_777, Time.httpdate("Sun, 06 Nov 1994 08:49:37 GMT").to_i
  assert_equal 784_111_777, Time.httpdate("Sunday, 06-Nov-94 08:49:37 GMT").to_i
  assert_equal 784_111_777, Time.httpdate("Sun Nov  6 08:49:37 1994").to_i
  assert_raise(ArgumentError) { Time.httpdate("yesterday") }
end

test "URI::RFC2396_PARSER and DEFAULT_PARSER escape and unescape" do
  pr = URI::RFC2396_PARSER
  assert_equal "a%20b/c?d=%C3%A9", pr.escape("a b/c?d=é")
  assert_equal "あ b", pr.unescape("%E3%81%82 b")
  assert_equal Encoding::UTF_8, pr.unescape("%E3%81%82").encoding
  assert_equal "%2F", pr.escape("/", /[^a-z]/)
  assert URI::DEFAULT_PARSER.respond_to?(:escape)
  assert URI::Parser.new.respond_to?(:unescape)
  assert_equal 0, /\A#{pr.make_regexp}\z/ =~ "http://example.com/a?b=c"
end

# ---- R2: what WEBrick, Sinatra and un.rb need ----

test "require of the library names WEBrick and Sinatra read" do
  %w[monitor rbconfig openssl socket etc timeout io/nonblock io/wait].each do |f|
    r = require(f)
    assert r == true || r == false, f
  end
end

test "Thread.current and its variables, Thread::Mutex" do
  t = Thread.current
  assert t.equal?(Thread.current)
  t[:fmrb_k] = 1
  assert_equal 1, Thread.current[:fmrb_k]
  assert_equal 1, Thread.current["fmrb_k"]
  assert Thread.current.key?(:fmrb_k)
  t[:fmrb_k] = nil
  t.thread_variable_set(:fmrb_v, 2)
  assert_equal 2, t.thread_variable_get(:fmrb_v)
  assert Thread::Mutex.equal?(Mutex)
end

test "Queue and SizedQueue on one thread" do
  q = Thread::Queue.new
  q << 1
  q.push(2)
  assert_equal 2, q.size
  assert_equal 1, q.pop
  assert_equal 2, q.shift
  assert q.empty?
  assert_raise(ThreadError) { q.pop(true) }
  q.close
  assert q.closed?
  assert_equal nil, q.pop
  assert_raise(ClosedQueueError) { q << 3 }
  s = Thread::SizedQueue.new(1)
  s << :a
  assert_equal 1, s.max
  assert_raise(ThreadError) { s.push(:b, true) }
end

test "Monitor and MonitorMixin" do
  m = Monitor.new
  assert_equal 3, m.synchronize { m.synchronize { 3 } }
  assert !m.mon_locked?
  o = Object.new
  o.extend(MonitorMixin)
  assert_equal :ok, o.mon_synchronize { :ok }
  assert_raise(ThreadError) { Monitor.new.exit }
end

test "Gem::Version compares as rubygems does" do
  assert Gem::Version.new("3.0") <= Gem::Version.new("3.4.1")
  assert Gem::Version.new("1.10") > Gem::Version.new("1.9")
  assert Gem::Version.new("5.0.0.beta.2") < Gem::Version.new("5.0.0")
  assert_equal 0, Gem::Version.new("1.0") <=> Gem::Version.new("1")
  assert Gem::Version.correct?("2.1.0")
  assert !Gem::Version.correct?("x y")
  assert_equal "4.2.2", Gem::Version.new("4.2.2").to_s
end

test "RbConfig names the interpreter" do
  assert_equal "ruby", RbConfig::CONFIG["ruby_install_name"]
  assert RbConfig.ruby.end_with?("ruby")
end

test "OpenSSL::HMAC and Digest give RFC 4231's answers" do
  key = "\x0b".b * 20
  assert_equal "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7",
               OpenSSL::HMAC.hexdigest("SHA256", key, "Hi There")
  assert_equal "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
               OpenSSL::HMAC.hexdigest(OpenSSL::Digest.new("SHA256"), "Jefe", "what do ya want for nothing?")
  assert_equal 32, OpenSSL::HMAC.digest(OpenSSL::Digest::SHA256.new, "k", "d").bytesize
  assert_equal "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", OpenSSL::Digest.hexdigest("SHA256", "abc")
  assert OpenSSL.secure_compare("abc", "abc")
  assert !OpenSSL.secure_compare("abc", "abd")
  assert_raise(OpenSSL::Cipher::CipherError) { OpenSSL::Cipher.new("no-such-cipher") }
end

test "the names of Socket, Etc and Timeout" do
  assert_equal 2, Socket::AF_INET
  assert_equal 0, Socket::AF_UNSPEC
  assert Socket.gethostname.is_a?(String)
  assert Etc.systmpdir.is_a?(String)
  assert_equal 7, Timeout.timeout(1) { 7 }
  assert Timeout::Error.ancestors.include?(RuntimeError)
end

test "String#encode between UTF-8, ASCII-8BIT and US-ASCII" do
  assert_equal "abc", "abc".b.encode("UTF-8")
  assert_equal Encoding::UTF_8, "abc".b.encode("UTF-8").encoding
  assert_raise(Encoding::UndefinedConversionError) { "\xE3\x81\x82".b.encode("UTF-8") }
  assert_equal "\uFFFD\uFFFD\uFFFD", "\xE3\x81\x82".b.encode("UTF-8", invalid: :replace, undef: :replace)
  assert_equal "a?", "aあ".encode("US-ASCII", undef: :replace)
  assert_equal "a\uFFFDb", "a\xFFb".encode("UTF-8", invalid: :replace)
  s = +"x"
  assert s.equal?(s.encode!("UTF-8"))
end

test "at_exit keeps its blocks; File.stat; IO.copy_stream" do
  pr = at_exit { nil }
  assert pr.respond_to?(:call)
  assert_raise(ArgumentError) { at_exit }
  Dir.mktmpdir do |d|
    path = File.join(d, "a.txt")
    File.write(path, "hello")
    st = File.stat(path)
    assert st.file?
    assert !st.directory?
    assert_equal 5, st.size
    assert File.stat(d).directory?
    assert_raise(Errno::ENOENT) { File.stat(File.join(d, "none")) }
    out = StringIO.new
    File.open(path, "rb") { |f| assert_equal 5, IO.copy_stream(f, out) }
    assert_equal "hello", out.string
    File.open(path, "rb") do |f|
      assert_equal "he", f.readpartial(2)
      f.read
      assert_raise(EOFError) { f.readpartial(1) }
    end
  end
end

test "URI's setters, merge, Kernel#URI and the RFC 2396 parser's patterns" do
  u = URI("/a/b?q")
  u.scheme = "http"
  u.host = "example.com"
  u.port = 8000
  assert_equal "http://example.com:8000/a/b?q", u.to_s
  b = URI("http://h:8000/a/b/c?q")
  assert_equal "http://h:8000/a/d", b.merge("../d").to_s
  assert_equal "http://h:8000/x", b.merge("/x").to_s
  assert_equal "http://h:8000/a/b/c?z", b.merge("?z").to_s
  assert_equal "http://o/p", b.merge("http://o/p").to_s
  host = /\A#{URI::RFC2396_Parser.new.pattern.fetch(:HOST)}\z/
  assert host.match?("example.com")
  assert host.match?("127.0.0.1")
  assert !host.match?("a b")
  assert URI::RFC2396_PARSER.regexp[:UNSAFE].match?(" ")
  assert URI::InvalidURIError.ancestors.include?(URI::Error)
end

test "Signal.trap takes TERM" do
  old = Signal.trap("TERM") { nil }
  Signal.trap("TERM", old || "DEFAULT")
  assert Signal.list.key?("TERM")
end
