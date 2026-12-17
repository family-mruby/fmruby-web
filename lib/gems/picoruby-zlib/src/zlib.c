/*
 * picoruby-zlib: the C half of Zlib. Integers cross as two 16-bit halves so
 * a 32-bit checksum fits the build's mrb_int whatever its width (the wasm
 * build has MRB_INT32); mrblib/zlib.rb puts them together.
 */
#include <string.h>
#include <zlib.h>
#include <mruby.h>
#include <mruby/string.h>
#include <mruby/array.h>
#include <mruby/class.h>
#include <mruby/variable.h>

static struct RClass *
zlib_error_class(mrb_state *mrb, int err)
{
  struct RClass *zlib = mrb_module_get(mrb, "Zlib");
  const char *name = "Error";
  switch (err) {
  case Z_DATA_ERROR: name = "DataError"; break;
  case Z_BUF_ERROR:  name = "BufError"; break;
  case Z_STREAM_ERROR: name = "StreamError"; break;
  case Z_MEM_ERROR:  name = "MemError"; break;
  default: break;
  }
  return mrb_class_get_under(mrb, zlib, name);
}

static mrb_value
halves(mrb_state *mrb, uLong v)
{
  mrb_value a = mrb_ary_new_capa(mrb, 2);
  mrb_ary_push(mrb, a, mrb_fixnum_value((mrb_int)((v >> 16) & 0xffff)));
  mrb_ary_push(mrb, a, mrb_fixnum_value((mrb_int)(v & 0xffff)));
  return a;
}

/* Zlib.__crc32(str, hi, lo) -> [hi, lo] */
static mrb_value
zlib_crc32_halves(mrb_state *mrb, mrb_value self)
{
  mrb_value str;
  mrb_int hi, lo;
  mrb_get_args(mrb, "Sii", &str, &hi, &lo);
  uLong c = ((uLong)(hi & 0xffff) << 16) | (uLong)(lo & 0xffff);
  c = crc32(c, (const Bytef *)RSTRING_PTR(str), (uInt)RSTRING_LEN(str));
  return halves(mrb, c);
}

/* Zlib.__adler32(str, hi, lo) -> [hi, lo] */
static mrb_value
zlib_adler32_halves(mrb_state *mrb, mrb_value self)
{
  mrb_value str;
  mrb_int hi, lo;
  mrb_get_args(mrb, "Sii", &str, &hi, &lo);
  uLong c = ((uLong)(hi & 0xffff) << 16) | (uLong)(lo & 0xffff);
  c = adler32(c, (const Bytef *)RSTRING_PTR(str), (uInt)RSTRING_LEN(str));
  return halves(mrb, c);
}

/*
 * Zlib.__deflate(str, level, window_bits, mem_level, strategy) -> String
 * Whole input, Z_FINISH: what CRuby's Zlib::Deflate.deflate does
 * (deflateInit with the level, then deflate to the end).
 */
static mrb_value
zlib_deflate_all(mrb_state *mrb, mrb_value self)
{
  mrb_value str;
  mrb_int level, wbits, memlevel, strategy;
  mrb_get_args(mrb, "Siiii", &str, &level, &wbits, &memlevel, &strategy);
  z_stream z;
  memset(&z, 0, sizeof(z));
  int err = deflateInit2(&z, (int)level, Z_DEFLATED, (int)wbits, (int)memlevel, (int)strategy);
  if (err != Z_OK) {
    mrb_raisef(mrb, zlib_error_class(mrb, err), "deflateInit2: %d", err);
  }
  uLong bound = deflateBound(&z, (uLong)RSTRING_LEN(str));
  mrb_value out = mrb_str_new(mrb, NULL, (size_t)bound + 64);
  z.next_in = (Bytef *)RSTRING_PTR(str);
  z.avail_in = (uInt)RSTRING_LEN(str);
  mrb_int len = 0;
  for (;;) {
    mrb_int cap = RSTRING_LEN(out);
    if (cap - len < 64) {
      cap = cap * 2 + 64;
      mrb_str_resize(mrb, out, cap);
    }
    z.next_out = (Bytef *)RSTRING_PTR(out) + len;
    z.avail_out = (uInt)(cap - len);
    err = deflate(&z, Z_FINISH);
    len = (mrb_int)z.total_out;
    if (err == Z_STREAM_END) break;
    if (err != Z_OK && err != Z_BUF_ERROR) {
      deflateEnd(&z);
      mrb_raisef(mrb, zlib_error_class(mrb, err), "deflate: %d", err);
    }
  }
  deflateEnd(&z);
  mrb_str_resize(mrb, out, len);
  return out;
}

