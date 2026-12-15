#include "../platform.h"
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <unistd.h>

bool pc_each(const char *dir, pc_visit visit, void *context)
{
    const int fd = open(dir, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_DIRECTORY);
    if (fd < 0) return false;
    DIR *stream = fdopendir(fd);
    if (!stream) {
        (void)close(fd);
        return false;
    }
    bool ok = true;
    while (ok) {
        errno = 0;
        const struct dirent *entry = readdir(stream);
        if (!entry) {
            ok = errno == 0;
            break;
        }
        ok = visit(dir, entry->d_name, context);
    }
    return closedir(stream) == 0 && ok;
}
