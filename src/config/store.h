#ifndef PC_STORE_H
#define PC_STORE_H
#include "../platform/platform.h"

typedef enum { PC_LOCAL, PC_SHARED_FILE, PC_IGNORE_FILE } pc_destination;
typedef enum { PC_TRACKED, PC_IGNORED, PC_VISIBLE, PC_UNKNOWN } pc_visibility;
typedef struct { const char *data; size_t size; } pc_bytes;
typedef struct pc_lock pc_lock;

/* The store owns the open handles from pc_lock_project through pc_unlock.
 * All paths and file images passed in are borrowed, never retained. */
pc_visibility pc_visibility_of(const char *root);
pc_lock *pc_lock_project(const char *root);
bool pc_unlock(pc_lock *lock);
bool pc_replace(pc_lock *lock, pc_destination destination, pc_bytes bytes);
static inline const char *pc_filename(pc_destination destination)
{
    if (destination == PC_IGNORE_FILE) return ".gitignore";
    return destination == PC_LOCAL ? "context.local.json" : "context.json";
}

typedef enum { PC_DOCUMENT, PC_MENU } pc_input;
int pc_save(const pc_project *project, pc_input input, bool shared);

#endif
