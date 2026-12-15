#include "native.h"
#include "../platform/platform.h"
#include <stdlib.h>
#include <string.h>
#include "json.h"

pc_problem pc_document(const char *dir, const char *name, yyjson_doc **out)
{
    char path[PC_PATH];
    *out = NULL;
    if (!pc_join(path, dir, name)) return PC_UNREADABLE;
    const pc_kind kind = pc_inspect(path);
    if (kind == PC_ABSENT) return PC_VALID;
    if (kind != PC_FILE) return PC_UNREADABLE;
    char *bytes = malloc(PC_JSON_LIMIT + 1);
    if (!bytes) return PC_NO_MEMORY;
    size_t n = 0;
    const pc_status status = pc_read(path, bytes, PC_JSON_LIMIT + 1, &n);
    if (status == PC_OK && n <= PC_JSON_LIMIT) {
        const size_t bom = n >= 3 && memcmp(bytes, "\xef\xbb\xbf", 3) == 0 ? 3 : 0;
        *out = yyjson_read(bytes + bom, n - bom, YYJSON_READ_NOFLAG);
    }
    free(bytes);
    if (status != PC_OK || n > PC_JSON_LIMIT) return PC_UNREADABLE;
    if (!*out) return PC_BAD_JSON;
    return pc_json_object(yyjson_doc_get_root(*out), 4096);
}

static pc_value builtin_default(const char *name)
{
    const char *const active[] = {"read", "bash", "edit", "write"};
    const char *const inactive[] = {"grep", "find", "ls", "powershell"};
    for (size_t i = 0; i < sizeof(active) / sizeof(active[0]); ++i) {
        if (strcmp(active[i], name) == 0) return PC_ENABLED;
    }
    for (size_t i = 0; i < sizeof(inactive) / sizeof(inactive[0]); ++i) {
        if (strcmp(inactive[i], name) == 0) return PC_DISABLED;
    }
    return PC_INHERIT;
}

bool pc_missing_builtin(const char *id)
{
    const char prefix[] = "tool:builtin:";
    return strncmp(id, prefix, sizeof(prefix) - 1) == 0 &&
           builtin_default(id + sizeof(prefix) - 1) == PC_INHERIT;
}

/* Pi selects plain names first. A -name modifier removes just one copy. */
typedef struct {
    yyjson_val *entries;
    size_t plain, matches;
    bool modifies;
} selection;

static pc_problem tools(yyjson_doc *settings, const char *name, selection *list)
{
    list->entries = yyjson_obj_get(yyjson_doc_get_root(settings), "defaultTools");
    if (!list->entries) return PC_VALID;
    if (!yyjson_is_arr(list->entries)) return PC_BAD_FIELD;
    yyjson_arr_iter iter = yyjson_arr_iter_with(list->entries);
    yyjson_val *entry = NULL;
    while ((entry = yyjson_arr_iter_next(&iter)) != NULL) {
        const char *s = yyjson_get_str(entry);
        if (!s || strlen(s) != yyjson_get_len(entry)) return PC_BAD_FIELD;
        if (*s == '+' || *s == '-') {
            if (strcmp(s + 1, name) == 0) list->modifies = true;
        } else {
            ++list->plain;
            if (strcmp(s, name) == 0) ++list->matches;
        }
    }
    return PC_VALID;
}

static size_t apply_modifiers(const selection *list, size_t inherited, const char *name)
{
    size_t copies = list->plain ? list->matches : inherited;
    if (!list->modifies) return copies;
    yyjson_arr_iter iter = yyjson_arr_iter_with(list->entries);
    yyjson_val *entry = NULL;
    while ((entry = yyjson_arr_iter_next(&iter)) != NULL) {
        const char *s = yyjson_get_str(entry);
        if (!s || !*s || strcmp(s + 1, name) != 0) continue;
        if (*s == '+' && !copies) ++copies;
        if (*s == '-' && copies) --copies;
    }
    return copies;
}

