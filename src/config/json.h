#ifndef PC_JSON_H
#define PC_JSON_H

#include "../../include/pi_context/config.h"
#include <yyjson.h>

/* Caller frees *out even on validation failure. Missing files return NULL. */
pc_problem pc_document(const char *dir, const char *name, yyjson_doc **out);
pc_problem pc_project_trusted(const char *agent, yyjson_doc *global, bool *trusted);

/* Check a borrowed object before any member lookup. */
pc_problem pc_json_object(yyjson_val *obj, size_t limit);

#endif
