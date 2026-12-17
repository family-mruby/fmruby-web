# The Prism tree on CRuby (the prism gem) and on the host mruby
# (picoruby-prism-ast) for the same sources, compared per source with
# prism_tree.rb's dump (rake test:gems).
#
#   ruby test/gems/prism_compare.rb MRUBY_BIN
#
# The sources: the RPG editor's checkout (EDITOR_DIR, its tracked .rb files),
# this repository's, and the mrblib and tests of the PicoRuby tree. A source
# CRuby's prism does not read without errors (syntax newer than the gem) is
# counted apart and not compared.
require "fileutils"
require "rbconfig"

root = File.expand_path("../..", __dir__)
mruby = ARGV[0] or abort "usage: prism_compare.rb MRUBY_BIN"
work = File.join(root, "tmp", "prism_compare")
FileUtils.mkdir_p(work)

tracked = ->(dir) { IO.popen(["git", "-C", dir, "ls-files", "-z", "*.rb"], err: File::NULL, &:read).split("\0").map { |f| File.join(dir, f) } }
editor = File.expand_path(ENV["EDITOR_DIR"] || File.join(root, "..", "family-mruby-apps"))
pico = File.join(root, "picoruby/mrbgems")
mruby_dir = File.join(pico, "picoruby-mruby/lib/mruby")
sources = []
sources.concat(tracked.(editor)) if File.directory?(editor)
sources.concat(tracked.(root))
sources.concat(Dir[File.join(pico, "*/mrblib/*.rb")].sort)
sources.concat(Dir[File.join(mruby_dir, "{mrblib,test/t,mrbgems/*/mrblib,mrbgems/*/test}/*.rb")].sort)
sources = sources.select { |f| File.file?(f) }.uniq
list = File.join(work, "sources.txt")
File.write(list, sources.join("\n") + "\n")

dumper = File.join(__dir__, "prism_tree.rb")
t = Time.now
system(RbConfig.ruby, dumper, list, File.join(work, "cruby.txt")) or abort "prism: the CRuby dump failed"
t_cr = Time.now - t
t = Time.now
system(mruby, dumper, list, File.join(work, "mruby.txt")) or abort "prism: the mruby dump failed"
t_mr = Time.now - t

split = ->(f) { File.read(f).split(/^(?=== )/) }
cr = split.(File.join(work, "cruby.txt"))
mr = split.(File.join(work, "mruby.txt"))
abort "prism: #{cr.size} sources on CRuby, #{mr.size} on mruby" unless cr.size == mr.size && cr.size == sources.size
same = 0
skipped = 0
bad = []
cr.zip(mr).each do |a, b|
  if a.lines.first.end_with?(" errors\n")
    skipped += 1
  elsif a == b
    same += 1
  else
    l1, l2 = a.lines.zip(b.lines).find { |x, y| x != y }
    bad << [a.lines.first.split[1], l1, l2]
  end
end
bad.first(5).each { |path, l1, l2| puts "prism: differs in #{path}\n  CRuby #{l1.to_s.chomp[0, 200]}\n  mruby #{l2.to_s.chomp[0, 200]}" }
puts "prism: the tree is the same on CRuby and mruby for #{same} of #{sources.size - skipped} sources " \
     "(#{skipped} not read by CRuby's prism #{`#{RbConfig.ruby} -rprism -e 'print Prism::VERSION'`} without errors; " \
     "dump #{t_cr.round(1)}s CRuby, #{t_mr.round(1)}s mruby)"
abort "prism: #{bad.size} source(s) differ" unless bad.empty?
