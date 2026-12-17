# The test harness's stand-ins on mruby (not the environment's: those are
# lib/gems). Separate ruby processes run in this VM, and the test's HTTP
# calls go straight to the server's handler.
# --- the separate ruby processes, run in this VM instead (what the plan asks of the browser) ---
class HXExit < Exception
  attr_accessor :status
end
module Kernel
  def exit(c = 0)
    e = HXExit.new("exit #{c.inspect}")
    e.status = c == true ? 0 : (c == false ? 1 : c.to_i)
    raise e
  end
  def abort(m = nil)
    $stderr.puts(m) if m
    e = HXExit.new("abort #{m}")
    e.status = 1
    raise e
  end
  # the test's own git calls (test harness only): a real process
  def `(cmd)
    IO.popen(cmd, "r") { |io| io.read }
  end
end
module RbConfig
  def self.ruby = "ruby"
end
class HXStatus
  attr_reader :exitstatus
  def initialize(c) = @exitstatus = c
  def success? = @exitstatus == 0
  def to_i = @exitstatus
end
class HXCap
  def initialize = @s = +""
  def write(*a)
    a.each { |x| @s << x.to_s }
    a.sum { |x| x.to_s.bytesize }
  end
  def <<(x) = (@s << x.to_s; self)
  def puts(*a)
    return (@s << "\n"; nil) if a.empty?
    a.flatten.each { |x| x = x.to_s; @s << x; @s << "\n" unless x.end_with?("\n") }
    nil
  end
  def print(*a) = (a.each { |x| @s << x.to_s }; nil)
  def printf(f, *a) = (@s << format(f, *a); nil)
  def flush = self
  def sync = true
  def sync=(v); end
  def fileno = 1
  def tty? = false
  def isatty = false
  def string = @s
end
module Open3
  $hx_inproc = []
  $hx_inproc_err = []
  module_function
  def hx_run(cmd, stdin_data: nil, **)
    cmd = cmd.flatten
    if cmd[0] == "ruby" || cmd[0] == RbConfig.ruby
      args = cmd[1..]
      if args[0] == "-e"
        code = args[1]
        argv = args[2..]
        name = "-e"
      else
        name = File.expand_path(args[0])
        code = File.read(name)
        argv = args[1..]
      end
      $hx_inproc << File.basename(name)
      out = HXCap.new
      err = HXCap.new
      o_out, o_err, o_argv, o_prog = $stdout, $stderr, ARGV.dup, $PROGRAM_NAME
      o_stdin = STDIN
      if stdin_data
        Object.send(:remove_const, :STDIN)
        Object.const_set(:STDIN, StringIO.new(stdin_data))
        $stdin = STDIN
      end
      $stdout = out
      $stderr = err
      ARGV.replace(argv)
      $PROGRAM_NAME = name
      st = 0
      begin
        if name == "-e"
          $hx_top_eval.call(code)
        else
          load(name)
        end
      rescue HXExit => e
        st = e.status
      rescue Exception => e
        err.puts "#{e.class}: #{e.message}"
        st = 1
      ensure
        $stdout = o_out
        $stderr = o_err
        ARGV.replace(o_argv)
        $PROGRAM_NAME = o_prog
        if stdin_data
          Object.send(:remove_const, :STDIN)
          Object.const_set(:STDIN, o_stdin)
          $stdin = o_stdin
        end
        $hx_inproc_err << [File.basename(name), st, err.string[0, 400], out.string[0, 200]] if st != 0
      end
      [out.string, err.string, HXStatus.new(st)]
    else
      o = IO.popen(cmd.map { |a| "'" + a.to_s.gsub("'", "'\\''") + "'" }.join(" ") + " 2>/dev/null", "r") { |io| io.read }
      [o, "", HXStatus.new(0)]
    end
  end
  def capture2e(*cmd, **kw) = (o, e, s = hx_run(cmd, **kw); [o + e, s])
  def capture2(*cmd, **kw) = (o, _e, s = hx_run(cmd, **kw); [o, s])
  def capture3(*cmd, **kw) = hx_run(cmd, **kw)
end
$hx_top_eval = ->(c) { eval(c) }
# --- HTTP without sockets: the test's Net::HTTP calls go straight to the
# server's handler (the api() boundary as a call, as in a Worker) ---
class Thread
  def initialize(*a, &b)
    @v = nil
    @v = b.call(*a) if b
  end
  def self.start(*a, &b) = new(*a, &b)
  def join(*) = self
  def value = @v
  def kill = self
  def alive? = false
  def [](k) = nil
end unless Object.const_defined?(:Thread)
class TCPServer
  @@n = 40000
  def initialize(*) = (@@n += 1; @p = @@n)
  def addr = ["AF_INET", @p, "127.0.0.1", "127.0.0.1"]
  def accept = raise(IOError, "closed")
  def close; end
end
class Thread
  def join(*) = self unless method_defined?(:join)
  def value = nil unless method_defined?(:value)
  def kill = self unless method_defined?(:kill)
end
module Net
  class HTTPGenericRequest
    attr_accessor :body
    attr_reader :path, :headers
    def initialize(path, headers = {})
      @path = path
      @headers = {}
      headers.each { |k, v| @headers[k.to_s.downcase] = v.to_s }
      @body = nil
    end
    def []=(k, v)
      @headers[k.to_s.downcase] = v.to_s
    end
    def [](k) = @headers[k.to_s.downcase]
  end
  class HTTPResponse
    attr_reader :code, :body
    def initialize(code, headers, body) = (@code = code.to_s; @headers = headers; @body = body)
    def [](k) = @headers.find { |hk, _| hk.downcase == k.downcase }&.last
  end
  class HTTP
    class Get < HTTPGenericRequest; METHOD = "GET"; end
    class Post < HTTPGenericRequest; METHOD = "POST"; end
    class Put < HTTPGenericRequest; METHOD = "PUT"; end
    class Delete < HTTPGenericRequest; METHOD = "DELETE"; end
    attr_accessor :read_timeout, :open_timeout
    def initialize(host, port) = (@host = host; @port = port)
    def start = block_given? ? yield(self) : self
    def finish; end
    def request(r)
      path, qs = r.path.split("?", 2)
      query = qs ? URI.decode_www_form(qs).to_h : {}
      r.headers["host"] ||= "#{@host}:#{@port}"
      req = RpgEditor::Http::Request.new(method: r.class::METHOD, path: URI.decode_www_form_component(path), query: query,
                                         headers: r.headers, body: (r.body || +"").dup.force_encoding("UTF-8"))
      status, headers, body = begin
        h = nil
        ObjectSpace.each_object(RpgEditor::Http) { |x| h = x if x.port == @port }
        raise "no server on " unless h
        h.instance_variable_get(:@handler).call(req)
      rescue StandardError => e
        [500, { "Content-Type" => "text/plain; charset=utf-8" }, "#{e.class}: #{e.message}"]
      end
      HTTPResponse.new(status, headers, body.to_s)
    end
  end
end
# --- a timed wait on one thread ---
# Nobody can signal a ConditionVariable on a VM with one thread, so a wait
# with a timeout only lets the time pass. The VM's own wait returns at once
# and a caller looping until its deadline spins in real time (web_try: 270 s
# of the run); here the wait moves the clock on by the timeout instead.
$hx_clock_skew = 0.0
class << Time
  alias_method :hx_orig_now, :now
  def now = hx_orig_now + $hx_clock_skew
end
class ConditionVariable
  def wait(_mutex = nil, timeout = nil)
    $hx_clock_skew += timeout.to_f if timeout
    self
  end
end
