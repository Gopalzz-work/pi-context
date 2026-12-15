#ifndef PI_CONTEXT_CATALOG_H
#define PI_CONTEXT_CATALOG_H

#include "config.h"
#include "root.h"

enum { PC_RESOURCE_LIMIT = 4096 };
typedef struct {
    char id[PC_ID_LIMIT + 1];
    char parent[PC_ID_LIMIT + 1];
    char registered[PC_ID_LIMIT + 1];
    size_t tools, full_bytes, compact_bytes;
    pc_choice shared, personal, shared_default, personal_default;
    const char *unsupported;
    pc_value inherited;
    bool measured;
    char *path;
    const char *blocked_by;
    bool available, ambiguous, dynamic, protected_resource;
    pc_value native;
    pc_decision decision;
} pc_resource;

typedef struct {
    pc_resource *items;
    size_t count;
    bool incomplete;
    bool trusted;
    /* A decision already made by the pinned SDK. Inventory only. */
    pc_value runtime_trust;
} pc_catalog;

/* Initialize with {0}. The catalog owns its entries and paths until free.
 * Discovery does not execute resource code. Reports never include paths. */
bool pc_discover(pc_catalog *catalog, const pc_layers *layers, const char *bindings, size_t size);
void pc_catalog_free(pc_catalog *catalog);
const pc_resource *pc_catalog_find(const pc_catalog *catalog, const char *id);
const char *pc_effective(const pc_resource *item);
const char *pc_limitation(const pc_resource *item);
bool pc_plan(const pc_catalog *catalog, const pc_layers *layers);
bool pc_report(const pc_catalog *catalog, const pc_layers *layers, bool json);
#endif
