/*
 * picoruby-prism-ast: Prism.parse for the mruby VM, on the libprism that
 * mruby-compiler builds (no second copy). The source is parsed, and the tree
 * is turned into objects of the Prism::*Node classes that the generated
 * prism_ast_nodes.rb defines, with their fields as instance variables. The
 * node builder per node type is generated from prism's config.yml
 * (tools/generate.rb, prism_ast_nodes.inc).
 *
 * Prism.__parse(source_obj, code, filepath, line, version, frozen) returns
 * [root, comments, magic_comments, data_loc, errors, warnings, line_offsets]
 * where the parts other than the tree are plain arrays and integers; the
 * Ruby side (mrblib) makes the ParseResult.
 */
#include <stdlib.h>
#include <string.h>
#include <mruby.h>
#include <mruby/array.h>
#include <mruby/class.h>
#include <mruby/string.h>
#include <mruby/variable.h>
#include "mrc_common.h"

#if !defined(MRC_ALLOC_LIBC) && !defined(MRC_PRISM_LIBC)
/* the allocator of Prism's blocks (prism_xallocator.h) reads this */
extern MRC_THREAD_LOCAL mrb_state *global_mrb;
#define PA_SET_GLOBAL_MRB(m) (global_mrb = (m))
#else
#define PA_SET_GLOBAL_MRB(m) ((void) (m))
#endif

typedef struct {
  const pm_node_t *node;
  int visited;
} pa_frame;

typedef struct {
  mrb_state *mrb;
  const pm_parser_t *parser;
  mrb_value source;     /* the Prism::Source every node and location points to */
  mrb_value values;     /* the stack of built objects (an Array, so the GC sees them) */
  pa_frame *stack;
  size_t depth, capa;
  struct RClass *location_class;
  struct RClass **classes;
  mrb_sym *fields;
} pa_ctx;

static mrb_value pa_node_new(pa_ctx *c, const pm_node_t *node);
static void pa_set(pa_ctx *c, mrb_value obj, int field, mrb_value val);
static void pa_push(pa_ctx *c, const pm_node_t *node);
static mrb_value pa_pop(pa_ctx *c);
static mrb_value pa_pop_list(pa_ctx *c, size_t size);
static mrb_value pa_string(pa_ctx *c, const pm_string_t *s);
static mrb_value pa_constant(pa_ctx *c, pm_constant_id_t id);
static mrb_value pa_opt_constant(pa_ctx *c, pm_constant_id_t id);
static mrb_value pa_constant_list(pa_ctx *c, const pm_constant_id_list_t *list);
static mrb_value pa_location(pa_ctx *c, pm_location_t loc);
static mrb_value pa_opt_location(pa_ctx *c, pm_location_t loc);
static mrb_value pa_integer(pa_ctx *c, const pm_integer_t *integer);

#include "prism_ast_nodes.inc"

/* The classes and the field symbols, looked up once per state. */
static mrb_state *pa_cache_mrb = NULL;
static struct RClass *pa_classes[PA_NODE_TYPE_MAX];
static mrb_sym pa_fields[PA_FIELD_COUNT];
static mrb_sym pa_sym_source, pa_sym_node_id, pa_sym_location, pa_sym_flags, pa_sym_start, pa_sym_length;

static void
pa_cache(mrb_state *mrb)
{
  if (pa_cache_mrb == mrb) return;
  struct RClass *prism = mrb_module_get(mrb, "Prism");
  memset(pa_classes, 0, sizeof(pa_classes));
  for (size_t i = 0; i < sizeof(pa_class_names) / sizeof(pa_class_names[0]); i++) {
    pa_classes[pa_class_names[i].type] = mrb_class_get_under(mrb, prism, pa_class_names[i].name);
  }
  for (int i = 0; i < PA_FIELD_COUNT; i++) {
    pa_fields[i] = mrb_intern_cstr(mrb, pa_field_names[i]);
  }
  pa_sym_source = mrb_intern_lit(mrb, "@source");
  pa_sym_node_id = mrb_intern_lit(mrb, "@node_id");
  pa_sym_location = mrb_intern_lit(mrb, "@location");
  pa_sym_flags = mrb_intern_lit(mrb, "@flags");
  pa_sym_start = mrb_intern_lit(mrb, "@start_offset");
  pa_sym_length = mrb_intern_lit(mrb, "@length");
  pa_cache_mrb = mrb;
}

