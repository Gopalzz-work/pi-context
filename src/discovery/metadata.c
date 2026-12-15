#include "internal.h"
#include "../config/json.h"
#include "../platform/platform.h"
#include <string.h>
#include <stdlib.h>

static const char *string_value(yyjson_val *v)
{
    const char *s = yyjson_get_str(v);
    return s && *s && strlen(s) == yyjson_get_len(v) ? s : NULL;
}

static bool unknown(pc_scan scan)
{
    scan.catalog->incomplete = true;
    return true;
}

static const char *leaf(const char *path)
{
    const char *last = strrchr(path, '/');
    return last ? last + 1 : path;
}

/* Only take simple scalar metadata from frontmatter. Never emit its body. */
static char *scalar(char *value)
{
    value += strspn(value, " \t");
    size_t n = strlen(value);
    while (n && (value[n - 1] == ' ' || value[n - 1] == '\t')) value[--n] = '\0';
    if (n >= 2 && (*value == '"' || *value == '\'') && *value == value[n - 1]) {
        value[n - 1] = '\0';
        ++value;
    }
    return value;
}

static bool skill_header(const char *path, pc_scan scan, const char *fallback, char *text)
{
    const char *name = fallback;
    bool description = false;
    if (strncmp(text, "---\n", 4) != 0 && strncmp(text, "---\r\n", 5) != 0) return true;
    char *line = strchr(text, '\n') + 1;
    while (*line) {
        char *end = line + strcspn(line, "\r\n");
        char *next = end + strspn(end, "\r\n");
        *end = '\0';
        if (strcmp(line, "---") == 0) {
            return !description || pc_add(scan, name, true, path) != NULL;
        }
        if (strncmp(line, "name:", 5) == 0) {
            const char *value = scalar(line + 5);
            if (*value) name = value;
        } else if (strncmp(line, "description:", 12) == 0) {
            const char *value = scalar(line + 12);
            description = *value && *value != '#';
        }
        line = next;
    }
    return unknown(scan);
}

static bool skill_file(pc_scan scan, const char *path, const char *file)
{
    char parent[PC_PATH];
    const size_t n = (size_t)(file - path);
    if (n < 2 || n >= PC_PATH) return false;
    for (size_t i = 0; i < n - 1; ++i) parent[i] = path[i];
    parent[n - 1] = '\0';
    char *text = malloc(PC_JSON_LIMIT + 1);
    if (!text) return false;
    size_t size = 0;
    bool ok = pc_read(path, text, PC_JSON_LIMIT + 1, &size) == PC_OK && size <= PC_JSON_LIMIT;
    if (ok) {
        text[size] = '\0';
        ok = skill_header(path, scan, leaf(parent), text);
    } else {
        ok = unknown(scan);
    }
    free(text);
    return ok;
}

static bool resource_file(pc_scan scan, const char *path)
{
    const char *file = leaf(path);
    const char *dot = strrchr(file, '.');
    if (!dot || dot == file) return true;
    const bool skill = strcmp(scan.kind, "skill") == 0;
    const bool theme = strcmp(scan.kind, "theme") == 0;
    const bool extension = strcmp(scan.kind, "extension") == 0;
    if (extension ? strcmp(dot, ".ts") != 0 && strcmp(dot, ".js") != 0 :
        strcmp(dot, theme ? ".json" : ".md") != 0) return true;
    const size_t length = (size_t)(dot - file);
    if (length > PC_ID_LIMIT) return unknown(scan);
    char stem[PC_ID_LIMIT + 1];
    for (size_t i = 0; i < length; ++i) stem[i] = file[i];
    stem[length] = '\0';
    if (skill) return skill_file(scan, path, file);
    if (theme) {
        yyjson_doc *doc = NULL;
        char dir[PC_PATH];
        const size_t n = (size_t)(file - path);
        if (n < 2 || n >= PC_PATH) return false;
        for (size_t i = 0; i < n - 1; ++i) dir[i] = path[i];
        dir[n - 1] = '\0';
        const pc_problem status = pc_document(dir, file, &doc);
        const char *name = string_value(yyjson_obj_get(yyjson_doc_get_root(doc), "name"));
        const bool ok = status == PC_VALID && name ? pc_add(scan, name, true, path) != NULL : unknown(scan);
        yyjson_doc_free(doc);
        return ok;
    }
    return pc_add(scan, stem, true, path) != NULL;
}

static bool declared(pc_scan scan, const char *dir, yyjson_val *values);

