#include "../platform.h"
#include "paths.h"
#include <fcntl.h>
#include <sys/wait.h>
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

pc_status pc_read(const char *path, char *buffer, size_t capacity, size_t *length)
{
    const int fd = open(path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    if (fd < 0) return PC_IO_ERROR;
    struct stat info;
    bool ok = fstat(fd, &info) == 0 && S_ISREG(info.st_mode);
    size_t used = 0;
    while (ok && used < capacity) {
        const ssize_t n = read(fd, buffer + used, capacity - used);
        if (n == 0) break;
        if (n < 0) {
            if (errno == EINTR) continue;
            ok = false;
        } else {
            used += (size_t)n;
        }
    }
    *length = used;
    return close(fd) == 0 && ok ? PC_OK : PC_IO_ERROR;
}

bool pc_git_valid(const char *directory)
{
    const pid_t pid = fork();
    if (pid < 0) {
        return false;
    }
    if (pid == 0) {
        const int sink = open("/dev/null", O_WRONLY);
        if (sink < 0 || dup2(sink, STDOUT_FILENO) < 0 || dup2(sink, STDERR_FILENO) < 0 ||
            chdir(directory) != 0) {
            _exit(1);
        }
        execl(PC_GIT, "git", "rev-parse", "--resolve-git-dir", ".git", (char *)NULL);
        _exit(1);
    }
    int status = 0;
    pid_t waited;
    do {
        waited = waitpid(pid, &status, 0);
    } while (waited < 0 && errno == EINTR);
    return waited == pid && WIFEXITED(status) && WEXITSTATUS(status) == 0;
}

pc_status pc_cwd(char path[PC_PATH])
{
    return getcwd(path, PC_PATH) ? PC_OK : PC_PATH_ERROR;
}