static mrb_value
pa_location(pa_ctx *c, pm_location_t loc)
{
  struct RObject *o = MRB_OBJ_ALLOC(c->mrb, MRB_TT_OBJECT, c->location_class);
  mrb_value v = mrb_obj_value(o);
  mrb_iv_set(c->mrb, v, pa_sym_source, c->source);
  mrb_iv_set(c->mrb, v, pa_sym_start, mrb_int_value(c->mrb, (mrb_int) loc.start));
  mrb_iv_set(c->mrb, v, pa_sym_length, mrb_int_value(c->mrb, (mrb_int) loc.length));
  return v;
}

static mrb_value
pa_opt_location(pa_ctx *c, pm_location_t loc)
{
  return loc.length == 0 ? mrb_nil_value() : pa_location(c, loc);
}

static mrb_value
pa_node_new(pa_ctx *c, const pm_node_t *node)
{
  struct RClass *k = pa_classes[PM_NODE_TYPE(node)];
  if (k == NULL) { mrb_state *mrb = c->mrb; mrb_raisef(mrb, E_RUNTIME_ERROR, "prism: no class for node type %d", (int) PM_NODE_TYPE(node)); }
  struct RObject *o = MRB_OBJ_ALLOC(c->mrb, MRB_TT_OBJECT, k);
  mrb_value v = mrb_obj_value(o);
  mrb_iv_set(c->mrb, v, pa_sym_source, c->source);
  mrb_iv_set(c->mrb, v, pa_sym_node_id, mrb_int_value(c->mrb, (mrb_int) node->node_id));
  mrb_iv_set(c->mrb, v, pa_sym_location, pa_location(c, node->location));
  mrb_iv_set(c->mrb, v, pa_sym_flags, mrb_int_value(c->mrb, (mrb_int) node->flags));
  return v;
}

static void
pa_set(pa_ctx *c, mrb_value obj, int field, mrb_value val)
{
  mrb_iv_set(c->mrb, obj, pa_fields[field], val);
}

static void
pa_push(pa_ctx *c, const pm_node_t *node)
{
  if (c->depth == c->capa) {
    size_t capa = c->capa ? c->capa * 2 : 256;
    pa_frame *s = (pa_frame *) realloc(c->stack, capa * sizeof(pa_frame));
    if (s == NULL) { mrb_state *mrb = c->mrb; mrb_raise(mrb, E_RUNTIME_ERROR, "prism: out of memory"); }
    c->stack = s;
    c->capa = capa;
  }
  c->stack[c->depth].node = node;
  c->stack[c->depth].visited = 0;
  c->depth++;
}

/* A child taken off the value stack is reachable from nothing but a C local
   until it is stored in its parent, and storing it can collect: mrb_iv_set()
   grows the object's instance variables with a fresh mrb_malloc(), and a
   fresh allocation runs the collector once the bytes allocated since the last
   cycle pass GC.malloc_threshold (mrb_realloc_simple()). Under the
   generational GC that is a whole minor collection, which frees the child,
   and the parent keeps a pointer to a free slot that a later allocation
   reuses (doc/report/w2b.md). So the child is held in the arena, which
   pa_tree() restores after each node. */
static mrb_value
pa_pop(pa_ctx *c)
{
  mrb_value v = mrb_ary_pop(c->mrb, c->values);
  mrb_gc_protect(c->mrb, v);
  return v;
}

/* The list is made while its nodes are still on the value stack, and they
   come off only once they are in it. */
static mrb_value
pa_pop_list(pa_ctx *c, size_t size)
{
  mrb_value a = mrb_ary_new_capa(c->mrb, (mrb_int) size);
  mrb_int len = RARRAY_LEN(c->values);
  for (size_t i = 0; i < size; i++) mrb_ary_push(c->mrb, a, RARRAY_PTR(c->values)[len - 1 - (mrb_int) i]);
  for (size_t i = 0; i < size; i++) mrb_ary_pop(c->mrb, c->values);
  return a;
}

static mrb_value
pa_string(pa_ctx *c, const pm_string_t *s)
{
  return mrb_str_new(c->mrb, (const char *) pm_string_source(s), (mrb_int) pm_string_length(s));
}

static mrb_value
pa_constant(pa_ctx *c, pm_constant_id_t id)
{
  const pm_constant_t *k = pm_parser_constant(c->parser, id);
  return mrb_symbol_value(mrb_intern(c->mrb, (const char *) pm_constant_start(k), pm_constant_length(k)));
}

