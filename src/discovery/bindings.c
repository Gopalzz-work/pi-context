#include "internal.h"
#include "../config/json.h"
#include <string.h>

/* Match a saved source exactly even when the parent did not register tools.
 * These IDs describe ownership, not the runtime spelling of a tool. */
bool pc_link_saved(pc_catalog *catalog)
{
    for (size_t i = 0; i < catalog->count; ++i) {
        const pc_resource *owner = &catalog->items[i];
        if (!owner->dynamic) continue;
        const char *source = strchr(owner->id, ':') + 1;
        const char *name = strchr(source, ':');
        const char *kind = strncmp(owner->id, "server:", 7) == 0 ? "/server/" : "/extension/";
        const size_t n = (size_t)(name - source);
        char scope[PC_ID_LIMIT + 1];
        for (size_t k = 0; k < n; ++k) scope[k] = source[k];
        scope[n] = '\0';
        char id[PC_ID_LIMIT + 1];
        if (!pc_concat(id, sizeof(id), (const char *[]){"tool:", scope, kind, name + 1, ":", NULL})) continue;
        const size_t length = strlen(id);
        for (size_t j = 0; j < catalog->count; ++j) {
            pc_resource *child = &catalog->items[j];
            if (strncmp(child->id, id, length) != 0) continue;
            if (*child->parent && strcmp(child->parent, owner->id) != 0) return false;
            if (!pc_concat(child->parent, sizeof(child->parent), (const char *[]){owner->id, NULL})) return false;
        }
    }
    return true;
}

static bool measurement(yyjson_val *obj, pc_resource *item)
{
    if (yyjson_is_str(obj)) return true;
    if (pc_json_object(obj, 3) != PC_VALID) return false;
    yyjson_val *full = yyjson_obj_get(obj, "fullBytes");
    yyjson_val *compact = yyjson_obj_get(obj, "compactBytes");
    if (!yyjson_is_uint(full) || yyjson_get_uint(full) > PC_JSON_LIMIT ||
        (compact && (!yyjson_is_uint(compact) || yyjson_get_uint(compact) > PC_JSON_LIMIT))) return false;
    if (yyjson_obj_size(obj) != (compact ? 3U : 2U)) return false;
    item->full_bytes = (size_t)yyjson_get_uint(full);
    item->compact_bytes = (size_t)yyjson_get_uint(compact);
    return true;
}

/* Input contains parent IDs, registered names and optional byte counts.
 * A missing parent record is not evidence of an empty tool list. */
static bool bind_tools(pc_catalog *catalog, pc_resource *parent, yyjson_val *map)
{
    if (!parent->dynamic || parent->ambiguous || pc_json_object(map, PC_RESOURCE_LIMIT) != PC_VALID) return false;
    const char *kind = strncmp(parent->id, "server:", 7) == 0 ? "server" : "extension";
    const char *source = strchr(parent->id, ':') + 1;
    const char *name = strchr(source, ':');
    const size_t n = (size_t)(name - source);
    char prefix[PC_ID_LIMIT + 1];
    for (size_t i = 0; i < n; ++i) prefix[i] = source[i];
    prefix[n] = '\0';
    char owner[PC_ID_LIMIT + 1];
    const char *parts[] = {prefix, "/", kind, "/", name + 1, NULL};
    if (!pc_concat(owner, sizeof(owner), parts)) return false;
    const pc_scan scan = {.catalog = catalog, .source = owner, .kind = "tool", .parent = parent->id};
    parent->measured = true;
    parent->tools = yyjson_obj_size(map);
    yyjson_obj_iter iter = yyjson_obj_iter_with(map);
    yyjson_val *key = NULL;
    while ((key = yyjson_obj_iter_next(&iter)) != NULL) {
        yyjson_val *value = yyjson_obj_iter_get_val(key);
        yyjson_val *registration = yyjson_is_obj(value) ? yyjson_obj_get(value, "registered") : value;
        const char *registered = yyjson_get_str(registration);
        if (!registered || !*registered || strlen(registered) != yyjson_get_len(registration) ||
            strspn(registered, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-") != strlen(registered)) return false;
        pc_resource *child = pc_add(scan, yyjson_get_str(key), true, NULL);
        if (!child || !measurement(value, child) || !pc_concat(child->registered, sizeof(child->registered),
                                 (const char *[]){registered, NULL})) return false;
    }
    return true;
}

bool pc_bindings(pc_catalog *catalog, const char *bytes, size_t size)
{
    if (!bytes) return true;
    if (!size || size > PC_JSON_LIMIT) return false;
    yyjson_doc *doc = yyjson_read(bytes, size, YYJSON_READ_NOFLAG);
    yyjson_val *obj = yyjson_doc_get_root(doc);
    bool ok = pc_json_object(obj, PC_RESOURCE_LIMIT) == PC_VALID;
    if (ok) {
        yyjson_obj_iter iter = yyjson_obj_iter_with(obj);
        yyjson_val *key = NULL;
        while (ok && (key = yyjson_obj_iter_next(&iter)) != NULL) {
            ok = false;
            for (size_t i = 0; i < catalog->count; ++i) {
                pc_resource *parent = &catalog->items[i];
                if (yyjson_equals_str(key, parent->id)) {
                    ok = bind_tools(catalog, parent, yyjson_obj_iter_get_val(key));
                    break;
                }
            }
        }
    }
    yyjson_doc_free(doc);
    return ok;
}
