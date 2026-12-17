MRuby::Gem::Specification.new('picoruby-prism-ast') do |spec|
  spec.license = 'MIT'
  spec.author  = 'Family mruby'
  spec.summary = "CRuby's Prism.parse (the syntax tree as Prism::*Node objects) for the mruby VM"
  spec.description = 'Parses with the libprism that mruby-compiler builds (no second copy) and shows the tree with ' \
                     "the names and shape of the CRuby prism gem: node classes, fields, flag predicates, Location " \
                     '(byte offsets), Visitor, compact_child_nodes, ParseResult. The node classes and the C that ' \
                     "builds them are generated from prism's config.yml at build time (tools/generate.rb)."

  spec.add_conflict 'picoruby-mrubyc'
  spec.add_conflict 'picoruby-prism'
  spec.add_dependency 'mruby-compiler'
  spec.require_name = 'prism'

  compiler_dir = "#{MRUBY_ROOT}/mrbgems/mruby-compiler"
  prism_dir = "#{compiler_dir}/lib/prism"
  gen_dir = "#{build.build_root}/prism_ast"

  # the same view of libprism's headers as mruby-compiler's own sources
  cc.include_paths << gen_dir
  cc.include_paths << "#{compiler_dir}/include"
  cc.include_paths << "#{build.build_root}/prism/include"
  cc.include_paths << "#{prism_dir}/include"
  cc.defines << 'PRISM_XALLOCATOR'
  cc.defines << 'MRC_TARGET_MRUBY'
  cc.defines << 'MRC_PRISM_LIBC' if build.cxx_abi_enabled?

  next if (Rake.application.top_level_tasks - %w[clean deep_clean]).empty?

  # Generated now (the list of Ruby files is read when the build is set up),
  # and again only when config.yml, the generator or prism's template.rb is
  # newer than what is there.
  gen_inputs = ["#{prism_dir}/config.yml", "#{prism_dir}/templates/template.rb", "#{dir}/tools/generate.rb"]
  gen_outputs = %w[prism_ast_nodes.inc prism_ast_nodes.rb].map { |f| "#{gen_dir}/#{f}" }
  newest = gen_inputs.map { |f| File.mtime(f) }.max
  if gen_outputs.any? { |f| !File.exist?(f) || File.mtime(f) < newest }
    sh RbConfig.ruby, "#{dir}/tools/generate.rb", prism_dir, gen_dir
    gen_outputs.each { |f| FileUtils.touch(f) }
  end

  spec.rbfiles = ["#{dir}/mrblib/00_prism.rb", "#{gen_dir}/prism_ast_nodes.rb", "#{dir}/mrblib/90_parse.rb"]
end