static mrb_value
pa_opt_constant(pa_ctx *c, pm_constant_id_t id)
{
  return id == 0 ? mrb_nil_value() : pa_constant(c, id);
}

static mrb_value
pa_constant_list(pa_ctx *c, const pm_constant_id_list_t *list)
{
  mrb_value a = mrb_ary_new_capa(c->mrb, (mrb_int) list->size);
  for (size_t i = 0; i < list->size; i++) mrb_ary_push(c->mrb, a, pa_constant(c, list->ids[i]));
  return a;
}

static mrb_value
pa_integer(pa_ctx *c, const pm_integer_t *integer)
{
  mrb_state *mrb = c->mrb;
  mrb_value result;
  if (integer->values == NULL && (uint64_t) integer->value <= (uint64_t) MRB_INT_MAX) {
    result = mrb_int_value(mrb, (mrb_int) integer->value);
  } else {
    /* beyond mrb_int: through a hex string (mruby-bigint) */
    size_t n = integer->values == NULL ? 1 : integer->length;
    mrb_value hex = mrb_str_new(mrb, NULL, (mrb_int) (n * 8));
    char *bytes = RSTRING_PTR(hex);
    size_t offset = n * 8;
    for (size_t i = 0; i < n; i++) {
      uint32_t v = integer->values == NULL ? integer->value : integer->values[i];
      for (int d = 0; d < 8; d++) {
        int nib = (v >> (4 * d)) & 0xf;
        bytes[--offset] = (char) (nib < 10 ? '0' + nib : 'a' + nib - 10);
      }
    }
    result = mrb_funcall(mrb, hex, "to_i", 1, mrb_fixnum_value(16));
  }
  if (integer->negative) result = mrb_funcall(mrb, result, "-@", 0);
  return result;
}

/* The tree as objects, built bottom-up without recursion (a long chain of
   calls is as deep as it is long). */
static mrb_value
pa_tree(pa_ctx *c, const pm_node_t *root)
{
  pa_push(c, root);
  while (c->depth > 0) {
    pa_frame *f = &c->stack[c->depth - 1];
    if (f->node == NULL) {
      c->depth--;
      mrb_ary_push(c->mrb, c->values, mrb_nil_value());
    } else if (!f->visited) {
      f->visited = 1;
      pa_push_children(c, f->node);
    } else {
      const pm_node_t *node = f->node;
      c->depth--;
      int ai = mrb_gc_arena_save(c->mrb);
      mrb_value obj = pa_build(c, node);
      mrb_ary_push(c->mrb, c->values, obj);
      mrb_gc_arena_restore(c->mrb, ai);
    }
  }
  return pa_pop(c);
}

static mrb_value
pa_loc_pair(mrb_state *mrb, pm_location_t loc)
{
  mrb_value a[2] = { mrb_int_value(mrb, (mrb_int) loc.start), mrb_int_value(mrb, (mrb_int) loc.length) };
  return mrb_ary_new_from_values(mrb, 2, a);
}

static mrb_value
pa_diagnostics(mrb_state *mrb, const pm_diagnostic_t *d, int errors)
{
  mrb_value list = mrb_ary_new(mrb);
  for (; d != NULL; d = pm_diagnostic_next(d)) {
    pm_location_t loc = pm_diagnostic_location(d);
    const char *msg = pm_diagnostic_message(d);
    mrb_value e[5] = {
      mrb_symbol_value(mrb_intern_cstr(mrb, pm_diagnostic_type(d))),
      mrb_str_new_cstr(mrb, msg),
      mrb_int_value(mrb, (mrb_int) loc.start),
      mrb_int_value(mrb, (mrb_int) loc.length),
      mrb_int_value(mrb, errors ? (mrb_int) pm_diagnostic_error_level(d) : (mrb_int) pm_diagnostic_warning_level(d))
    };
    mrb_ary_push(mrb, list, mrb_ary_new_from_values(mrb, 5, e));
  }
  return list;
}

static void
pa_cleanup(pa_ctx *c, pm_parser_t *parser, pm_arena_t *arena, pm_options_t *options)
{
  free(c->stack);
  c->stack = NULL;
  pm_parser_free(parser);
  pm_arena_free(arena);
  pm_options_free(options);
}

