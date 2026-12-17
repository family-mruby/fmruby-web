# chunky_png with its scanline unfiltering in C (picoruby-png-filter): the
# same bytes, a PNG decoded several times faster on the mruby VM. An app
# that uses chunky_png requires this after it; without the gem (CRuby)
# nothing changes.
require "chunky_png"

if Object.const_defined?(:PngFilter)
  module ChunkyPNG
    class Canvas
      module PNGDecoding
        def decode_png_str_scanline(stream, pos, prev_pos, line_length, pixel_size)
          return if PngFilter.unfilter!(stream, pos, prev_pos, line_length, pixel_size)

          raise ChunkyPNG::NotSupported, "Unknown filter type: #{stream.getbyte(pos)}!"
        end
        protected :decode_png_str_scanline
      end
    end
  end
end
