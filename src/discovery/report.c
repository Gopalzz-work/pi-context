#include "pi_context/catalog.h"
#include <yyjson.h>
#include "../config/internal.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static bool row(yyjson_mut_doc *doc, yyjson_mut_val *rows, const pc_resource *item, bool plan)
{
    const char *source = strchr(item->id, ':') + 1;
    const char *name = strchr(source, ':') + 1;
    const pc_decision d = item->decision;
    const char *tools = item->measured ? (item->tools ? "known" : "empty") : item->dynamic ? "unknown" : "none";
    yyjson_mut_val *obj = yyjson_mut_obj(doc);
    return obj && yyjson_mut_arr_append(rows, obj) &&
           (!plan || !item->path || yyjson_mut_obj_add_str(doc, obj, "path", item->path)) &&
           yyjson_mut_obj_add_str(doc, obj, "id", item->id) &&
           yyjson_mut_obj_add_strn(doc, obj, "kind", item->id, (size_t)(source - item->id) - 1) &&
           yyjson_mut_obj_add_strn(doc, obj, "source", source, (size_t)(name - source) - 1) &&
           yyjson_mut_obj_add_str(doc, obj, "name", name) &&
           yyjson_mut_obj_add_str(doc, obj, "parent", item->parent) &&
           yyjson_mut_obj_add_str(doc, obj, "effective", pc_effective(item)) &&
           yyjson_mut_obj_add_str(doc, obj, "blockedBy", item->blocked_by ? item->blocked_by : "") &&
           yyjson_mut_obj_add_bool(doc, obj, "available", item->available) &&
           yyjson_mut_obj_add_bool(doc, obj, "ambiguous", item->ambiguous) &&
           yyjson_mut_obj_add_bool(doc, obj, "protected", item->protected_resource) &&
           yyjson_mut_obj_add_str(doc, obj, "tools", tools) &&
           yyjson_mut_obj_add_str(doc, obj, "registered", item->registered) &&
           yyjson_mut_obj_add_str(doc, obj, "state", pc_value_name(d.state.value)) &&
           yyjson_mut_obj_add_str(doc, obj, "layer", pc_layer_name(d.state.layer)) &&
           yyjson_mut_obj_add_str(doc, obj, "exposure", pc_value_name(d.exposure.value)) &&
           yyjson_mut_obj_add_str(doc, obj, "startup", pc_value_name(d.startup.value));
}

static bool categories(yyjson_mut_doc *doc, yyjson_mut_val *root, const pc_layers *layers)
{
    const char *kinds[] = {"package", "extension", "skill", "prompt", "theme", "server", "tool"};
    yyjson_mut_val *selected = yyjson_mut_obj_add_obj(doc, root, "defaults");
    if (!selected) return false;
    for (size_t i = 0; i < sizeof(kinds) / sizeof(kinds[0]); ++i) {
        const pc_choice personal = pc_lookup(layers->personal, kinds[i], true);
        const pc_choice shared = pc_lookup(layers->shared, kinds[i], true);
        const pc_value state = personal.state == PC_INHERIT ? shared.state : personal.state;
        if (!yyjson_mut_obj_add_str(doc, selected, kinds[i], pc_value_name(state))) return false;
    }
    return true;
}

static bool report_json(const pc_catalog *catalog, const pc_layers *layers)
{
    yyjson_mut_doc *doc = yyjson_mut_doc_new(NULL);
    if (!doc) return false;
    yyjson_mut_val *root = yyjson_mut_obj(doc);
    yyjson_mut_doc_set_root(doc, root);
    yyjson_mut_val *rows = yyjson_mut_obj_add_arr(doc, root, "resources");
    bool ok = rows && yyjson_mut_obj_add_bool(doc, root, "incomplete", catalog->incomplete) &&
              yyjson_mut_obj_add_bool(doc, root, "trusted", catalog->trusted);
    if (ok && layers) ok = categories(doc, root, layers);
    for (size_t i = 0; ok && i < catalog->count; ++i) ok = row(doc, rows, &catalog->items[i], layers != NULL);
    char *out = ok ? yyjson_mut_write(doc, YYJSON_WRITE_NOFLAG, NULL) : NULL;
    ok = out && puts(out) >= 0;
    free(out);
    yyjson_mut_doc_free(doc);
    return ok;
}

bool pc_plan(const pc_catalog *catalog, const pc_layers *layers)
{
    return report_json(catalog, layers);
}

bool pc_report(const pc_catalog *catalog, bool json)
{
    if (json) return report_json(catalog, NULL);
    for (size_t i = 0; i < catalog->count; ++i) {
        const pc_resource *item = &catalog->items[i];
        const pc_winner state = item->decision.state;
        if (printf("%s: %s (%s)%s%s%s\n", item->id, pc_effective(item), pc_layer_name(state.layer),
                   item->blocked_by ? " by " : "", item->blocked_by ? item->blocked_by : "",
                   item->dynamic && !item->measured ? " tools unknown" : "") < 0) return false;
    }
    return !catalog->incomplete || puts("Some native paths could not be inventoried.") >= 0;
}