static mrb_value
pa_parse(mrb_state *mrb, mrb_value self)
{
  mrb_value source_obj, code, filepath, version;
  mrb_int line, frozen;
  /* frozen: 1 or 0 as given, -1 when not given */
  mrb_get_args(mrb, "oSoioi", &source_obj, &code, &filepath, &line, &version, &frozen);
  (void) self;

  pa_cache(mrb);
  PA_SET_GLOBAL_MRB(mrb);

  pm_options_t *options = pm_options_new();
  pm_options_line_set(options, (int32_t) line);
  pm_options_encoding_set(options, "UTF-8");
  if (mrb_string_p(filepath)) pm_options_filepath_set(options, mrb_str_to_cstr(mrb, filepath));
  if (frozen >= 0) pm_options_frozen_string_literal_set(options, frozen != 0);
  if (mrb_string_p(version)) {
    if (!pm_options_version_set(options, RSTRING_PTR(version), (size_t) RSTRING_LEN(version))) {
      pm_options_free(options);
      mrb_raisef(mrb, E_ARGUMENT_ERROR, "invalid version: %v", version);
    }
  }

  pm_arena_t *arena = pm_arena_new();
  /* the parser reads the bytes in place; code is kept by the caller */
  pm_parser_t *parser = pm_parser_new(arena, (const uint8_t *) RSTRING_PTR(code), (size_t) RSTRING_LEN(code), options);
  pm_node_t *root = pm_parse(parser);

  pa_ctx c;
  memset(&c, 0, sizeof(c));
  c.mrb = mrb;
  c.parser = parser;
  c.source = source_obj;
  c.values = mrb_ary_new(mrb);
  c.location_class = mrb_class_get_under(mrb, mrb_module_get(mrb, "Prism"), "Location");

  int ai = mrb_gc_arena_save(mrb);
  mrb_value result = mrb_ary_new_capa(mrb, 7);
  mrb_gc_protect(mrb, c.values);
  mrb_ary_push(mrb, result, pa_tree(&c, root));

  mrb_value comments = mrb_ary_new(mrb);
  for (const pm_comment_t *k = pm_parser_comments_first(parser); k != NULL; k = pm_comment_next(k)) {
    mrb_value e[2] = { mrb_int_value(mrb, pm_comment_type(k) == PM_COMMENT_EMBDOC ? 1 : 0),
                       pa_loc_pair(mrb, pm_comment_location(k)) };
    mrb_ary_push(mrb, comments, mrb_ary_new_from_values(mrb, 2, e));
  }
  mrb_ary_push(mrb, result, comments);

  mrb_value magic = mrb_ary_new(mrb);
  for (const pm_magic_comment_t *m = pm_parser_magic_comments_first(parser); m != NULL; m = pm_magic_comment_next(m)) {
    mrb_value e[2] = { pa_loc_pair(mrb, pm_magic_comment_key(m)), pa_loc_pair(mrb, pm_magic_comment_value(m)) };
    mrb_ary_push(mrb, magic, mrb_ary_new_from_values(mrb, 2, e));
  }
  mrb_ary_push(mrb, result, magic);

  const pm_location_t *data = pm_parser_data_loc(parser);
  mrb_ary_push(mrb, result, (data == NULL || data->length == 0) ? mrb_nil_value() : pa_loc_pair(mrb, *data));
  mrb_ary_push(mrb, result, pa_diagnostics(mrb, pm_parser_errors_first(parser), 1));
  mrb_ary_push(mrb, result, pa_diagnostics(mrb, pm_parser_warnings_first(parser), 0));

  const pm_line_offset_list_t *lines = pm_parser_line_offsets(parser);
  mrb_value offsets = mrb_ary_new_capa(mrb, (mrb_int) lines->size);
  for (size_t i = 0; i < lines->size; i++) mrb_ary_push(mrb, offsets, mrb_int_value(mrb, (mrb_int) lines->offsets[i]));
  mrb_ary_push(mrb, result, offsets);

  pa_cleanup(&c, parser, arena, options);
  mrb_gc_arena_restore(mrb, ai);
  mrb_gc_protect(mrb, result);
  return result;
}

void
mrb_picoruby_prism_ast_gem_init(mrb_state *mrb)
{
  struct RClass *prism = mrb_define_module(mrb, "Prism");
  mrb_define_module_function(mrb, prism, "__parse", pa_parse, MRB_ARGS_REQ(6));
}

void
mrb_picoruby_prism_ast_gem_final(mrb_state *mrb)
{
  (void) mrb;
}
