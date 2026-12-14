#ifndef PC_NATIVE_H
#define PC_NATIVE_H
#include "../../include/pi_context/config.h"

/* Populate the three native inputs for one ID without starting Pi.
 * This is an offline report, never authorization to load a project resource. */
pc_problem pc_native_choices(const char *id, pc_layers *layers);
bool pc_missing_builtin(const char *id);
#endif
