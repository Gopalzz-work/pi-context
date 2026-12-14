#include "platform/platform.h"
#include <windows.h>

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