static bool extension_dir(pc_scan scan, const char *path)
{
    yyjson_doc *doc = NULL;
    const pc_problem status = pc_document(path, "package.json", &doc);
    yyjson_val *pi = yyjson_obj_get(yyjson_doc_get_root(doc), "pi");
    yyjson_val *entries = yyjson_obj_get(pi, "extensions");
    if (entries || status != PC_VALID) {
        const bool ok = status == PC_VALID ? declared(scan, path, entries) : unknown(scan);
        yyjson_doc_free(doc);
        return ok;
    }
    yyjson_doc_free(doc);
    char candidate[PC_PATH];
    const char *names[] = {"index.ts", "index.js"};
    for (size_t i = 0; i < 2; ++i) {
        if (!pc_join(candidate, path, names[i])) return false;
        if (pc_inspect(candidate) == PC_FILE) return pc_add(scan, leaf(path), true, candidate) != NULL;
    }
    return true;
}

static bool entry(const char *dir, const char *name, void *context)
{
    if (name[0] == '.') return true;
    const pc_scan scan = *(pc_scan *)context;
    char path[PC_PATH];
    if (!pc_join(path, dir, name)) return false;
    const pc_kind kind = pc_inspect(path);
    if (kind == PC_FILE) return resource_file(scan, path);
    if (kind != PC_DIRECTORY) return unknown(scan);
    if (strcmp(scan.kind, "extension") == 0) return extension_dir(scan, path);
    if (strcmp(scan.kind, "skill") == 0 && strcmp(name, "node_modules") != 0) return pc_scan_dir(scan, path);
    return true;
}

bool pc_scan_dir(pc_scan scan, const char *path)
{
    const pc_kind kind = pc_inspect(path);
    if (kind == PC_ABSENT) return true;
    if (kind != PC_DIRECTORY || scan.depth >= 8) return unknown(scan);
    ++scan.depth;
    return pc_each(path, entry, &scan);
}

/* Resolve only plain local paths. Never follow a link or treat a glob as a filename. */
static bool relative(char path[PC_PATH], const char *dir, const char *value)
{
    if (!value || strpbrk(value, "*?[]{}!\\:") || value[0] == '/' || value[0] == '~') return false;
    while (strncmp(value, "./", 2) == 0) value += 2;
    if (!*value || !pc_join(path, dir, value)) return false;
    char *part = path + strlen(path) - strlen(value);
    for (;;) {
        char *slash = strchr(part, '/');
        if (slash) *slash = '\0';
        if (!*part || strcmp(part, ".") == 0 || strcmp(part, "..") == 0) return false;
        if (!slash) return true;
        if (pc_inspect(path) != PC_DIRECTORY) return false;
        *slash = '/';
        part = slash + 1;
    }
}

static bool declared(pc_scan scan, const char *dir, yyjson_val *values)
{
    if (!values) return true;
    if (!yyjson_is_arr(values) || scan.depth >= 8) return unknown(scan);
    ++scan.depth;
    yyjson_arr_iter iter = yyjson_arr_iter_with(values);
    yyjson_val *v = NULL;
    while ((v = yyjson_arr_iter_next(&iter)) != NULL) {
        char path[PC_PATH];
        if (!relative(path, dir, string_value(v))) {
            scan.catalog->incomplete = true;
            continue;
        }
        const pc_kind kind = pc_inspect(path);
        pc_scan specific = scan;
        const char *sub = path + strlen(dir);
        if (*sub == '/') ++sub;
        const char *end = kind == PC_DIRECTORY ? path + strlen(path) : strrchr(path, '/');
        char source[PC_ID_LIMIT + 1];
        if (end && end > sub) {
            const size_t n = (size_t)(end - sub);
            char folder[PC_ID_LIMIT + 1];
            if (n > PC_ID_LIMIT) return false;
            for (size_t i = 0; i < n; ++i) folder[i] = sub[i];
            folder[n] = '\0';
            char conventional[32];
            if (!pc_concat(conventional, sizeof(conventional), (const char *[]){scan.kind, "s", NULL})) return false;
            if (strcmp(folder, conventional) != 0) {
                const char *parts[] = {scan.source, "/dir/", folder, NULL};
                if (!pc_concat(source, sizeof(source), parts)) return false;
                specific.source = source;
            }
        }
        if (kind == PC_FILE) {
            if (!resource_file(specific, path)) return false;
        } else if (kind == PC_DIRECTORY) {
            if (!pc_scan_dir(specific, path)) return false;
        } else {
            scan.catalog->incomplete = true;
        }
    }
    return true;
}

static bool resources(pc_scan scan, const char *dir, yyjson_val *settings, bool conventional)
{
    const char *const kinds[] = {"extension", "skill", "prompt", "theme"};
    const char *const folders[] = {"extensions", "skills", "prompts", "themes"};
    for (size_t i = 0; i < sizeof(kinds) / sizeof(kinds[0]); ++i) {
        scan.kind = kinds[i];
        char path[PC_PATH];
        if (conventional && (!pc_join(path, dir, folders[i]) || !pc_scan_dir(scan, path))) return false;
        if (!declared(scan, dir, yyjson_obj_get(settings, folders[i]))) return false;
    }
    return true;
}

