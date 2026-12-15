#ifndef PC_DISCOVERY_INTERNAL_H
#define PC_DISCOVERY_INTERNAL_H

#include "../../include/pi_context/catalog.h"
#include <yyjson.h>

typedef struct {
    pc_catalog *catalog;
    const char *source;
    const char *parent;
    const char *kind;
    size_t depth;
} pc_scan;

bool pc_select(pc_catalog *catalog);
bool pc_link_saved(pc_catalog *catalog);
bool pc_bindings(pc_catalog *catalog, const char *bytes, size_t size);
bool pc_concat(char *out, size_t capacity, const char *const parts[]);
pc_resource *pc_add(pc_scan scan, const char *name, bool available, const char *path);
bool pc_scan_dir(pc_scan scan, const char *path);
bool pc_scan_settings(pc_scan scan, const char *dir, yyjson_val *settings);
bool pc_scan_servers(pc_scan scan, const char *dir);

#endif
