#include "pi_context/catalog.h"
#include <yyjson.h>
#include "../config/internal.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

const char *pc_limitation(const pc_resource *item)
{
    if (item->unsupported) return item->unsupported;
    if (item->ambiguous) return "ambiguous registration";
    if (item->protected_resource) return "protected";
    return "none";
}

static bool choice(yyjson_mut_doc *doc, yyjson_mut_val *obj, pc_choice c)
{
    return obj && yyjson_mut_obj_add_str(doc, obj, "state", pc_value_name(c.state)) &&
           yyjson_mut_obj_add_str(doc, obj, "exposure", pc_value_name(c.exposure)) &&
           yyjson_mut_obj_add_str(doc, obj, "startup", pc_value_name(c.startup));
}

/* Compare identical sets of known declarations. Exclude unknowns on both sides.
 * This is a size heuristic, not a tokenizer or a cache-hit prediction. */
typedef struct {
    size_t known, unknown, selected, full;
    bool partial;
} estimate;

static estimate measure(const pc_catalog *catalog)
{
    estimate sum = {.partial = catalog->incomplete};
    for (size_t i = 0; i < catalog->count; ++i) {
        const pc_resource *item = &catalog->items[i];
        if (item->dynamic && !item->measured) sum.partial = true;
        if (strncmp(item->id, "tool:", 5) != 0) continue;
        const pc_value mode = item->decision.exposure.value;
        const bool omitted = item->decision.state.value == PC_DISABLED || item->blocked_by || mode == PC_DEFERRED;
        if (!item->full_bytes || item->unsupported || item->ambiguous || !item->available ||
            (!omitted && (mode == PC_INHERIT || (mode == PC_COMPACT && !item->compact_bytes)))) {
            ++sum.unknown;
            continue;
        }
        ++sum.known;
        sum.full += (item->full_bytes + 3) / 4;
        if (!omitted) {
            const size_t bytes = mode == PC_COMPACT ? item->compact_bytes : item->full_bytes;
            sum.selected += (bytes + 3) / 4;
        }
    }
    return sum;
}

static bool estimate_json(yyjson_mut_doc *doc, yyjson_mut_val *root, estimate sum)
{
    yyjson_mut_val *obj = yyjson_mut_obj_add_obj(doc, root, "estimate");
    if (!obj || !yyjson_mut_obj_add_str(doc, obj, "label", "Estimated declaration tokens (bytes / 4)") ||
        !yyjson_mut_obj_add_bool(doc, obj, "complete", !sum.partial && !sum.unknown) ||
        !yyjson_mut_obj_add_uint(doc, obj, "knownTools", sum.known) ||
        !yyjson_mut_obj_add_uint(doc, obj, "unknownTools", sum.unknown)) return false;
    if (!sum.known) {
        return yyjson_mut_obj_add_null(doc, obj, "fullTokens") &&
               yyjson_mut_obj_add_null(doc, obj, "selectedTokens") &&
               yyjson_mut_obj_add_null(doc, obj, "savedTokens");
    }
    return yyjson_mut_obj_add_uint(doc, obj, "fullTokens", sum.full) &&
           yyjson_mut_obj_add_uint(doc, obj, "selectedTokens", sum.selected) &&
           yyjson_mut_obj_add_sint(doc, obj, "savedTokens", (int64_t)sum.full - (int64_t)sum.selected);
}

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
           choice(doc, yyjson_mut_obj_add_obj(doc, obj, "personalDefault"), item->personal_default) &&
           choice(doc, yyjson_mut_obj_add_obj(doc, obj, "sharedDefault"), item->shared_default) &&
           choice(doc, yyjson_mut_obj_add_obj(doc, obj, "personal"), item->personal) &&
           choice(doc, yyjson_mut_obj_add_obj(doc, obj, "shared"), item->shared) &&
           yyjson_mut_obj_add_str(doc, obj, "inherited", pc_value_name(item->inherited)) &&
           yyjson_mut_obj_add_str(doc, obj, "limitation", pc_limitation(item)) &&
           yyjson_mut_obj_add_str(doc, obj, "exposureLayer", pc_layer_name(d.exposure.layer)) &&
           yyjson_mut_obj_add_str(doc, obj, "startupLayer", pc_layer_name(d.startup.layer)) &&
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
    yyjson_mut_val *user = yyjson_mut_obj_add_obj(doc, root, "personalDefaults");
    yyjson_mut_val *team = yyjson_mut_obj_add_obj(doc, root, "sharedDefaults");
    if (!selected || !user || !team) return false;
    for (size_t i = 0; i < sizeof(kinds) / sizeof(kinds[0]); ++i) {
        const pc_choice personal = pc_lookup(layers->personal, kinds[i], true);
        const pc_choice shared = pc_lookup(layers->shared, kinds[i], true);
        const pc_value state = personal.state == PC_INHERIT ? shared.state : personal.state;
        if (!yyjson_mut_obj_add_str(doc, selected, kinds[i], pc_value_name(state)) ||
            !choice(doc, yyjson_mut_obj_add_obj(doc, user, kinds[i]), personal) ||
            !choice(doc, yyjson_mut_obj_add_obj(doc, team, kinds[i]), shared)) return false;
    }
    return true;
}

static bool report_json(const pc_catalog *catalog, const pc_layers *layers, bool plan)
{
    yyjson_mut_doc *doc = yyjson_mut_doc_new(NULL);
    if (!doc) return false;
    yyjson_mut_val *root = yyjson_mut_obj(doc);
    yyjson_mut_doc_set_root(doc, root);
    yyjson_mut_val *rows = yyjson_mut_obj_add_arr(doc, root, "resources");
    bool ok = rows && yyjson_mut_obj_add_bool(doc, root, "incomplete", catalog->incomplete) &&
              yyjson_mut_obj_add_bool(doc, root, "trusted", catalog->trusted);
    if (ok) ok = estimate_json(doc, root, measure(catalog));
    if (ok) ok = categories(doc, root, layers);
    for (size_t i = 0; ok && i < catalog->count; ++i) ok = row(doc, rows, &catalog->items[i], plan);
    char *out = ok ? yyjson_mut_write(doc, YYJSON_WRITE_NOFLAG, NULL) : NULL;
    ok = out && puts(out) >= 0;
    free(out);
    yyjson_mut_doc_free(doc);
    return ok;
}

bool pc_plan(const pc_catalog *catalog, const pc_layers *layers)
{
    return report_json(catalog, layers, true);
}

bool pc_report(const pc_catalog *catalog, const pc_layers *layers, bool json)
{
    if (json) return report_json(catalog, layers, false);
    for (size_t i = 0; i < catalog->count; ++i) {
        const pc_resource *item = &catalog->items[i];
        const pc_winner state = item->decision.state;
        if (printf("%s: %s (%s)%s%s%s\n", item->id, pc_effective(item), pc_layer_name(state.layer),
                   item->blocked_by ? " by " : "", item->blocked_by ? item->blocked_by : "",
                   item->dynamic && !item->measured ? " tools unknown" : "") < 0) return false;
    }
    const estimate sum = measure(catalog);
    if (!sum.known) {
        if (puts("Estimated declaration tokens: unknown. No comparable schema sizes.") < 0) return false;
    } else if (printf("Estimated declaration tokens: %zu selected, %zu Full (%zu known tools)%s.\n",
                      sum.selected, sum.full, sum.known, sum.partial || sum.unknown ? ", incomplete" : "") < 0) return false;
    return !catalog->incomplete || puts("Some native paths could not be inventoried.") >= 0;
}