/*
 * Zlib.__inflate(str, window_bits) -> [String, finished, bytes_used]
 * As much as the input gives; finished is true at the end of the stream.
 */
static mrb_value
zlib_inflate_all(mrb_state *mrb, mrb_value self)
{
  mrb_value str;
  mrb_int wbits;
  mrb_get_args(mrb, "Si", &str, &wbits);
  z_stream z;
  memset(&z, 0, sizeof(z));
  int err = inflateInit2(&z, (int)wbits);
  if (err != Z_OK) {
    mrb_raisef(mrb, zlib_error_class(mrb, err), "inflateInit2: %d", err);
  }
  mrb_int cap0 = RSTRING_LEN(str) * 4 + 256;
  mrb_value out = mrb_str_new(mrb, NULL, (size_t)cap0);
  z.next_in = (Bytef *)RSTRING_PTR(str);
  z.avail_in = (uInt)RSTRING_LEN(str);
  mrb_int len = 0;
  mrb_bool finished = FALSE;
  for (;;) {
    mrb_int cap = RSTRING_LEN(out);
    if (cap - len < 64) {
      cap = cap * 2 + 64;
      mrb_str_resize(mrb, out, cap);
    }
    z.next_out = (Bytef *)RSTRING_PTR(out) + len;
    z.avail_out = (uInt)(cap - len);
    err = inflate(&z, Z_NO_FLUSH);
    len = (mrb_int)z.total_out;
    if (err == Z_STREAM_END) { finished = TRUE; break; }
    if (err == Z_BUF_ERROR) {
      if (z.avail_in == 0) break; /* needs more input */
      continue;                   /* needs more room */
    }
    if (err != Z_OK) {
      const char *msg = z.msg ? z.msg : "inflate failed";
      inflateEnd(&z);
      mrb_raisef(mrb, zlib_error_class(mrb, err), "%s", msg);
    }
    if (z.avail_in == 0 && z.avail_out != 0) break;
  }
  mrb_int used = RSTRING_LEN(str) - (mrb_int)z.avail_in;
  inflateEnd(&z);
  mrb_str_resize(mrb, out, len);
  mrb_value r = mrb_ary_new_capa(mrb, 3);
  mrb_ary_push(mrb, r, out);
  mrb_ary_push(mrb, r, mrb_bool_value(finished));
  mrb_ary_push(mrb, r, mrb_fixnum_value(used));
  return r;
}

static mrb_value
zlib_s_version(mrb_state *mrb, mrb_value self)
{
  return mrb_str_new_cstr(mrb, zlibVersion());
}

void
mrb_picoruby_zlib_gem_init(mrb_state *mrb)
{
  struct RClass *zlib = mrb_define_module(mrb, "Zlib");
  mrb_define_module_function(mrb, zlib, "__crc32", zlib_crc32_halves, MRB_ARGS_REQ(3));
  mrb_define_module_function(mrb, zlib, "__adler32", zlib_adler32_halves, MRB_ARGS_REQ(3));
  mrb_define_module_function(mrb, zlib, "__deflate", zlib_deflate_all, MRB_ARGS_REQ(5));
  mrb_define_module_function(mrb, zlib, "__inflate", zlib_inflate_all, MRB_ARGS_REQ(2));
  mrb_define_module_function(mrb, zlib, "zlib_version", zlib_s_version, MRB_ARGS_NONE());
  mrb_define_const(mrb, zlib, "ZLIB_VERSION", mrb_str_new_cstr(mrb, ZLIB_VERSION));
  struct RClass *err = mrb_define_class_under(mrb, zlib, "Error", mrb->eStandardError_class);
  mrb_define_class_under(mrb, zlib, "DataError", err);
  mrb_define_class_under(mrb, zlib, "BufError", err);
  mrb_define_class_under(mrb, zlib, "StreamError", err);
  mrb_define_class_under(mrb, zlib, "MemError", err);
}

void
mrb_picoruby_zlib_gem_final(mrb_state *mrb)
{
}
