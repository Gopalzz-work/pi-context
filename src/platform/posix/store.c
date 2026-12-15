#include "../../config/store.h"
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

struct pc_lock { int root, dir, marker; char base[PC_PATH]; };
static const char marker_name[] = ".context.lock";

static bool bound_to(int fd, int parent, const char *name)
{
    struct stat held;
    struct stat named;
    return fstat(fd, &held) == 0 && fstatat(parent, name, &named, AT_SYMLINK_NOFOLLOW) == 0 &&
           held.st_dev == named.st_dev && held.st_ino == named.st_ino;
}

static bool still_bound(const pc_lock *lock)
{
    return bound_to(lock->root, AT_FDCWD, lock->base) && bound_to(lock->dir, lock->root, ".pi");
}

/* O_NOFOLLOW applies to the last component only. Walk each directory. */
static int open_root(char *path, int flags)
{
    if (*path != '/') return -1;
    int dir = open("/", flags);
    char *part = path + 1;
    while (dir >= 0 && *part) {
        char *slash = strchr(part, '/');
        if (slash) *slash = '\0';
        const int next = openat(dir, part, flags);
        if (slash) *slash = '/';
        if (close(dir) != 0) {
            if (next >= 0) (void)close(next);
            return -1;
        }
        dir = next;
        if (!slash) break;
        part = slash + 1;
    }
    return dir;
}

bool pc_unlock(pc_lock *lock)
{
    bool released = true;
    if (lock->marker >= 0) {
        released = bound_to(lock->marker, lock->dir, marker_name) &&
                   unlinkat(lock->dir, marker_name, 0) == 0;
        if (close(lock->marker) != 0) released = false;
    }
    const bool dir = lock->dir < 0 || close(lock->dir) == 0;
    const bool root = lock->root < 0 || close(lock->root) == 0;
    free(lock);
    return released && dir && root;
}

pc_lock *pc_lock_project(const char *root)
{
    const size_t length = strlen(root);
    if (length >= PC_PATH) return NULL;
    pc_lock *lock = calloc(1, sizeof(*lock));
    if (!lock) return NULL;
    const int flags = O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC;
    for (size_t i = 0; i <= length; ++i) lock->base[i] = root[i];
    lock->root = open_root(lock->base, flags);
    lock->dir = -1;
    lock->marker = -1;
    if (lock->root >= 0 && bound_to(lock->root, AT_FDCWD, root) &&
        (mkdirat(lock->root, ".pi", S_IRWXU) == 0 || errno == EEXIST)) {
        lock->dir = openat(lock->root, ".pi", flags);
        /* Match Windows CREATE_NEW even on a checkout shared through WSL. */
        if (lock->dir >= 0 && still_bound(lock)) {
            lock->marker = openat(lock->dir, marker_name, O_WRONLY | O_CREAT | O_EXCL |
                                  O_NOFOLLOW | O_CLOEXEC, S_IRUSR | S_IWUSR);
            if (lock->marker >= 0) return lock;
        }
    }
    (void)pc_unlock(lock);
    return NULL;
}

static bool write_all(int fd, pc_bytes bytes)
{
    size_t pos = 0;
    while (pos < bytes.size) {
        const ssize_t n = write(fd, bytes.data + pos, bytes.size - pos);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) return false;
        pos += (size_t)n;
    }
    return fsync(fd) == 0;
}

bool pc_replace(pc_lock *lock, pc_destination destination, pc_bytes bytes)
{
    if (!still_bound(lock)) return false;
    const int dir = destination == PC_IGNORE_FILE ? lock->root : lock->dir;
    const char *name = pc_filename(destination);
    const char *temp = ".pi-context.tmp";
    struct stat info;
    if (fstatat(dir, name, &info, AT_SYMLINK_NOFOLLOW) == 0) {
        if (!S_ISREG(info.st_mode)) return false;
    } else if (errno != ENOENT) {
        return false;
    }
    const int fd = openat(dir, temp, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, S_IRUSR | S_IWUSR);
    if (fd < 0) return false;
    const bool ready = still_bound(lock) && write_all(fd, bytes);
    const bool ours = bound_to(fd, dir, temp);
    const bool replaced = ready && ours && still_bound(lock) && renameat(dir, temp, dir, name) == 0;
    if (!replaced && ours) (void)unlinkat(dir, temp, 0);
    return close(fd) == 0 && replaced;
}
