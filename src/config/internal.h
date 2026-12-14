#ifndef PC_CONFIG_INTERNAL_H
#define PC_CONFIG_INTERNAL_H
#include "../../include/pi_context/config.h"

typedef struct { const char *key; pc_choice choice; } pc_rule;
typedef struct { bool category; size_t number; } pc_location;
pc_problem pc_parse_detail(const char *bytes, size_t size, pc_config **out, pc_location *location);
/* Borrowed until config is freed. NULL ends iteration. */
const pc_rule *pc_rule_at(const pc_config *config, size_t index);
bool pc_valid_id(const char *id);
pc_choice pc_lookup(const pc_config *config, const char *id, bool category);
#endif
