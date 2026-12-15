#include "internal.h"
#include "../config/json.h"
#include "../platform/platform.h"
#include "../config/internal.h"
#include "../config/native.h"
#include <stdlib.h>
#include <string.h>

bool pc_concat(char *out, size_t capacity, const char *const parts[])
{
    size_t n = 0;
    for (size_t i = 0; parts[i]; ++i) {
        for (const char *p = parts[i]; *p; ++p) {
            if (n + 1 >= capacity) return false;
            out[n++] = *p;
        }
    }
    out[n] = '\0';
    return true;
}

static pc_resource *lookup(const pc_catalog *catalog, const char *id)
{
    for (size_t i = 0; i < catalog->count; ++i) {
        if (strcmp(catalog->items[i].id, id) == 0) return &catalog->items[i];
    }
    return NULL;
}

const pc_resource *pc_catalog_find(const pc_catalog *catalog, const char *id)
{
    return lookup(catalog, id);
}

static pc_resource *insert(pc_catalog *catalog, const char *id)
{
    if (!pc_valid_id(id) || catalog->count >= PC_RESOURCE_LIMIT) return NULL;
    pc_resource *item = &catalog->items[catalog->count++];
    item->dynamic = strncmp(id, "extension:", 10) == 0 || strncmp(id, "server:", 7) == 0;
    return pc_concat(item->id, sizeof(item->id), (const char *[]){id, NULL}) ? item : NULL;
}

pc_resource *pc_add(pc_scan scan, const char *name, bool available, const char *path)
{
    char id[PC_ID_LIMIT + 1];
    const char *parts[] = {scan.kind, ":", scan.source, ":", name, NULL};
    if (!pc_concat(id, sizeof(id), parts)) return NULL;
    pc_resource *item = lookup(scan.catalog, id);
    if (item) {
        if (!path || !item->path || strcmp(item->path, path) != 0) {
            item->ambiguous = true;
            item->available = false;
            item->native = PC_INHERIT;
        }
        return item;
    }
    item = insert(scan.catalog, id);
    if (!item) return NULL;
    if (scan.parent && !pc_concat(item->parent, sizeof(item->parent), (const char *[]){scan.parent, NULL})) return NULL;
    if (path) {
        const size_t length = strlen(path);
        item->path = malloc(length + 1);
        if (!item->path || !pc_concat(item->path, length + 1, (const char *[]){path, NULL})) return NULL;
    }
    item->available = available;
    item->native = available ? PC_ENABLED : PC_INHERIT;
    return item;
}

static bool saved(pc_catalog *catalog, const pc_config *config)
{
    for (size_t i = 0; ; ++i) {
        const pc_rule *rule = pc_rule_at(config, i);
        if (!rule) return true;
        if (strchr(rule->key, ':') && !lookup(catalog, rule->key) && !insert(catalog, rule->key)) return false;
    }
}

static bool builtins(pc_catalog *catalog)
{
    const char *const tools[] = {"read", "bash", "edit", "write", "grep", "find", "ls", "powershell"};
    pc_scan scan = {.catalog = catalog, .source = "builtin", .kind = "tool"};
    for (size_t i = 0; i < sizeof(tools) / sizeof(tools[0]); ++i) {
        pc_resource *builtin = pc_add(scan, tools[i], true, NULL);
        if (!builtin || !pc_concat(builtin->registered, sizeof(builtin->registered),
                                   (const char *[]){tools[i], NULL})) return false;
    }
    scan.kind = "extension";
    const char *const extensions[] = {"mcp", "tool-search", "codemode", "llama.cpp"};
    for (size_t i = 0; i < sizeof(extensions) / sizeof(extensions[0]); ++i) {
        if (!pc_add(scan, extensions[i], true, NULL)) return false;
    }
    pc_resource *manager = pc_add(scan, "pi-context", true, NULL);
    if (!manager) return false;
    manager->protected_resource = true;
    manager->dynamic = false;
    return true;
}

