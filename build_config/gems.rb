# The gems the host and the wasm builds share beyond PicoRuby's own sets: the
# ones that bring the mruby VM closer to CRuby (doc/plan.md), and ours from
# lib/gems. Both build configs call fmruby_web_gems(conf).
FMRUBY_WEB_ROOT = File.expand_path("..", __dir__)
# picoruby-cruby-compat lives in fmruby-core's lib/gems (the boards' VM has it
# too), and brings picoruby-fmrb-thread-io from beside it there:
# FMRB_CORE_DIR= the fmruby-core checkout, by default the one beside this one.
FMRB_CORE_DIR = File.expand_path(ENV["FMRB_CORE_DIR"] || File.join(FMRUBY_WEB_ROOT, "..", "fmruby-core"))
CRUBY_COMPAT_DIR = File.join(FMRB_CORE_DIR, "lib", "gems", "picoruby-cruby-compat")

def fmruby_web_gems(conf)
  m = "#{MRUBY_ROOT}/mrbgems/picoruby-mruby/lib/mruby/mrbgems"
  %w[mruby-struct mruby-regexp mruby-symbol-ext mruby-class-ext
     mruby-compar-ext mruby-range-ext mruby-catch].each { |g| conf.gem gemdir: "#{m}/#{g}" }
  # Set is picoruby-cruby-compat's (kept in the order added), not mruby-set
  # Time: picoruby-time (CRuby's strftime with %L and %N, Time.new with a
  # string), which picoruby-wasm depends on, in both builds
  conf.gem core: "picoruby-time"
  conf.gem core: "picoruby-digest"
  conf.gem core: "picoruby-uri"
  conf.gem gemdir: "#{FMRUBY_WEB_ROOT}/lib/gems/picoruby-zlib"
  unless File.file?(File.join(CRUBY_COMPAT_DIR, "mrbgem.rake"))
    raise "picoruby-cruby-compat is not in #{CRUBY_COMPAT_DIR}: check out fmruby-core beside this checkout, " \
          "or name it with FMRB_CORE_DIR="
  end
  conf.gem gemdir: CRUBY_COMPAT_DIR
  # Prism.parse with the syntax tree, on mruby-compiler's libprism
  conf.gem gemdir: "#{FMRUBY_WEB_ROOT}/lib/gems/picoruby-prism-ast"
  # a PNG scanline's filter undone in C (chunky_png's decoding, W6)
  conf.gem gemdir: "#{FMRUBY_WEB_ROOT}/lib/gems/picoruby-png-filter"
end
