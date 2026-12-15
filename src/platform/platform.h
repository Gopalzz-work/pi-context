#ifndef PC_PLATFORM_H
#define PC_PLATFORM_H

#include "../../include/pi_context/root.h"
#include <stddef.h>

/* Trusted paths fixed by CMake, never read from project settings. */
extern const char pc_node[];
extern const char pc_cli[];
extern const char pc_bridge[];

typedef enum { PC_ABSENT, PC_DIRECTORY, PC_FILE, PC_INVALID } pc_kind;
/* Paths and arguments belong to the caller. Nothing is retained. */
bool pc_git_valid(const char *directory);
pc_kind pc_inspect(const char *path);
/* Names are borrowed only during the callback. False aborts the walk. */
typedef bool (*pc_visit)(const char *dir, const char *name, void *context);
bool pc_each(const char *dir, pc_visit visit, void *context);
pc_status pc_cwd(char path[PC_PATH]);
bool pc_parent(char *path);
pc_status pc_home(char path[PC_PATH]);
pc_status pc_agent_dir(char path[PC_PATH]);
typedef struct { char path[PC_PATH]; } pc_trust_path;
pc_status pc_canonical_cwd(char path[PC_PATH]);
/* Return the matching ancestor length, zero for no match, PC_PATH on error. */
size_t pc_ancestor_rank(const char *key, const pc_trust_path *directory);
enum { PC_START_NATIVE = -1, PC_START_MANAGED = -2 };
/* Negative results select the startup adapter. Other values are final CLI exit codes. */
int pc_dispatch(int argc, const char *command, const char *target);
pc_status pc_read(const char *path, char *buffer, size_t capacity, size_t *length);
bool pc_join(char out[PC_PATH], const char *directory, const char *child);
int pc_error(const char *message);

#endif
