#include "../discovery/internal.h"
#include <string.h>

static const char *unsupported(const pc_catalog *catalog, const pc_resource *item)
{
    if (strncmp(item->id, "tool:", 5) == 0 &&
        (item->personal_default.exposure != PC_INHERIT || item->shared_default.exposure != PC_INHERIT)) {
        return "tool category exposure unavailable";
    }
    if (item->decision.startup.value == PC_LAZY) return "lazy unavailable";
    const pc_value mode = item->decision.exposure.value;
    if (mode == PC_INHERIT || item->blocked_by || item->decision.state.value == PC_DISABLED) return NULL;
    if (strncmp(item->id, "server:", 7) != 0 && strncmp(item->parent, "server:", 7) != 0) {
        return "exposure unavailable";
    }
    const pc_resource *mcp = pc_catalog_find(catalog, "extension:builtin:mcp");
    if (!mcp || mcp->decision.state.value == PC_DISABLED) {
        return "MCP disabled";
    }
    if (mode == PC_FULL) return NULL;
    const char *provider = mode == PC_COMPACT ? "extension:builtin:codemode" : "extension:builtin:tool-search";
    const char *tool = mode == PC_COMPACT ? "tool:builtin/extension/codemode:codemode" :
                                         "tool:builtin/extension/tool-search:tool_search";
    const pc_resource *extension = pc_catalog_find(catalog, provider);
    const pc_resource *discovery = pc_catalog_find(catalog, tool);
    if (!extension || extension->decision.state.value == PC_DISABLED ||
        (discovery && discovery->decision.state.value == PC_DISABLED)) {
        return "discovery disabled";
    }
    return NULL;
}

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
        item->unsupported = unsupported(catalog, item);
        if (item->parent[0] && !item->blocked_by) {
            const pc_resource *parent = pc_catalog_find(catalog, item->parent);
            if (parent && parent->decision.startup.value == PC_LAZY) item->unsupported = "lazy unavailable";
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
