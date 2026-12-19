# A Ruby program run as `ruby ARGS` would run it, its server answering the
# page: `ruby -run -e httpd -- --port=8000 public`, `ruby app.rb` (a
# Sinatra app in the classic form), `ruby server.rb` (WEBrick).
#
#   require "fmrb_web/program"
#   FmrbWeb.app = FmrbWeb::Program.serve(%w[app.rb], chdir: "/rack", mount: "/app")
#
# What the command line says: -rLIB / -r LIB (so -run is -r un), -e CODE,
# -I DIR, -C DIR, then the program file (unless -e) and its ARGV; -- ends
# the options. $0 is the file (or "-e"), ARGV its arguments. The program
# runs to its end, then the blocks given to at_exit (last first), as CRuby
# runs them when a program ends; exit and abort end the program, not the VM.
#
# WEBrick is read and adjusted before the program (fmrb_web/webrick.rb): a
# server's start returns at once, so the program ends, and the last server
# started answers the requests (FmrbWeb::WEBrickApp). A Sinatra app in the
# classic form starts WEBrick itself at its at_exit (Sinatra's run!, through
# rackup's handler), as `ruby app.rb` does on CRuby.
module FmrbWeb
  module Program
    class Error < StandardError; end

    # [requires, codes, file, argv, dirs, chdir] of a ruby command line
    def self.parse(args)
      args = args.dup
      requires = []
      codes = []
      dirs = []
      chdir = nil
      while (a = args.first) && a.start_with?("-") && a != "-"
        args.shift
        case a
        when "--" then break
        when "-e" then codes << (args.shift or raise Error, "no code after -e")
        when /\A-e(.+)\z/ then codes << ::Regexp.last_match(1)
        when "-r" then requires << (args.shift or raise Error, "no library after -r")
        when /\A-r(.+)\z/ then requires << ::Regexp.last_match(1)
        when "-I" then dirs << (args.shift or raise Error, "no directory after -I")
        when /\A-I(.+)\z/ then dirs << ::Regexp.last_match(1)
        when "-C" then chdir = (args.shift or raise Error, "no directory after -C")
        when /\A-C(.+)\z/ then chdir = ::Regexp.last_match(1)
        else raise Error, "ruby option #{a} is not taken here (-r, -e, -I, -C)"
        end
      end
      file = nil
      if codes.empty?
        file = args.shift or raise Error, "no program file (nor -e)"
      end
      [requires, codes, file, args, dirs, chdir]
    end

    # Runs the program of args (a ruby command line, without "ruby") from
    # the directory chdir; its exit status (0 when it ran to its end)
    def self.run(args, chdir: nil)
      requires, codes, file, argv, dirs, cd = parse(args)
      Dir.chdir(chdir) if chdir
      Dir.chdir(cd) if cd
      dirs.reverse_each { |d| $LOAD_PATH.unshift(File.expand_path(d)) }
      $0 = file || "-e"
      $PROGRAM_NAME = $0
      ARGV.replace(argv)
      status = 0
      begin
        requires.each { |r| require r }
        if file
          load File.expand_path(file)
        else
          # -e: the code as a file of its own, read as a program is
          path = File.join(Dir.respond_to?(:tmpdir) ? Dir.tmpdir : "/tmp", "fmrb-web-e-#{codes.object_id}.rb")
          File.open(path, "w") { |f| f.write(codes.join("\n")) }
          begin
            load path
          ensure
            File.delete(path) if File.exist?(path)
          end
        end
      rescue FmrbWeb::Exit => e
        status = e.status
      ensure
        begin
          CRubyCompat.run_at_exit
        rescue FmrbWeb::Exit => e
          status = e.status
        end
      end
      status
    end

    # The program run (WEBrick read and adjusted first), and what answers
    # the page: the last WEBrick server it started, mounted at mount
    def self.serve(args, chdir: nil, mount: "/app")
      require "fmrb_web/webrick"
      status = run(args, chdir: chdir)
      server = FmrbWeb::WEBrickApp.servers.last
      raise Error, "the program started no server (it ended with #{status})" unless server

      FmrbWeb::WEBrickApp.new(server, mount: mount)
    end
  end
end
