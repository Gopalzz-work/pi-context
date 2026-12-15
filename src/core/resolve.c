#include "../config/internal.h"
#include <string.h>

static bool category(const char *id)
{
    const char *const kinds[] = {"package", "extension", "server", "tool", "skill", "prompt", "theme"};
    const size_t length = strcspn(id, ":");
    for (size_t i = 0; i < sizeof(kinds) / sizeof(kinds[0]); ++i) {
        if (strlen(kinds[i]) == length && strncmp(kinds[i], id, length) == 0) {
            return true;
        }
    }
    return false;
}

bool pc_valid_id(const char *id)
{
    if (!id || !category(id) || strlen(id) > PC_ID_LIMIT) {
        return false;
    }
    const char *part = id;
    size_t separators = 0;
    for (const char *p = id; ; ++p) {
        if (*p == ':' || *p == '/' || !*p) {
            const size_t n = (size_t)(p - part);
            if (!n || (n == 1 && *part == '.') || (n == 2 && strncmp(part, "..", 2) == 0)) {
                return false;
            }
            if (!*p) {
                return separators == 0 || separators == 2;
            }
            if (*p == ':') {
                ++separators;
            }
            part = p + 1;
        } else if (!strchr("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._@-+%", *p)) {
            return false;
        }
    }
}

const char *pc_value_name(pc_value value)
{
    const char *const names[] = {"inherit", "enabled", "disabled", "compact", "deferred", "full", "eager", "lazy"};
    return names[value];
}

const char *pc_layer_name(pc_layer layer)
{
    const char *const names[] = {"personal", "personal default", "shared", "shared default",
                                 "native project", "global", "Pi default", "native unresolved"};
    return names[layer];
}

static void consider(pc_winner *winner, pc_value value, pc_layer layer)
{
    if (winner->value == PC_INHERIT && value != PC_INHERIT) {
        winner->value = value;
        winner->layer = layer;
    }
}

bool pc_resolve(const pc_layers *layers, const char *id, pc_decision *result)
{
    if (!layers || !result || !pc_valid_id(id) || !strchr(id, ':')) {
        return false;
    }
    const pc_choice choices[] = {
        pc_lookup(layers->personal, id, false), pc_lookup(layers->personal, id, true),
        pc_lookup(layers->shared, id, false), pc_lookup(layers->shared, id, true),
        layers->project, layers->global, layers->defaults,
    };
    const pc_winner inherited = {PC_INHERIT, PC_UNRESOLVED};
    *result = (pc_decision){inherited, inherited, inherited};
    for (pc_layer layer = PC_PERSONAL; layer <= PC_DEFAULT; ++layer) {
        consider(&result->state, choices[layer].state, layer);
        consider(&result->exposure, choices[layer].exposure, layer);
        consider(&result->startup, choices[layer].startup, layer);
    }
    return true;
}
