MRuby::Gem::Specification.new('picoruby-png-filter') do |spec|
  spec.license = 'MIT'
  spec.author  = 'Family mruby'
  spec.summary = "A PNG scanline's filter undone in C (chunky_png's decode_png_str_scanline)"
  spec.description = 'PngFilter.unfilter!(stream, pos, prev_pos, line_length, pixel_size): the same bytes as ' \
                     "chunky_png's Ruby loops (sub, up, average, paeth), which are most of a PNG's decoding on the " \
                     'mruby VM. web/ruby/lib/fmrb_web/chunky_png.rb puts it under chunky_png.'

  spec.add_conflict 'picoruby-mrubyc'
end
