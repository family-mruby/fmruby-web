# The host mruby: picoruby-wasm.rb's gems without the browser's, on gcc, with
# the gems of gems.rb. bin/picoruby runs a script (rake test).
require_relative "gems"

MRuby::Build.new("host") do |conf|
  conf.toolchain :gcc
  conf.cc.defines << "PICORB_PLATFORM_POSIX"
  conf.cc.defines << "MRB_TICK_UNIT=4"
  conf.cc.defines << "MRB_TIMESLICE_TICK_COUNT=3"
  conf.cc.defines << "MRB_INT64"
  conf.cc.defines << "MRB_NO_BOXING"
  conf.cc.defines << "MRB_UTF8_STRING"
  conf.cc.defines << "MRB_METHOD_CACHE_SIZE=1024"
  conf.cc.defines << "MRB_SYMBOL_MAX=0"
  conf.cc.defines << "MRB_ARY_LENGTH_MAX=0"
  conf.picoruby(alloc_estalloc: false)
  conf.linker.libraries << "ssl"
  conf.linker.libraries << "crypto"
  conf.linker.libraries << "z"
  conf.gembox "mruby-posix"
  # stdlib.gembox for the mruby VM on wasm, spelled out: on the host it would
  # add picoruby-regexp, and mruby-regexp is the one both builds have
  m = "#{MRUBY_ROOT}/mrbgems/picoruby-mruby/lib/mruby/mrbgems"
  %w[picoruby-dfu picoruby-random picoruby-base16 picoruby-base64 picoruby-json picoruby-benchmark
     picoruby-marshal picoruby-yaml].each { |g| conf.gem core: g }
  %w[mruby-binding mruby-eval mruby-data mruby-toplevel-ext mruby-object-ext mruby-numeric-ext mruby-kernel-ext
     mruby-string-ext mruby-encoding mruby-array-ext mruby-hash-ext mruby-sprintf mruby-objectspace mruby-metaprog
     mruby-error mruby-math mruby-pack mruby-fiber mruby-enum-ext mruby-enumerator mruby-enum-lazy
     mruby-bigint].each { |g| conf.gem gemdir: "#{m}/#{g}" }
  fmruby_web_gems(conf)
  conf.gem core: "picoruby-bin-picoruby"
end
