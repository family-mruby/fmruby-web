MRuby::Gem::Specification.new('picoruby-zlib') do |spec|
  spec.license = 'MIT'
  spec.author  = 'Family mruby'
  spec.summary = "CRuby's Zlib (crc32, adler32, Deflate, Inflate) over the zlib library"
  spec.description = 'The same deflate bytes as CRuby for the same input and level. ' \
                     'The host links the system zlib; the wasm build takes Emscripten\'s port (-sUSE_ZLIB=1).'

  spec.add_conflict 'picoruby-mrubyc'
  spec.require_name = 'zlib'

  if build.respond_to?(:wasm?) && build.wasm?
    # the headers come with the port; the link flag is the build config's
    spec.cc.flags << '-sUSE_ZLIB=1'
  else
    spec.linker.libraries << 'z'
  end
end
