#ifndef PC_CONFIG_INTERNAL_H
#define PC_CONFIG_INTERNAL_H
#include "../../include/pi_context/config.h"

typedef struct { const char *key; pc_choice choice; } pc_rule;
typedef struct { bool category; size_t number; } pc_location;
pc_problem pc_parse_detail(const char *bytes, size_t size, pc_config **out, pc_location *location);
/* Borrowed until config is freed. NULL ends iteration. */
const pc_rule *pc_rule_at(const pc_config *config, size_t index);
typedef struct {
    char id[PC_ID_LIMIT + 1];
    char action[32];
} pc_change;
/* Borrowed inputs. The caller frees the returned JSON. */
char *pc_changed(const pc_config *config, const pc_change *changes, size_t count, size_t *size);
int pc_check_saved_themes(const pc_layers *layers);
bool pc_valid_id(const char *id);
pc_choice pc_lookup(const pc_config *config, const char *id, bool category);
#endif
