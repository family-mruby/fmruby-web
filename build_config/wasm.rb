# picoruby.wasm: upstream's build_config/picoruby-wasm.rb (the same defines,
# boxing and gems, conf.aot included, Funicular left out) with the gems of gems.rb. The npm
# package.json generation is left out (nothing here publishes to npm).
require_relative "gems"

MRuby::CrossBuild.new("wasm") do |conf|
  conf.toolchain :clang
  # A CrossBuild selects no gem port by itself; Emscripten's libc is POSIX
  conf.ports :posix

  conf.cc.defines << "PICORB_PLATFORM_POSIX"
  conf.cc.defines << "PICORB_PLATFORM_WASM"
  conf.cc.defines << "MRB_TICK_UNIT=4"
  conf.cc.defines << "MRB_TIMESLICE_TICK_COUNT=1"
  conf.cc.defines << "MRB_32BIT"
  conf.cc.defines << "MRB_INT32"
  conf.cc.defines << "MRB_WORD_BOXING"
  conf.cc.defines << "MRB_UTF8_STRING"
  conf.cc.defines << "MRB_METHOD_CACHE_SIZE=1024"
  # No cap on a String or an Array (a PNG inflated whole, a baked sheet), as
  # on the host: mruby caps them at 1 MiB and 131072 off Linux
  conf.cc.defines << "MRB_STR_LENGTH_MAX=0"
  conf.cc.defines << "MRB_ARY_LENGTH_MAX=0"

  conf.cc.command = "emcc"
  conf.linker.command = "emcc"
  conf.archiver.command = "emar"
  conf.cc.flags << "-fwasm-exceptions"
  # zlib from Emscripten's port (picoruby-zlib); the link flag reaches the
  # link through lib/upstream/patch/picoruby-wasm-link.patch
  conf.linker.flags << "-sUSE_ZLIB=1"
  # The VM also runs in a Web Worker (web/vm-worker.js); a later -s wins over
  # the ENVIRONMENT=web the gem's link command gives
  conf.linker.flags << "-sENVIRONMENT=web,worker"

  conf.picoruby(alloc_estalloc: false)
  conf.aot
  conf.gembox "mruby-posix"
  conf.gembox "stdlib"

  conf.gem gemdir: "#{MRUBY_ROOT}/mrbgems/picoruby-mruby/lib/mruby/mrbgems/mruby-math"
  conf.gem gemdir: "#{MRUBY_ROOT}/mrbgems/picoruby-mruby/lib/mruby/mrbgems/mruby-bigint"
  conf.gem core: "picoruby-wasm"
  conf.gem core: "picoruby-indexeddb"
  # Funicular is left out (W5: 446 KB of the wasm, and no app here draws
  # with it yet); add it back when one does (doc/plan.md)
  conf.gem core: "picoruby-markdown"
  conf.gem core: "picoruby-drb"
  conf.gem core: "picoruby-sqlite3"
  fmruby_web_gems(conf)
end
