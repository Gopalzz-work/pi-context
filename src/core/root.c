#include "pi_context/root.h"
#include "platform/platform.h"
#include <string.h>

static bool copy_path(char path[PC_PATH], size_t pos, const char *text)
{
    for (; *text; ++text) {
        if (pos >= PC_PATH - 1) {
            return false;
        }
        path[pos++] = *text;
    }
    path[pos] = '\0';
    return true;
}

bool pc_join(char path[PC_PATH], const char *dir, const char *name)
{
    if (!copy_path(path, 0, dir)) {
        return false;
    }
    size_t n = strlen(dir);
    if (n && path[n - 1] != '/') {
        if (n >= PC_PATH - 1) {
            return false;
        }
        path[n++] = '/';
    }
    return copy_path(path, n, name);
}

static pc_kind child(const char *dir, const char *name)
{
    char path[PC_PATH];
    return pc_join(path, dir, name) ? pc_inspect(path) : PC_INVALID;
}

static pc_status choices(pc_project *project)
{
    const pc_kind dir = child(project->path, ".pi");
    if (dir == PC_ABSENT) {
        return PC_OK;
    }
    if (dir != PC_DIRECTORY) {
        return PC_IO_ERROR;
    }
    const pc_kind personal = child(project->path, ".pi/context.local.json");
    const pc_kind shared = child(project->path, ".pi/context.json");
    if ((personal != PC_ABSENT && personal != PC_FILE) ||
        (shared != PC_ABSENT && shared != PC_FILE)) {
        return PC_IO_ERROR;
    }
    project->personal = personal == PC_FILE;
    project->shared = shared == PC_FILE;
    return PC_OK;
}

static bool parent(char *path)
{
    char *slash = strrchr(path, '/');
    if (!slash || slash[1] == '\0') {
        return false;
    }
    if (slash == path || (slash == path + 2 && path[1] == ':')) {
        ++slash;
    }
    *slash = '\0';
    return true;
}

pc_status pc_find_root(const char *cwd, pc_project *result)
{
    pc_project dir = {0};
    if (!cwd || !result || !*cwd || !copy_path(dir.path, 0, cwd)) {
        return PC_PATH_ERROR;
    }
    *result = dir;
    do {
        const pc_kind git = child(dir.path, ".git");
        if (git == PC_INVALID) {
            return PC_IO_ERROR;
        }
        if (git == PC_DIRECTORY || git == PC_FILE) {
            if (!pc_git_valid(dir.path)) {
                return PC_IO_ERROR;
            }
            dir.git = true;
            *result = dir;
            return choices(result);
        }
        if (!result->personal && !result->shared) {
            if (choices(&dir) != PC_OK) {
                return PC_IO_ERROR;
            }
            if (dir.personal || dir.shared) {
                *result = dir;
                dir.personal = false;
                dir.shared = false;
            }
        }
    } while (parent(dir.path));
    return PC_OK;
}
