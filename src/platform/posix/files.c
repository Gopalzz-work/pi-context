#include "platform/platform.h"
#include <errno.h>
#include <sys/stat.h>
#include <unistd.h>

pc_kind pc_inspect(const char *path)
{
    struct stat info;
    if (lstat(path, &info) != 0) {
        return errno == ENOENT ? PC_ABSENT : PC_INVALID;
    }
    if (S_ISDIR(info.st_mode)) {
        return PC_DIRECTORY;
    }
    return S_ISREG(info.st_mode) ? PC_FILE : PC_INVALID;
}

pc_status pc_cwd(char path[PC_PATH])
{
    return getcwd(path, PC_PATH) ? PC_OK : PC_PATH_ERROR;
}
