# The RPG editor's checks (tools/rpg_editor/test/run.rb) on the host mruby.
#
#   ruby test/editor/run.rb          (rake test:editor)
#
# EDITOR_DIR names the checkout of family-mruby-apps to read (default
# family-mruby-apps beside this checkout); its HEAD is cloned into
# tmp/editor/apps, so the checkout itself is never written. Then:
# 1. CRuby runs the checks (each statement wrapped so one failure does not
#    stop the rest), for the number of checks to compare with. The result is
#    kept in tmp/editor_cruby/ by the editor's HEAD and this harness, and the
#    run is skipped while they stay the same (EDITOR_CRUBY=1 runs it anyway).
# 2. mruby runs the same checks with prelude_mruby.rb and harness_mruby.rb
#    (separate processes in the VM, HTTP as calls), on the VM's own Prism
#    (lib/gems/picoruby-prism-ast).
# 3. The checks that fail on mruby are compared with known_failures.txt: a
#    new failure fails the run, one that passes now is reported.
require "fileutils"
require "json"
require "rbconfig"
require "digest"

ROOT = File.expand_path("../..", __dir__)
HERE = __dir__
EDITOR = File.expand_path(ENV["EDITOR_DIR"] || File.join(ROOT, "..", "family-mruby-apps"))
WORK = File.join(ROOT, "tmp", "editor")
APPS = File.join(WORK, "apps")
PICORUBY = File.join(ROOT, "build", "host", "bin", "picoruby")
MRBC = Dir[File.join(ROOT, "build", "mrbc", "*", "bin", "mrbc")].first
TEST = "tools/rpg_editor/test"

abort "editor: #{PICORUBY} is not built (rake build:host)" unless File.executable?(PICORUBY)
abort "editor: no mrbc under build/mrbc (rake build)" unless MRBC

def run!(*cmd, **opt)
  system(*cmd, **opt) or abort "editor: failed: #{cmd.join(' ')}"
end

def reset_apps
  run!("git", "-C", APPS, "checkout", "-q", "--", ".")
  run!("git", "-C", APPS, "clean", "-fdq")
end

FileUtils.rm_rf(WORK)
FileUtils.mkdir_p(WORK)
sha = IO.popen(["git", "-C", EDITOR, "rev-parse", "HEAD"], &:read).strip
run!("git", "clone", "-q", "--no-checkout", EDITOR, APPS)
run!("git", "-C", APPS, "checkout", "-q", sha)
puts "editor: #{EDITOR} at #{sha[0, 12]}"

def count(log)
  lines = File.exist?(log) ? File.readlines(log) : []
  [lines.count { |l| l.start_with?("ok") }, lines.select { |l| l.start_with?("FAIL") }.map { |l| l.chomp[5..] }]
end

# 1. CRuby, or its result kept for this HEAD and this harness
harness = %w[run.rb wrap.rb prelude_cruby.rb].map { |f| File.read(File.join(HERE, f)) }.join
kept = File.join(ROOT, "tmp", "editor_cruby", "#{sha}-#{Digest::SHA256.hexdigest(harness)[0, 12]}.log")
if File.exist?(kept) && !ENV["EDITOR_CRUBY"]
  FileUtils.cp(kept, File.join(WORK, "cr.log"))
  cr_ok, cr_fail = count(File.join(WORK, "cr.log"))
  puts "editor: CRuby ok=#{cr_ok} FAIL=#{cr_fail.size} (kept in tmp/editor_cruby/)"
else
  run!(RbConfig.ruby, File.join(HERE, "wrap.rb"), File.join(APPS, TEST, "run.rb"), File.join(APPS, TEST, "run_c.rb"),
       File.join(HERE, "prelude_cruby.rb"))
  t = Time.now
  system(RbConfig.ruby, "#{TEST}/run_c.rb", chdir: APPS, out: File.join(WORK, "cr.log"), err: [:child, :out])
  cr_ok, cr_fail = count(File.join(WORK, "cr.log"))
  puts "editor: CRuby ok=#{cr_ok} FAIL=#{cr_fail.size} (#{(Time.now - t).round}s)"
  reset_apps
  FileUtils.mkdir_p(File.dirname(kept))
  FileUtils.cp(File.join(WORK, "cr.log"), kept)
end
cr_fail.each { |f| puts "  CRuby FAIL #{f[0, 160]}" }

# 2. mruby
chunky = IO.popen([RbConfig.ruby, "-e", "print Gem::Specification.find_by_name('chunky_png').gem_dir"], &:read)
pre_all = File.join(WORK, "pre_all.rb")
File.write(pre_all, [File.read(File.join(HERE, "prelude_mruby.rb")), File.read(File.join(HERE, "harness_mruby.rb")),
                     "$LOAD_PATH << #{File.join(chunky, 'lib').inspect}\n"].join("\n"))
pre_req = File.join(WORK, "pre_req.rb")
File.write(pre_req, "require #{pre_all.inspect}\n")
run_m = File.join(APPS, TEST, "run_m.rb")
run!(RbConfig.ruby, File.join(HERE, "fitwrap.rb"), File.join(APPS, TEST, "run.rb"), run_m, pre_req, MRBC, out: File::NULL)
File.write(run_m, File.read(File.join(HERE, "epilogue_mruby.rb")), mode: "a")
t = Time.now
mr_json = File.join(WORK, "mr_fails.json")
system({ "HX_OUT" => mr_json }, PICORUBY, "#{TEST}/run_m.rb", chdir: APPS,
       out: File.join(WORK, "mr.log"), err: [:child, :out])
mr_ok, mr_fail = count(File.join(WORK, "mr.log"))
puts "editor: mruby ok=#{mr_ok} FAIL=#{mr_fail.size} (#{(Time.now - t).round}s)"
reset_apps

# 3. against the known failures
known = File.readlines(File.join(HERE, "known_failures.txt")).map(&:chomp).reject { |l| l.empty? || l.start_with?("#") }
prefix = ->(f) { f[0, 60] }
known_p = known.map { |k| k.split(" | ", 2)[1] }.compact.map(&prefix)
new_fail = mr_fail.reject { |f| known_p.include?(prefix.(f)) }
fixed = known_p.reject { |k| mr_fail.any? { |f| prefix.(f) == k } }
mr_fail.each { |f| puts "  mruby FAIL #{f[0, 160]}#{new_fail.include?(f) ? '   <- new' : ''}" }
fixed.each { |k| puts "  passes now (known_failures.txt): #{k}" }
if File.exist?(mr_json)
  puts "editor: statements that raised on mruby, outside the checks (tmp/editor/mr_fails.json):"
  system(RbConfig.ruby, File.join(HERE, "summ.rb"), mr_json)
else
  puts "editor: the mruby run did not finish (no #{mr_json}); see tmp/editor/mr.log"
end
abort "editor: #{new_fail.size} check(s) fail on mruby that are not in known_failures.txt" unless new_fail.empty?
puts "editor: ok (mruby #{mr_ok} of #{cr_ok + cr_fail.size} checks)"