static bool package(pc_scan scan, const char *dir, const char *spec)
{
    char path[PC_PATH];
    scan.kind = "package";
    if (!spec) return unknown(scan);
    const bool npm = strncmp(spec, "npm:", 4) == 0;
    const bool git = strncmp(spec, "git:", 4) == 0;
    if (npm || git) {
        const char *value = spec + 4;
        if (git && strncmp(value, "https://", 8) == 0) value += 8;
        if (!*value || strpbrk(value, ":?#")) return unknown(scan);
        const char *version = strchr(value + 1, '@');
        const size_t length = version ? (size_t)(version - value) : strlen(value);
        if (length > PC_ID_LIMIT || (git && !memchr(value, '/', length))) return unknown(scan);
        char name[PC_ID_LIMIT + 1];
        for (size_t i = 0; i < length; ++i) name[i] = value[i];
        name[length] = '\0';
        if (git && length > 4 && strcmp(name + length - 4, ".git") == 0) name[length - 4] = '\0';
        char local[PC_PATH];
        if (!pc_join(local, dir, npm ? "npm" : "git") || pc_inspect(local) == PC_INVALID) return unknown(scan);
        if (npm && (!pc_join(local, dir, "npm/node_modules") || pc_inspect(local) == PC_INVALID)) return unknown(scan);
        if (!relative(path, local, name)) return unknown(scan);
    } else if (!relative(path, dir, spec)) {
        return unknown(scan);
    }
    if (pc_inspect(path) != PC_DIRECTORY) return pc_add(scan, leaf(path), false, NULL) != NULL;
    yyjson_doc *doc = NULL;
    const pc_problem status = pc_document(path, "package.json", &doc);
    yyjson_val *root = yyjson_doc_get_root(doc);
    const char *name = string_value(yyjson_obj_get(root, "name"));
    yyjson_val *pi = yyjson_obj_get(root, "pi");
    if (!name) name = leaf(path);
    pc_resource *parent = pc_add(scan, name, true, path);
    char source[PC_ID_LIMIT + 1];
    const char *parts[] = {scan.source, "/pkg/", name, NULL};
    bool ok = parent && pc_concat(source, sizeof(source), parts);
    if (ok) {
        scan.source = source;
        scan.parent = parent->id;
        ok = status == PC_VALID ? resources(scan, path, pi, !pi) : unknown(scan);
    }
    yyjson_doc_free(doc);
    return ok;
}

bool pc_scan_settings(pc_scan scan, const char *dir, yyjson_val *settings)
{
    if (!resources(scan, dir, settings, true)) return false;
    yyjson_val *packages = yyjson_obj_get(settings, "packages");
    if (!packages) return true;
    if (!yyjson_is_arr(packages)) return unknown(scan);
    yyjson_arr_iter iter = yyjson_arr_iter_with(packages);
    yyjson_val *v = NULL;
    while ((v = yyjson_arr_iter_next(&iter)) != NULL) {
        const char *spec = string_value(yyjson_is_obj(v) ? yyjson_obj_get(v, "source") : v);
        if (!package(scan, dir, spec)) return false;
    }
    return true;
}

bool pc_scan_servers(pc_scan scan, const char *dir)
{
    yyjson_doc *doc = NULL;
    bool ok = pc_document(dir, "mcp.json", &doc) == PC_VALID;
    yyjson_val *servers = yyjson_obj_get(yyjson_doc_get_root(doc), "mcpServers");
    scan.kind = "server";
    if (ok && servers) {
        ok = pc_json_object(servers, PC_RESOURCE_LIMIT) == PC_VALID;
        yyjson_obj_iter iter = yyjson_obj_iter_with(servers);
        yyjson_val *key = NULL;
        while (ok && (key = yyjson_obj_iter_next(&iter)) != NULL) {
            const char *name = string_value(key);
            yyjson_val *server = yyjson_obj_iter_get_val(key);
            if (!name || pc_json_object(server, 128) != PC_VALID) {
                ok = false;
                break;
            }
            const bool override = strcmp(scan.source, "project") == 0 &&
                !yyjson_obj_get(server, "command") && !yyjson_obj_get(server, "url");
            pc_resource *item = NULL;
            if (override) {
                char id[PC_ID_LIMIT + 1];
                if (!pc_concat(id, sizeof(id), (const char *[]){"server:global:", name, NULL})) {
                    ok = false;
                    break;
                }
                for (size_t i = 0; i < scan.catalog->count; ++i) {
                    if (strcmp(scan.catalog->items[i].id, id) == 0) item = &scan.catalog->items[i];
                }
            } else {
                item = pc_add(scan, name, true, NULL);
            }
            if (!item) ok = false;
            else if (yyjson_is_bool(yyjson_obj_get(server, "enabled"))) {
                item->native = yyjson_get_bool(yyjson_obj_get(server, "enabled")) ? PC_ENABLED : PC_DISABLED;
            }
        }
    }
    yyjson_doc_free(doc);
    return ok;
}