static bool agents_skills(pc_catalog *catalog, const char *base, bool project)
{
    char dir[PC_PATH], skills[PC_PATH];
    if (!pc_join(dir, base, ".agents") || !pc_join(skills, dir, "skills")) return false;
    const pc_kind kind = pc_inspect(dir);
    if (kind == PC_ABSENT) return true;
    if (kind != PC_DIRECTORY) {
        catalog->incomplete = true;
        return true;
    }
    const pc_scan scan = {.catalog = catalog, .kind = "skill", .source = project ? "project/agents" : "global/agents"};
    return pc_scan_dir(scan, skills);
}

static bool discover_agents(pc_catalog *catalog, char *cwd)
{
    char home[PC_PATH];
    if (pc_home(home) != PC_OK || !agents_skills(catalog, home, false)) return false;
    if (!catalog->trusted) return true;
    do {
        if (strcmp(cwd, home) != 0 && !agents_skills(catalog, cwd, true)) return false;
        char git[PC_PATH];
        if (!pc_join(git, cwd, ".git")) return false;
        if (pc_inspect(git) != PC_ABSENT) break;
    } while (pc_parent(cwd));
    return true;
}

static bool discover_scopes(pc_catalog *catalog)
{
    char agent[PC_PATH], cwd[PC_PATH], dir[PC_PATH];
    if (pc_agent_dir(agent) != PC_OK || pc_cwd(cwd) != PC_OK || !pc_join(dir, cwd, ".pi")) return false;
    pc_scan scan = {.catalog = catalog, .source = "global"};
    yyjson_doc *global = NULL;
    bool ok = pc_document(agent, "settings.json", &global) == PC_VALID &&
              pc_project_trusted(agent, global, &catalog->trusted) == PC_VALID &&
              pc_scan_settings(scan, agent, yyjson_doc_get_root(global)) && pc_scan_servers(scan, agent);
    yyjson_doc_free(global);
    if (catalog->runtime_trust != PC_INHERIT) catalog->trusted = catalog->runtime_trust == PC_ENABLED;
    if (!ok || !discover_agents(catalog, cwd)) return false;
    if (!catalog->trusted || pc_inspect(dir) == PC_ABSENT) return true;
    if (pc_inspect(dir) != PC_DIRECTORY) return false;
    scan.source = "project";
    yyjson_doc *local = NULL;
    ok = pc_document(dir, "settings.json", &local) == PC_VALID &&
         pc_scan_settings(scan, dir, yyjson_doc_get_root(local)) && pc_scan_servers(scan, dir);
    yyjson_doc_free(local);
    return ok;
}

static int compare(const void *left, const void *right)
{
    return strcmp(((const pc_resource *)left)->id, ((const pc_resource *)right)->id);
}

bool pc_discover(pc_catalog *catalog, const pc_layers *layers, const char *bindings, size_t size)
{
    catalog->items = calloc(PC_RESOURCE_LIMIT, sizeof(*catalog->items));
    if (!catalog->items || !builtins(catalog) || !discover_scopes(catalog) ||
        !pc_bindings(catalog, bindings, size) ||
        !saved(catalog, layers->shared) || !saved(catalog, layers->personal)) return false;
    /* Only the manager view is sorted, never the native loader's input. */
    qsort(catalog->items, catalog->count, sizeof(*catalog->items), compare);
    for (size_t i = 0; i < catalog->count; ++i) {
        pc_resource *item = &catalog->items[i];
        pc_layers inputs = *layers;
        inputs.defaults.state = item->native;
        if (pc_native_choices(item->id, &inputs) != PC_VALID ||
            !pc_resolve(&inputs, item->id, &item->decision)) return false;
        item->personal_default = pc_lookup(layers->personal, item->id, true);
        item->shared_default = pc_lookup(layers->shared, item->id, true);
        item->personal = pc_lookup(layers->personal, item->id, false);
        item->shared = pc_lookup(layers->shared, item->id, false);
        inputs.personal = NULL;
        inputs.shared = NULL;
        pc_decision inherited;
        if (!pc_resolve(&inputs, item->id, &inherited)) return false;
        item->inherited = inherited.state.value;
        if (item->protected_resource) item->decision.state = (pc_winner){PC_ENABLED, PC_DEFAULT};
    }
    return pc_select(catalog);
}

void pc_catalog_free(pc_catalog *catalog)
{
    for (size_t i = 0; i < catalog->count; ++i) free(catalog->items[i].path);
    free(catalog->items);
    *catalog = (pc_catalog){0};
}
