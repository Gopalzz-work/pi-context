#include "../platform.h"
#include "paths.h"
#include <windows.h>

static pc_status env_path(const wchar_t *key, char path[PC_PATH])
{
    wchar_t wide[PC_PATH];
    path[0] = '\0';
    SetLastError(ERROR_SUCCESS);
    const DWORD n = GetEnvironmentVariableW(key, wide, PC_PATH);
    if (n == 0) {
        const DWORD error = GetLastError();
        return error == ERROR_ENVVAR_NOT_FOUND || error == ERROR_SUCCESS ? PC_OK : PC_PATH_ERROR;
    }
    if (n >= PC_PATH || !WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, wide, -1,
                                              path, PC_PATH, NULL, NULL)) return PC_PATH_ERROR;
    for (size_t i = 0; path[i]; ++i) {
        if (path[i] == '\\') path[i] = '/';
    }
    return PC_OK;
}

pc_status pc_agent_dir(char path[PC_PATH])
{
    if (env_path(L"PI_CODING_AGENT_DIR", path) != PC_OK) return PC_PATH_ERROR;
    if (*path && *path != '~') return PC_OK;
    char home[PC_PATH];
    if (env_path(L"USERPROFILE", home) != PC_OK || !*home) return PC_PATH_ERROR;
    char expanded[PC_PATH];
    if (*path && path[1] != '/') return PC_PATH_ERROR;
    if (!pc_join(expanded, home, *path ? path + 2 : ".pi/agent")) return PC_PATH_ERROR;
    for (size_t i = 0; i < PC_PATH; ++i) {
        path[i] = expanded[i];
        if (!path[i]) return PC_OK;
    }
    return PC_PATH_ERROR;
}

pc_status pc_canonical_cwd(char path[PC_PATH])
{
    /* Pi uses Node realpathSync, not realpathSync.native. Keep 8.3 names.
     * Refuse redirected ancestors rather than guessing a trust key for a junction. */
    if (pc_cwd(path) != PC_OK) return PC_PATH_ERROR;
    for (size_t i = 0; path[i]; ++i) {
        if (path[i] == '/') {
            path[i] = '\0';
            if (i > 2 && pc_inspect(path) != PC_DIRECTORY) return PC_PATH_ERROR;
            path[i] = '\\';
        }
    }
    return pc_inspect(path) == PC_DIRECTORY ? PC_OK : PC_PATH_ERROR;
}

size_t pc_ancestor_rank(const char *key, const pc_trust_path *directory)
{
    const char *cwd = directory->path;
    wchar_t input[PC_PATH];
    wchar_t parent[PC_PATH];
    wchar_t current[PC_PATH];
    if (!MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, *key ? key : ".", -1, input, PC_PATH)) return PC_PATH;
    const DWORD n = GetFullPathNameW(input, PC_PATH, parent, NULL);
    const int m = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, cwd, -1, current, PC_PATH);
    if (n < 3 || n >= PC_PATH || !m) return PC_PATH;
    int end = (int)n;
    while (end > 3 && parent[end - 1] == L'\\') --end;
    if (end >= m || (end != 3 && current[end] && current[end] != L'\\')) return 0;
    return CompareStringOrdinal(parent, end, current, end, TRUE) == CSTR_EQUAL ? (size_t)end : 0;
}

pc_kind pc_inspect(const char *path)
{
    wchar_t wide[PC_PATH];
    if (!MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, path, -1, wide, PC_PATH)) {
        return PC_INVALID;
    }
    const DWORD attr = GetFileAttributesW(wide);
    if (attr == INVALID_FILE_ATTRIBUTES) {
        const DWORD error = GetLastError();
        return error == ERROR_FILE_NOT_FOUND || error == ERROR_PATH_NOT_FOUND ? PC_ABSENT : PC_INVALID;
    }
    if ((attr & ((DWORD)FILE_ATTRIBUTE_REPARSE_POINT | (DWORD)FILE_ATTRIBUTE_DEVICE)) != 0) {
        return PC_INVALID;
    }
    return (attr & (DWORD)FILE_ATTRIBUTE_DIRECTORY) != 0 ? PC_DIRECTORY : PC_FILE;
}

pc_status pc_read(const char *path, char *buffer, size_t capacity, size_t *length)
{
    wchar_t wide[PC_PATH];
    if (capacity > MAXDWORD || !MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, path, -1, wide, PC_PATH)) {
        return PC_PATH_ERROR;
    }
    HANDLE file = CreateFileW(wide, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING,
                              FILE_FLAG_OPEN_REPARSE_POINT, NULL);
    if (file == INVALID_HANDLE_VALUE) return PC_IO_ERROR;
    DWORD count = 0;
    LARGE_INTEGER size;
    const bool ok = GetFileType(file) == FILE_TYPE_DISK && GetFileSizeEx(file, &size) &&
                    size.QuadPart >= 0 && (ULONGLONG)size.QuadPart <= capacity &&
                    ReadFile(file, buffer, (DWORD)capacity, &count, NULL) && size.QuadPart == count;
    *length = count;
    return CloseHandle(file) && ok ? PC_OK : PC_IO_ERROR;
}

bool pc_git_valid(const char *directory)
{
    wchar_t cwd[PC_PATH];
    wchar_t git[PC_PATH];
    if (!MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, directory, -1, cwd, PC_PATH) ||
        !MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, PC_GIT, -1, git, PC_PATH)) {
        return false;
    }
    wchar_t command[] = L"git rev-parse --resolve-git-dir .git";
    STARTUPINFOW startup = {0};
    startup.cb = sizeof(startup);
    PROCESS_INFORMATION child = {0};
    if (!CreateProcessW(git, command, NULL, NULL, FALSE, CREATE_NO_WINDOW,
                        NULL, cwd, &startup, &child)) {
        return false;
    }
    DWORD status = 1;
    const bool valid = WaitForSingleObject(child.hProcess, 10000) == WAIT_OBJECT_0 &&
                       GetExitCodeProcess(child.hProcess, &status) && status == 0;
    const BOOL closed = CloseHandle(child.hThread);
    return CloseHandle(child.hProcess) && closed && valid;
}

pc_status pc_cwd(char path[PC_PATH])
{
    wchar_t wide[PC_PATH];
    const DWORD n = GetCurrentDirectoryW(PC_PATH, wide);
    if (!n || n >= PC_PATH || wide[0] == L'\\' ||
        !WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, wide, -1, path, PC_PATH, NULL, NULL)) {
        return PC_PATH_ERROR;
    }
    for (size_t i = 0; path[i]; ++i) {
        if (path[i] == '\\') {
            path[i] = '/';
        }
    }
    return PC_OK;
}
