# The licences of what picoruby.wasm and picoruby.js are made of, gathered
# into one directory (rake build:wasm; web/site.rb copies them into a site).
#
#   ruby web/licenses.rb OUT_DIR
#
# What is counted: every source the wasm build compiled, read from the
# dependency files (*.d) of the gems the build has active
# (build/wasm/mrbgems/active_gems.txt) and of the VM itself. For each source
# the nearest directory above it with a licence file (LICENSE*, COPYING*,
# COPYRIGHT*) is the one that covers it; up to this checkout, whose own
# LICENSE covers lib/gems; picoruby-cruby-compat and picoruby-fmrb-thread-io
# (its dependency), which the build takes from fmruby-core (FMRB_CORE_DIR=, by
# default beside this checkout), carry their own. Then what the compiler
# adds that no source names: Emscripten's runtime (picoruby.js) and its libc
# and compiler-rt, zlib from Emscripten's ports (-sUSE_ZLIB=1), and SQLite's
# blessing (the amalgamation carries no licence file; it is in the public
# domain). Sources the build
# generates under build/ are left out (they are made from those counted).
# mruby's own LEGAL
# (the gems and their licences, made by the build) is copied too.
#
# OUT_DIR gets one file per licence (named after the project) and
# README.txt, which says which file covers what.
require "fileutils"

