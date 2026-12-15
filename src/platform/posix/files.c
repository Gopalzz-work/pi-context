#include "../platform.h"
#include "../../config/store.h"
#include "paths.h"
#include <fcntl.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <errno.h>
#include <sys/stat.h>
#include <unistd.h>

/* POSIX environ is a null-terminated vector of NAME=VALUE entries.
 * The launcher is single-threaded and never mutates the inherited vector. */
extern char **environ;

static const char *environment(const char *name)
{
    const size_t n = strlen(name);
    for (char *const *entry = environ; entry && *entry; ++entry) {
        if (strncmp(*entry, name, n) == 0 && (*entry)[n] == '=') return *entry + n + 1;
    }
    return NULL;
}

pc_status pc_home(char path[PC_PATH])
{
    const char *home = environment("HOME");
    if (!home || !*home || strlen(home) >= PC_PATH) return PC_PATH_ERROR;
    for (size_t i = 0; i < PC_PATH; ++i) {
        path[i] = home[i];
        if (!path[i]) return PC_OK;
    }
    return PC_PATH_ERROR;
}

pc_status pc_agent_dir(char path[PC_PATH])
{
    const char *dir = environment("PI_CODING_AGENT_DIR");
    if (dir && *dir && *dir != '~') {
        const size_t n = strlen(dir);
        if (n >= PC_PATH) return PC_PATH_ERROR;
        for (size_t i = 0; i <= n; ++i) path[i] = dir[i];
        return PC_OK;
    }
    const char *home = environment("HOME");
    if (!home || !*home || (dir && *dir && dir[1] != '/')) return PC_PATH_ERROR;
    return pc_join(path, home, dir && *dir ? dir + 2 : ".pi/agent") ? PC_OK : PC_PATH_ERROR;
}

pc_status pc_canonical_cwd(char path[PC_PATH])
{
    return pc_cwd(path);
}

size_t pc_ancestor_rank(const char *key, const pc_trust_path *directory)
{
    const char *cwd = directory->path;
    /* Resolve saved keys lexically like node:path.resolve, without following links. */
    char path[PC_PATH] = "/";
    size_t n = 1;
    if (*key != '/') {
        n = strlen(cwd);
        for (size_t i = 0; i < n; ++i) path[i] = cwd[i];
    }
    while (*key) {
        key += strspn(key, "/");
        const size_t len = strcspn(key, "/");
        if (len == 0) break;
        if (len == 2 && key[0] == '.' && key[1] == '.') {
            while (n > 1 && path[n - 1] != '/') --n;
            if (n > 1) --n;
        } else if (!(len == 1 && key[0] == '.')) {
            if (n >= PC_PATH - 1 || len >= PC_PATH - n - 1) return PC_PATH;
            if (n > 1) path[n++] = '/';
            for (size_t i = 0; i < len; ++i) path[n++] = key[i];
        }
        key += len;
    }
    if (strncmp(path, cwd, n) != 0) return 0;
    return n == 1 || cwd[n] == '\0' || cwd[n] == '/' ? n : 0;
}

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

static int git_status(const char *directory, char *const args[])
{
    const pid_t pid = fork();
    if (pid < 0) {
        return -1;
    }
    if (pid == 0) {
        const int sink = open("/dev/null", O_WRONLY);
        if (sink < 0 || dup2(sink, STDOUT_FILENO) < 0 || dup2(sink, STDERR_FILENO) < 0 ||
            chdir(directory) != 0) {
            _exit(127);
        }
        /* A successful exec never returns. */
        (void)execv(PC_GIT, args);
        _exit(127);
    }
    int status = 0;
    pid_t waited = -1;
    do {
        waited = waitpid(pid, &status, 0);
    } while (waited < 0 && errno == EINTR);
    return waited == pid && WIFEXITED(status) ? WEXITSTATUS(status) : -1;
}

bool pc_git_valid(const char *directory)
{
    char *args[] = {"git", "rev-parse", "--resolve-git-dir", ".git", NULL};
    return git_status(directory, args) == 0;
}

static pc_visibility visibility(const char *root, bool temp)
{
    char *path = temp ? ".pi/.pi-context.tmp" : ".pi/context.local.json";
    char *tracked[] = {"git", "-c", "core.fsmonitor=false", "ls-files", "--error-unmatch", "--", path, NULL};
    char *ignored[] = {"git", "-c", "core.fsmonitor=false", "check-ignore", "-q", "--", path, NULL};
    const int indexed = git_status(root, tracked);
    if (indexed != 1) return indexed == 0 ? PC_TRACKED : PC_UNKNOWN;
    const int excluded = git_status(root, ignored);
    if (excluded == 0) return PC_IGNORED;
    return excluded == 1 ? PC_VISIBLE : PC_UNKNOWN;
}

pc_visibility pc_visibility_of(const char *root)
{
    if (environment("GIT_DIR") || environment("GIT_WORK_TREE") || environment("GIT_INDEX_FILE") ||
        environment("GIT_COMMON_DIR")) return PC_UNKNOWN;
    const pc_visibility personal = visibility(root, false);
    return personal == PC_IGNORED ? visibility(root, true) : personal;
}

pc_status pc_cwd(char path[PC_PATH])
{
    return getcwd(path, PC_PATH) ? PC_OK : PC_PATH_ERROR;
}
