#ifndef PC_PLATFORM_H
#define PC_PLATFORM_H

#include "../../include/pi_context/root.h"

/* Trusted paths fixed by CMake, never read from project settings. */
extern const char pc_node[];
extern const char pc_cli[];
extern const char pc_bridge[];

typedef enum { PC_ABSENT, PC_DIRECTORY, PC_FILE, PC_INVALID } pc_kind;
/* Paths and arguments belong to the caller. Nothing is retained. */
bool pc_git_valid(const char *directory);
pc_kind pc_inspect(const char *path);
pc_status pc_cwd(char path[PC_PATH]);
int pc_preflight(void);
int pc_error(const char *message);

#endif
