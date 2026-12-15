#include "../../config/store.h"
#include <stdlib.h>
#include <wchar.h>
#include <windows.h>

struct pc_lock {
    HANDLE root, dir, marker;
    char base[PC_PATH], settings[PC_PATH];
};

static bool convert(const char *path, wchar_t wide[PC_PATH])
{
    if (!MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, path, -1, wide, PC_PATH)) return false;
    for (size_t i = 0; wide[i]; ++i) {
        if (wide[i] == L'/') wide[i] = L'\\';
    }
    return true;
}

static HANDLE pin(const wchar_t *path)
{
    HANDLE dir = CreateFileW(path, FILE_READ_ATTRIBUTES, FILE_SHARE_READ, NULL, OPEN_EXISTING,
                            FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, NULL);
    if (dir == INVALID_HANDLE_VALUE) return dir;
    BY_HANDLE_FILE_INFORMATION info;
    if (GetFileInformationByHandle(dir, &info) &&
        (info.dwFileAttributes & (DWORD)FILE_ATTRIBUTE_DIRECTORY) &&
        !(info.dwFileAttributes & (DWORD)FILE_ATTRIBUTE_REPARSE_POINT)) return dir;
    (void)CloseHandle(dir);
    return INVALID_HANDLE_VALUE;
}

bool pc_unlock(pc_lock *lock)
{
    const bool marker = lock->marker == INVALID_HANDLE_VALUE || CloseHandle(lock->marker);
    const bool dir = lock->dir == INVALID_HANDLE_VALUE || CloseHandle(lock->dir);
    const bool root = lock->root == INVALID_HANDLE_VALUE || CloseHandle(lock->root);
    free(lock);
    return marker && dir && root;
}

static bool acquire(pc_lock *lock, const char *root)
{
    char path[PC_PATH];
    wchar_t wide[PC_PATH];
    if (pc_canonical_cwd(path) != PC_OK || !convert(root, wide)) return false;
    lock->root = pin(wide);
    if (lock->root == INVALID_HANDLE_VALUE || !pc_join(lock->settings, root, ".pi") ||
        !convert(lock->settings, wide)) return false;
    if (!CreateDirectoryW(wide, NULL) && GetLastError() != ERROR_ALREADY_EXISTS) return false;
    lock->dir = pin(wide);
    if (lock->dir == INVALID_HANDLE_VALUE || !pc_join(path, lock->settings, ".context.lock") ||
        !convert(path, wide)) return false;
    lock->marker = CreateFileW(wide, DELETE, 0, NULL, CREATE_NEW,
                               FILE_FLAG_DELETE_ON_CLOSE | FILE_FLAG_OPEN_REPARSE_POINT, NULL);
    if (lock->marker == INVALID_HANDLE_VALUE) return false;
    for (size_t i = 0; i < PC_PATH; ++i) {
        lock->base[i] = root[i];
        if (!root[i]) return true;
    }
    return false;
}

pc_lock *pc_lock_project(const char *root)
{
    pc_lock *lock = malloc(sizeof(*lock));
    if (!lock) return NULL;
    lock->root = lock->dir = lock->marker = INVALID_HANDLE_VALUE;
    if (acquire(lock, root)) return lock;
    (void)pc_unlock(lock);
    return NULL;
}

static bool rename_open(HANDLE file, const wchar_t *target)
{
    const size_t length = wcslen(target);
    const size_t size = sizeof(FILE_RENAME_INFO) + length * sizeof(wchar_t);
    FILE_RENAME_INFO *info = calloc(1, size);
    if (!info) return false;
    info->ReplaceIfExists = TRUE;
    info->FileNameLength = (DWORD)(length * sizeof(wchar_t));
    (void)wmemcpy(info->FileName, target, length + 1);
    const BOOL ok = SetFileInformationByHandle(file, FileRenameInfo, info, (DWORD)size);
    free(info);
    return ok != FALSE;
}

bool pc_replace(pc_lock *lock, pc_destination destination, pc_bytes bytes)
{
    const char *dir = destination == PC_IGNORE_FILE ? lock->base : lock->settings;
    char path[PC_PATH];
    wchar_t temp[PC_PATH], target[PC_PATH];
    if (!pc_join(path, dir, ".pi-context.tmp") || !convert(path, temp) ||
        !pc_join(path, dir, pc_filename(destination)) || !convert(path, target)) return false;
    const pc_kind kind = pc_inspect(path);
    if (kind != PC_FILE && kind != PC_ABSENT) return false;
    HANDLE file = CreateFileW(temp, GENERIC_WRITE | DELETE, 0, NULL, CREATE_NEW,
                              FILE_FLAG_OPEN_REPARSE_POINT, NULL);
    if (file == INVALID_HANDLE_VALUE) return false;
    DWORD written = 0;
    const bool ok = bytes.size <= MAXDWORD && WriteFile(file, bytes.data, (DWORD)bytes.size, &written, NULL) &&
                    written == bytes.size && FlushFileBuffers(file) && rename_open(file, target);
    if (!ok) {
        FILE_DISPOSITION_INFO discard = {TRUE};
        (void)SetFileInformationByHandle(file, FileDispositionInfo, &discard, sizeof(discard));
    }
    return CloseHandle(file) && ok;
}
