/*
 * picoruby-png-filter: one PNG scanline's filter undone in place, byte for
 * byte as chunky_png's decode_png_str_scanline (Ruby loops over getbyte and
 * setbyte, most of a decode on the mruby VM). Nothing is allocated while the
 * string's bytes are held.
 */
#include <stdlib.h>
#include <mruby.h>
#include <mruby/string.h>

/* PngFilter.unfilter!(stream, pos, prev_pos, line_length, pixel_size)
 * -> true, or false for a filter type it does not know (left as it is).
 * prev_pos nil: the first line (nothing above). */
static mrb_value
png_unfilter(mrb_state *mrb, mrb_value self)
{
  mrb_value str, prev_v;
  mrb_int pos, len, psize;
  mrb_get_args(mrb, "Sioii", &str, &pos, &prev_v, &len, &psize);
  mrb_bool has_prev = !mrb_nil_p(prev_v);
  mrb_int prev = has_prev ? mrb_as_int(mrb, prev_v) : 0;
  mrb_int size = RSTRING_LEN(str);
  if (pos < 0 || len < 0 || psize < 1 || pos + len >= size || (has_prev && (prev < 0 || prev + len >= size))) {
    mrb_raise(mrb, E_INDEX_ERROR, "PngFilter.unfilter!: outside the stream");
  }
  mrb_str_modify(mrb, mrb_str_ptr(str));
  unsigned char *s = (unsigned char *)RSTRING_PTR(str);
  unsigned char *cur = s + pos;          /* cur[0] is the filter type */
  const unsigned char *up = has_prev ? s + prev : NULL;
  mrb_int i;
  switch (cur[0]) {
  case 0: /* none */
    break;
  case 1: /* sub */
    for (i = 1; i <= len; i++) {
      int a = i > psize ? cur[i - psize] : 0;
      cur[i] = (unsigned char)((cur[i] + a) & 0xff);
    }
    break;
  case 2: /* up */
    for (i = 1; i <= len; i++) {
      int b = up ? up[i] : 0;
      cur[i] = (unsigned char)((cur[i] + b) & 0xff);
    }
    break;
  case 3: /* average */
    for (i = 1; i <= len; i++) {
      int a = i > psize ? cur[i - psize] : 0;
      int b = up ? up[i] : 0;
      cur[i] = (unsigned char)((cur[i] + ((a + b) >> 1)) & 0xff);
    }
    break;
  case 4: /* paeth */
    for (i = 1; i <= len; i++) {
      int a = i > psize ? cur[i - psize] : 0;
      int b = up ? up[i] : 0;
      int c = (up && i > psize) ? up[i - psize] : 0;
      int p = a + b - c;
      int pa = abs(p - a), pb = abs(p - b), pc = abs(p - c);
      int pr = pa <= pb ? (pa <= pc ? a : c) : (pb <= pc ? b : c);
      cur[i] = (unsigned char)((cur[i] + pr) & 0xff);
    }
    break;
  default:
    return mrb_false_value();
  }
  return mrb_true_value();
}

void
mrb_picoruby_png_filter_gem_init(mrb_state *mrb)
{
  struct RClass *m = mrb_define_module(mrb, "PngFilter");
  mrb_define_module_function(mrb, m, "unfilter!", png_unfilter, MRB_ARGS_REQ(5));
}

void
mrb_picoruby_png_filter_gem_final(mrb_state *mrb)
{
}
