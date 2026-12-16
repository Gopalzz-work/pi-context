#include "internal.h"
#include "json.h"
#include <stdlib.h>
#include <string.h>

enum { RULE_LIMIT = 1024, CATEGORY_LIMIT = 7 };
struct pc_config {
    yyjson_doc *doc;
    size_t count;
    pc_location location;
    pc_rule rules[RULE_LIMIT + CATEGORY_LIMIT];
};

const char *pc_problem_name(pc_problem problem)
{
    const char *const names[] = {"valid", "malformed JSON", "expected version 1", "unknown field",
        "invalid resource ID", "invalid or conflicting choice", "duplicate key", "size limit exceeded",
        "insufficient memory", "file read failed"};
    return names[problem];
}

static const char *text(yyjson_val *value)
{
    const char *s = yyjson_get_str(value);
    return s && strlen(s) == yyjson_get_len(value) ? s : NULL;
}

/* Iterate before lookup. yyjson retains duplicate members, including escaped spellings. */
pc_problem pc_json_object(yyjson_val *obj, size_t limit)
{
    if (!yyjson_is_obj(obj)) return PC_BAD_FIELD;
    if (yyjson_obj_size(obj) > limit) return PC_TOO_LARGE;
    yyjson_obj_iter iter = yyjson_obj_iter_with(obj);
    yyjson_val *key = NULL;
    while ((key = yyjson_obj_iter_next(&iter)) != NULL) {
        const char *name = text(key);
        if (!name) return PC_BAD_FIELD;
        if (yyjson_obj_get(obj, name) != yyjson_obj_iter_get_val(key)) return PC_DUPLICATE;
    }
    return PC_VALID;
}

static bool read_value(yyjson_val *entry, pc_value low, pc_value *out, pc_value high)
{
    const char *value = text(entry);
    if (!value) return false;
    if (strcmp(value, "inherit") == 0) return true;
    for (pc_value i = low; i <= high; ++i) {
        if (strcmp(value, pc_value_name(i)) == 0) {
            *out = i;
            return true;
        }
    }
    return false;
}

static pc_problem choice(yyjson_val *obj, pc_rule *rule)
{
    const pc_problem status = pc_json_object(obj, 3);
    if (status != PC_VALID) return status;
    if (!yyjson_obj_size(obj)) return PC_BAD_CHOICE;
    const bool server = strncmp(rule->key, "server", 6) == 0;
    const bool tool = strncmp(rule->key, "tool", 4) == 0;
    pc_choice *out = &rule->choice;
    yyjson_obj_iter iter = yyjson_obj_iter_with(obj);
    yyjson_val *key = NULL;
    while ((key = yyjson_obj_iter_next(&iter)) != NULL) {
        yyjson_val *v = yyjson_obj_iter_get_val(key);
        if (yyjson_equals_str(key, "state")) {
            if (!read_value(v, PC_ENABLED, &out->state, PC_DISABLED)) return PC_BAD_CHOICE;
        } else if (yyjson_equals_str(key, "exposure")) {
            if (!(tool || server) || !read_value(v, PC_COMPACT, &out->exposure, PC_FULL)) return PC_BAD_CHOICE;
        } else if (yyjson_equals_str(key, "startup")) {
            if (!server || !read_value(v, PC_EAGER, &out->startup, PC_LAZY)) return PC_BAD_CHOICE;
        } else {
            return PC_BAD_FIELD;
        }
    }
    return out->state == PC_DISABLED && (out->exposure != PC_INHERIT || out->startup != PC_INHERIT)
        ? PC_BAD_CHOICE : PC_VALID;
}

static pc_problem group(pc_config *config, yyjson_val *obj, bool category)
{
    const pc_problem status = pc_json_object(obj, category ? CATEGORY_LIMIT : RULE_LIMIT);
    if (status != PC_VALID) return status;
    yyjson_obj_iter iter = yyjson_obj_iter_with(obj);
    yyjson_val *key = NULL;
    config->location = (pc_location){category, 0};
    while ((key = yyjson_obj_iter_next(&iter)) != NULL) {
        ++config->location.number;
        pc_rule *rule = &config->rules[config->count++];
        rule->key = text(key);
        if (!pc_valid_id(rule->key) || category != (strchr(rule->key, ':') == NULL)) return PC_BAD_ID;
        const pc_problem error = choice(yyjson_obj_iter_get_val(key), rule);
        if (error != PC_VALID) return error;
    }
    config->location.number = 0;
    return PC_VALID;
}

