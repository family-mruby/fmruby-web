# Open3 in the browser: there are no processes. A Ruby program
# (`ruby FILE ARGS..`, `ruby -e CODE`) is run in this VM instead: loaded
# with ARGV, $PROGRAM_NAME, $stdout and $stderr set for it (and STDIN when
# stdin_data: is given), chdir: honoured, exit and abort ending only the
# program (FmrbWeb::Exit). Its classes and top-level methods stay in the VM,
# as a second load of the same file redefines them.
#
# Any other command (git, docker, ..) answers with exit status 127 and says
# it is not available here; popen2/popen3 (a program running beside the
# caller) raise NotImplementedError.
module Open3
  NOT_HERE = "a separate process is not available in the browser version"

  # A Process::Status's few methods.
  class Status
    attr_reader :exitstatus

    def initialize(code) = @exitstatus = code
    def success? = @exitstatus.zero?
    def to_i = @exitstatus
    def exited? = true
  end

  # $stdout and $stderr while a program runs.
  class Capture
    def initialize = @s = +""
    def string = @s

    def write(*a)
      a.each { |x| @s << x.to_s }
      a.sum { |x| x.to_s.bytesize }
    end

    def <<(x)
      @s << x.to_s
      self
    end

    def puts(*a)
      if a.empty?
        @s << "\n"
        return nil
      end
      a.flatten.each do |x|
        x = x.to_s
        @s << x
        @s << "\n" unless x.end_with?("\n")
      end
      nil
    end

    def print(*a)
      a.each { |x| @s << x.to_s }
      nil
    end

    def printf(f, *a)
      @s << format(f, *a)
      nil
    end

    def flush = self
    def sync = true
    def sync=(_v); end
    def fileno = 1
    def tty? = false
    def isatty = false
  end

  module_function

  # [stdout, stderr, Status]
  def run(cmd, stdin_data: nil, chdir: nil, **)
    cmd = cmd.flatten.map(&:to_s)
    cmd.shift if cmd[0].is_a?(Hash) # an env hash: not used here
    unless cmd[0] == "ruby" || cmd[0] == RbConfig.ruby
      return ["", "#{cmd[0]}: #{NOT_HERE}\n", Status.new(127)]
    end

    args = cmd[1..]
    if args[0] == "-e"
      code = args[1]
      argv = args[2..] || []
      name = "-e"
    else
      name = File.expand_path(args[0].to_s)
      argv = args[1..] || []
    end
    out = Capture.new
    err = Capture.new
    saved = [$stdout, $stderr, ARGV.dup, $PROGRAM_NAME, Dir.pwd]
    saved_stdin = Object.const_get(:STDIN) if Object.const_defined?(:STDIN)
    if stdin_data
      Object.send(:remove_const, :STDIN) if Object.const_defined?(:STDIN)
      Object.const_set(:STDIN, StringIO.new(stdin_data.to_s))
      $stdin = STDIN
    end
    st = 0
    begin
      Dir.chdir(chdir) if chdir
      $stdout = out
      $stderr = err
      ARGV.replace(argv)
      $PROGRAM_NAME = name
      if name == "-e"
        TOPLEVEL_EVAL.call(code)
      else
        load(name)
      end
    rescue FmrbWeb::Exit => e
      st = e.status
    rescue Exception => e # rubocop:disable Lint/RescueException -- a process ends on any error
      err.puts "#{e.class}: #{e.message}"
      (e.backtrace || [])[0, 5].each { |l| err.puts "  #{l}" }
      st = 1
    ensure
      $stdout, $stderr = saved[0], saved[1]
      ARGV.replace(saved[2])
      $PROGRAM_NAME = saved[3]
      Dir.chdir(saved[4])
      if stdin_data
        Object.send(:remove_const, :STDIN)
        Object.const_set(:STDIN, saved_stdin) if saved_stdin
        $stdin = saved_stdin
      end
    end
    [out.string, err.string, Status.new(st)]
  end

  def capture3(*cmd, **kw) = run(cmd, **kw)

  def capture2(*cmd, **kw)
    o, _e, s = run(cmd, **kw)
    [o, s]
  end

  def capture2e(*cmd, **kw)
    o, e, s = run(cmd, **kw)
    [o + e, s]
  end

  def popen2(*) = raise(NotImplementedError, NOT_HERE)
  def popen3(*) = raise(NotImplementedError, NOT_HERE)
  def popen2e(*) = raise(NotImplementedError, NOT_HERE)
end

# `ruby -e` code runs at the top level, not inside Open3
Open3::TOPLEVEL_EVAL = ->(c) { eval(c) } unless Open3.const_defined?(:TOPLEVEL_EVAL)
