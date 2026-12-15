#include "../platform.h"
#include <windows.h>

bool pc_each(const char *dir, pc_visit visit, void *context)
{
    char path[PC_PATH];
    wchar_t wide[PC_PATH];
    if (!pc_join(path, dir, "*") ||
        !MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, path, -1, wide, PC_PATH)) return false;
    WIN32_FIND_DATAW data;
    HANDLE search = FindFirstFileW(wide, &data);
    if (search == INVALID_HANDLE_VALUE) return GetLastError() == ERROR_FILE_NOT_FOUND;
    bool ok = true;
    do {
        if (!WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, data.cFileName, -1,
                                 path, PC_PATH, NULL, NULL) || !visit(dir, path, context)) {
            ok = false;
            break;
        }
    } while (FindNextFileW(search, &data));
    ok = ok && GetLastError() == ERROR_NO_MORE_FILES;
    return FindClose(search) && ok;
}
