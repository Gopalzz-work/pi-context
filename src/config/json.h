#ifndef PC_JSON_H
#define PC_JSON_H

#include "../../include/pi_context/config.h"
#include <yyjson.h>

/* Check a borrowed object before any member lookup. */
pc_problem pc_json_object(yyjson_val *obj, size_t limit);

#endif
