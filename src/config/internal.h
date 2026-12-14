#ifndef PC_CONFIG_INTERNAL_H
#define PC_CONFIG_INTERNAL_H
#include "../../include/pi_context/config.h"

typedef struct { const char *key; pc_choice choice; } pc_rule;
bool pc_valid_id(const char *id);
pc_choice pc_lookup(const pc_config *config, const char *id, bool category);
#endif
