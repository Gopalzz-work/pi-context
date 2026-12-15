#include "../../src/config/store.h"
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

int main(void)
{
    char parent[PC_PATH];
    char root[PC_PATH];
    char settings[PC_PATH];
    char moved[PC_PATH];
    if (pc_cwd(parent) != PC_OK || !pc_join(root, parent, "move-XXXXXX") ||
        !mkdtemp(root) || !pc_join(settings, root, ".pi") || !pc_join(moved, root, "moved")) return 1;
    pc_lock *lock = pc_lock_project(root);
    if (!lock) return 2;
    /* A Windows-mounted volume can deny the move while the marker is open. */
    const bool renamed = rename(settings, moved) == 0;
    const bool protected = renamed ? !pc_replace(lock, PC_LOCAL, (pc_bytes){"{}", 2}) :
                                    errno == EACCES || errno == EBUSY || errno == EPERM;
    if (!pc_unlock(lock) || !protected) return 3;
    return rmdir(renamed ? moved : settings) == 0 && rmdir(root) == 0 ? 0 : 4;
}
