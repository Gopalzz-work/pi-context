#include "../discovery/internal.h"
#include <string.h>

/* The catalog is sorted before selection. Links borrow IDs from this fixed array. */
bool pc_select(pc_catalog *catalog)
{
    if (!pc_link_saved(catalog)) return false;
    for (size_t i = 0; i < catalog->count; ++i) {
        pc_resource *item = &catalog->items[i];
        if (!*item->registered) continue;
        for (size_t j = 0; j < i; ++j) {
            pc_resource *other = &catalog->items[j];
            if (strcmp(other->registered, item->registered) == 0) {
                item->ambiguous = true;
                other->ambiguous = true;
            }
        }
    }
    for (size_t i = 0; i < catalog->count; ++i) {
        pc_resource *item = &catalog->items[i];
        const pc_resource *node = item;
        /* Package -> extension -> tool is the longest supported chain. */
        for (size_t depth = 0; *node->parent; ++depth) {
            if (depth >= 2) return false;
            node = pc_catalog_find(catalog, node->parent);
            if (!node) return false;
            if (depth == 0 && strncmp(node->id, "server:", 7) == 0 &&
                item->decision.exposure.value == PC_INHERIT) {
                item->decision.exposure = node->decision.exposure;
            }
            if (!node->available || node->ambiguous || node->decision.state.value == PC_DISABLED) {
                item->blocked_by = node->id;
                break;
            }
        }
    }
    return true;
}

const char *pc_effective(const pc_resource *item)
{
    if (item->ambiguous) return "ambiguous";
    if (item->blocked_by) return "blocked";
    if (!item->available) return "unavailable";
    return pc_value_name(item->decision.state.value);
}