static pc_problem validate(pc_config *config)
{
    yyjson_val *root = yyjson_doc_get_root(config->doc);
    const pc_problem status = pc_json_object(root, 3);
    if (status != PC_VALID) return status;
    yyjson_val *version = yyjson_obj_get(root, "version");
    if (!yyjson_is_num(version) || yyjson_get_num(version) != 1.0) return PC_BAD_VERSION;
    yyjson_obj_iter iter = yyjson_obj_iter_with(root);
    yyjson_val *key = NULL;
    while ((key = yyjson_obj_iter_next(&iter)) != NULL) {
        if (yyjson_equals_str(key, "version")) continue;
        const bool category = yyjson_equals_str(key, "defaults");
        if (!category && !yyjson_equals_str(key, "resources")) return PC_BAD_FIELD;
        const pc_problem error = group(config, yyjson_obj_iter_get_val(key), category);
        if (error != PC_VALID) return error;
    }
    return PC_VALID;
}

void pc_config_free(pc_config *config)
{
    if (config) {
        yyjson_doc_free(config->doc);
        free(config);
    }
}

pc_problem pc_parse(const char *bytes, size_t size, pc_config **out)
{
    pc_location location = {0};
    return pc_parse_detail(bytes, size, out, &location);
}

pc_problem pc_parse_detail(const char *bytes, size_t size, pc_config **out, pc_location *location)
{
    *location = (pc_location){0};
    if (!out) return PC_BAD_JSON;
    *out = NULL;
    if (!bytes || !size) return PC_BAD_JSON;
    if (size > PC_JSON_LIMIT) return PC_TOO_LARGE;
    pc_config *config = calloc(1, sizeof(*config));
    if (!config) return PC_NO_MEMORY;
    config->doc = yyjson_read(bytes, size, YYJSON_READ_NOFLAG);
    const pc_problem status = config->doc ? validate(config) : PC_BAD_JSON;
    if (status != PC_VALID) {
        *location = config->location;
        pc_config_free(config);
        return status;
    }
    *out = config;
    return PC_VALID;
}

static yyjson_mut_val *child_object(yyjson_mut_doc *doc, yyjson_mut_val *parent, const char *key)
{
    yyjson_mut_val *node = yyjson_mut_obj_get(parent, key);
    return node ? node : yyjson_mut_obj_add_obj(doc, parent, key);
}

static bool apply_change(yyjson_mut_doc *doc, const pc_change *change)
{
    const char *id = change->id;
    const char *value = change->action;
    const char *field = "state";
    const bool server = strncmp(id, "server:", 7) == 0 || strcmp(id, "server") == 0;
    const bool mcp = server || (strncmp(id, "tool:", 5) == 0 && strstr(id, "/server/"));
    if (mcp && (strcmp(value, "compact") == 0 || strcmp(value, "deferred") == 0 ||
                strcmp(value, "full") == 0 || strcmp(value, "reset-exposure") == 0)) {
        field = "exposure";
    } else if (server && (strcmp(value, "eager") == 0 || strcmp(value, "reset-startup") == 0)) {
        field = "startup";
    } else if (strcmp(value, "inherit") != 0 && strcmp(value, "enabled") != 0 && strcmp(value, "disabled") != 0) {
        return false;
    }
    if (strncmp(value, "reset-", 6) == 0) value = "inherit";
    const char *group_name = strchr(id, ':') ? "resources" : "defaults";
    yyjson_mut_val *root = yyjson_mut_doc_get_root(doc);
    yyjson_mut_val *group_obj = child_object(doc, root, group_name);
    yyjson_mut_val *rule = group_obj ? child_object(doc, group_obj, id) : NULL;
    if (!rule) return false;
    if (strcmp(value, "disabled") == 0) {
        (void)yyjson_mut_obj_remove_key(rule, "exposure");
        (void)yyjson_mut_obj_remove_key(rule, "startup");
    }
    (void)yyjson_mut_obj_remove_key(rule, field);
    return yyjson_mut_obj_add_str(doc, rule, field, value);
}

char *pc_changed(const pc_config *config, const pc_change *changes, size_t count, size_t *size)
{
    if (!config || !changes || !count) return NULL;
    yyjson_mut_doc *copy = yyjson_doc_mut_copy(config->doc, NULL);
    if (!copy) return NULL;
    for (size_t i = 0; i < count; ++i) {
        if (!pc_valid_id(changes[i].id) || strcmp(changes[i].id, "extension:builtin:pi-context") == 0 ||
            !apply_change(copy, &changes[i])) {
            yyjson_mut_doc_free(copy);
            return NULL;
        }
    }
    char *out = yyjson_mut_write(copy, YYJSON_WRITE_PRETTY, size);
    yyjson_mut_doc_free(copy);
    return out;
}

const pc_rule *pc_rule_at(const pc_config *config, size_t index)
{
    return config && index < config->count ? &config->rules[index] : NULL;
}

pc_choice pc_lookup(const pc_config *config, const char *id, bool category)
{
    const size_t n = category ? strcspn(id, ":") : strlen(id);
    for (size_t i = 0; config && i < config->count; ++i) {
        const pc_rule *rule = &config->rules[i];
        if (strlen(rule->key) == n && strncmp(rule->key, id, n) == 0) return rule->choice;
    }
    return (pc_choice){0};
}