module FmrbLicenses
  ROOT = File.expand_path("..", __dir__)
  BUILD = File.join(ROOT, "build", "wasm")
  NAMES = /\A(LICEN[CS]E|COPYING|COPYRIGHT)(\.(md|txt|TXT))?\z/
  # The gems compiled from outside this checkout, each with its licence file
  CORE = File.expand_path(ENV["FMRB_CORE_DIR"] || File.join(ROOT, "..", "fmruby-core"))
  OUTSIDE = %w[picoruby-cruby-compat picoruby-fmrb-thread-io].map { |g| File.join(CORE, "lib", "gems", g) }.freeze

  module_function

  # The directory Emscripten lives in (emcc on PATH, or $EMSDK), or nil.
  def emscripten
    if (emcc = ENV["PATH"].to_s.split(File::PATH_SEPARATOR).map { |d| File.join(d, "emcc") }.find { |f| File.executable?(f) })
      return File.dirname(File.realpath(emcc))
    end
    e = ENV["EMSDK"] && File.join(ENV["EMSDK"], "upstream", "emscripten")
    e && File.directory?(e) ? e : nil
  end

  def sources
    active = File.read(File.join(BUILD, "mrbgems", "active_gems.txt")).split
    deps = Dir[File.join(BUILD, "{src,mrblib,lib}", "**", "*.d")]
    active.each { |g| deps.concat(Dir[File.join(BUILD, "mrbgems", g, "**", "*.d")]) }
    abort "licenses: no dependency files in #{BUILD} (rake build:wasm)" if deps.empty?
    deps.flat_map do |d|
      File.read(d).gsub("\\\n", " ").split.reject { |w| w.end_with?(":") }
          .map { |w| File.expand_path(w, File.join(ROOT, "build")) }
    end.uniq
  end

  def licence_in(dir)
    Dir.children(dir).sort.select { |n| n.match?(NAMES) && File.file?(File.join(dir, n)) }
  rescue SystemCallError
    []
  end

  # {licence file => [the directories of sources it covers]}
  def covering(srcs)
    found = Hash.new { |h, k| h[k] = [] }
    srcs.each do |src|
      # the build's own output (gem_init.c, generated tables) is made from
      # the sources counted here
      top = OUTSIDE.find { |o| src.start_with?("#{o}/") }
      top ||= ROOT if src.start_with?("#{ROOT}/") && !src.start_with?("#{ROOT}/build/")
      next unless top

      dir = File.dirname(src)
      loop do
        files = licence_in(dir)
        unless files.empty?
          files.each { |f| found[File.join(dir, f)] << File.dirname(src) }
          break
        end
        break if dir == top

        dir = File.dirname(dir)
      end
    end
    found
  end

  def project(path)
    dir = File.dirname(path)
    dir == ROOT ? "fmruby-web" : File.basename(dir)
  end

  def rel(path)
    return "fmruby-web" if path == ROOT

    return path.delete_prefix("#{ROOT}/") if path.start_with?("#{ROOT}/")
    # not the PC's own path: fmruby-core's, from its top
    path.start_with?("#{CORE}/") ? "fmruby-core/#{path.delete_prefix("#{CORE}/")}" : path
  end

  def gather(out)
    FileUtils.rm_rf(out)
    FileUtils.mkdir_p(out)
    index = []
    put = lambda do |name, what, from: nil, text: nil|
      name = name.sub(/\.(txt|TXT)\z/, "") + ".txt" unless name.end_with?(".md")
      text ? File.write(File.join(out, name), text) : FileUtils.cp(from, File.join(out, name))
      index << "#{name}\n    #{what}\n"
    end
    srcs = sources
    covering(srcs).sort_by { |f, _| rel(f) }.each do |file, dirs|
      tops = dirs.map { |d| rel(d) }.uniq.sort
      put.call("#{project(file)}-#{File.basename(file)}",
               "#{rel(File.dirname(file))}/ (#{tops.size} source #{tops.size == 1 ? 'directory' : 'directories'} compiled, e.g. #{tops.first})",
               from: file)
    end
    legal = File.join(BUILD, "LEGAL")
    put.call("mruby-LEGAL", "mruby's own list of the gems in this build and their licences", from: legal) if File.file?(legal)
    if (sq = srcs.find { |s| s.match?(%r{/sqlite-amalgamation-[^/]+/sqlite3\.c\z}) })
      head = File.foreach(sq).first(60).join
      bless = head[/\*\* The author disclaims copyright.*?\*\*\n(?=\*{5,}|\*\*\*\*\*)/m] || head[/\*\* The author disclaims copyright.*?May you share freely[^\n]*\n/m]
      put.call("SQLite", "SQLite (#{rel(File.dirname(sq))}): public domain",
               text: "SQLite is in the public domain (https://sqlite.org/copyright.html). From #{File.basename(sq)}:\n\n#{bless}")
    end
    em = emscripten or abort "licenses: Emscripten not found (source emsdk_env.sh, or set EMSDK)"
    put.call("emscripten-LICENSE", "Emscripten: the runtime in picoruby.js and the glue of picoruby.wasm", from: File.join(em, "LICENSE"))
    { "musl-COPYRIGHT" => "system/lib/libc/musl/COPYRIGHT", "compiler-rt-LICENSE" => "system/lib/compiler-rt/LICENSE.TXT" }.each do |n, r|
      f = File.join(em, r)
      put.call(n, "Emscripten's #{r.split('/')[2]} (linked into picoruby.wasm)", from: f) if File.file?(f)
    end
    if File.read(File.join(ROOT, "build_config", "wasm.rb")).include?("USE_ZLIB=1")
      z = Dir[File.join(em, "cache", "ports", "zlib", "*", "LICENSE")].first or abort "licenses: Emscripten's zlib port is not in its cache"
      put.call("zlib-LICENSE", "zlib (#{File.basename(File.dirname(z))}, Emscripten's port; picoruby-zlib)", from: z)
    end
    File.write(File.join(out, "README.txt"),
               "The licences of the software in picoruby.wasm and picoruby.js, gathered when they were built.\n" \
               "Each file below is followed by what it covers.\n\n#{index.join}")
    index.size
  end
end

if $PROGRAM_NAME == __FILE__
  out = ARGV[0] or abort "usage: licenses.rb OUT_DIR"
  n = FmrbLicenses.gather(File.expand_path(out))
  puts "licenses: #{out} (#{n} files)"
end
