#ifndef PC_CONFIG_H
#define PC_CONFIG_H

#include <stdbool.h>
#include <stddef.h>

enum { PC_JSON_LIMIT = 1048576, PC_ID_LIMIT = 512 };
typedef struct pc_config pc_config;
typedef enum {
    PC_INHERIT, PC_ENABLED, PC_DISABLED, PC_COMPACT, PC_DEFERRED, PC_FULL, PC_EAGER, PC_LAZY
} pc_value;
typedef enum {
    PC_PERSONAL, PC_PERSONAL_DEFAULT, PC_SHARED, PC_SHARED_DEFAULT,
    PC_NATIVE_PROJECT, PC_GLOBAL, PC_DEFAULT, PC_UNRESOLVED
} pc_layer;
typedef struct { pc_value value; pc_layer layer; } pc_winner;
typedef struct { pc_winner state, exposure, startup; } pc_decision;
typedef struct { pc_value state, exposure, startup; } pc_choice;

typedef struct {
    const pc_config *personal;
    const pc_config *shared;
    /* The caller supplies trusted native facts for this ID only. */
    pc_choice project, global, defaults;
} pc_layers;

typedef enum {
    PC_VALID, PC_BAD_JSON, PC_BAD_VERSION, PC_BAD_FIELD, PC_BAD_ID,
    PC_BAD_CHOICE, PC_DUPLICATE, PC_TOO_LARGE, PC_NO_MEMORY, PC_UNREADABLE
} pc_problem;

/* Input is borrowed. On success the caller owns *out. On failure *out is NULL. */
pc_problem pc_parse(const char *bytes, size_t size, pc_config **out);
void pc_config_free(pc_config *config);
bool pc_has_choices(const pc_config *config);
/* All inputs are borrowed. Use result only on success. */
bool pc_resolve(const pc_layers *layers, const char *id, pc_decision *result);
const char *pc_value_name(pc_value value);
const char *pc_layer_name(pc_layer layer);
const char *pc_problem_name(pc_problem problem);

#endif