static pc_problem saved_trust(yyjson_doc *store, bool *trusted)
{
    if (!store) return PC_VALID;
    pc_trust_path cwd;
    if (pc_canonical_cwd(cwd.path) != PC_OK) return PC_UNREADABLE;
    size_t nearest = 0;
    yyjson_obj_iter iter = yyjson_obj_iter_with(yyjson_doc_get_root(store));
    yyjson_val *key = NULL;
    while ((key = yyjson_obj_iter_next(&iter)) != NULL) {
        yyjson_val *value = yyjson_obj_iter_get_val(key);
        if (yyjson_is_null(value)) continue;
        const char *path = yyjson_get_str(key);
        if (!path || strlen(path) != yyjson_get_len(key) || !yyjson_is_bool(value)) return PC_BAD_FIELD;
        const size_t rank = pc_ancestor_rank(path, &cwd);
        if (rank == PC_PATH) return PC_BAD_FIELD;
        if (rank > nearest) {
            *trusted = yyjson_get_bool(value);
            nearest = rank;
        }
    }
    return PC_VALID;
}

/* Read only the launch directory's native file. The context root is not a trust grant. */
pc_problem pc_project_trusted(const char *agent, yyjson_doc *global, bool *trusted)
{
    yyjson_val *policy = yyjson_obj_get(yyjson_doc_get_root(global), "defaultProjectTrust");
    *trusted = yyjson_equals_str(policy, "always");
    yyjson_doc *store = NULL;
    pc_problem status = pc_document(agent, "trust.json", &store);
    if (status == PC_VALID) status = saved_trust(store, trusted);
    yyjson_doc_free(store);
    return status;
}

static pc_problem project_settings(const char *agent, yyjson_doc *global, yyjson_doc **project)
{
    bool trusted = false;
    const pc_problem status = pc_project_trusted(agent, global, &trusted);
    if (status != PC_VALID || !trusted) return status;
    char cwd[PC_PATH];
    char dir[PC_PATH];
    if (pc_cwd(cwd) != PC_OK || !pc_join(dir, cwd, ".pi")) return PC_UNREADABLE;
    const pc_kind kind = pc_inspect(dir);
    if (kind == PC_ABSENT) return PC_VALID;
    if (kind != PC_DIRECTORY) return PC_UNREADABLE;
    return pc_document(dir, "settings.json", project);
}

static pc_problem apply_tools(pc_layers *layers, const char *name, yyjson_doc *global, yyjson_doc *project)
{
    selection base = {0};
    selection local = {0};
    pc_problem status = tools(global, name, &base);
    if (status == PC_VALID) status = tools(project, name, &local);
    if (status != PC_VALID) return status;
    /* A project list of only modifiers (including []) appends to a global array.
     * An empty merged array selects nothing. A nonempty modifier list starts
     * with Pi defaults if neither layer supplied a plain tool name. */
    const bool empty_base = base.entries && !yyjson_arr_size(base.entries);
    const bool empty_local = local.entries && !yyjson_arr_size(local.entries);
    size_t copies = layers->defaults.state == PC_ENABLED ? 1U : 0U;
    if (empty_base && (!local.entries || empty_local)) {
        layers->global.state = PC_DISABLED;
    } else if (base.plain || base.modifies) {
        copies = apply_modifiers(&base, copies, name);
        layers->global.state = copies ? PC_ENABLED : PC_DISABLED;
    }
    if (empty_local && !base.entries) {
        layers->project.state = PC_DISABLED;
    } else if (local.plain || local.modifies) {
        layers->project.state = apply_modifiers(&local, copies, name) ? PC_ENABLED : PC_DISABLED;
    }
    return PC_VALID;
}

pc_problem pc_native_choices(const char *id, pc_layers *layers)
{
    const char prefix[] = "tool:builtin:";
    if (strncmp(id, prefix, sizeof(prefix) - 1) != 0) return PC_VALID;
    const char *name = id + sizeof(prefix) - 1;
    layers->defaults.state = builtin_default(name);
    if (layers->defaults.state == PC_INHERIT) return PC_VALID;
    char agent[PC_PATH];
    if (pc_agent_dir(agent) != PC_OK) return PC_UNREADABLE;
    yyjson_doc *global = NULL;
    pc_problem status = pc_document(agent, "settings.json", &global);
    yyjson_doc *project = NULL;
    if (status == PC_VALID) status = project_settings(agent, global, &project);
    if (status == PC_VALID) status = apply_tools(layers, name, global, project);
    yyjson_doc_free(project);
    yyjson_doc_free(global);
    return status;
}
