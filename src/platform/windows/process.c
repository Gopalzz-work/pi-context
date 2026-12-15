#include "../platform.h"
#include "paths.h"
#include <stdio.h>
#include <fcntl.h>
#include <io.h>
#include <string.h>
#include <wchar.h>
#include <windows.h>

enum { COMMAND_CAPACITY = 32767 };

typedef struct {
    wchar_t data[COMMAND_CAPACITY];
    size_t used;
} command_line;

static bool append(command_line *line, wchar_t c, size_t count)
{
    if (count >= COMMAND_CAPACITY - line->used) {
        return false;
    }
    (void)wmemset(line->data + line->used, c, count);
    line->used += count;
    return true;
}

/* The Windows CRT consumes pairs of backslashes before a quote. */
static bool argument(command_line *line, const wchar_t *value)
{
    if ((line->used && !append(line, L' ', 1)) || !append(line, L'"', 1)) {
        return false;
    }
    size_t slashes = 0;
    for (; *value; ++value) {
        if (*value == L'\\') {
            ++slashes;
        } else {
            const size_t n = *value == L'"' ? slashes * 2 + 1 : slashes;
            if (!append(line, L'\\', n) || !append(line, *value, 1)) {
                return false;
            }
            slashes = 0;
        }
    }
    return append(line, L'\\', 2 * slashes) && append(line, L'"', 1);
}

static bool path_argument(command_line *line, const char *path, wchar_t *wide)
{
    return MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, path, -1, wide, PC_PATH) > 0 &&
           argument(line, wide);
}

static int launch(int argc, wchar_t **argv, bool managed)
{
    command_line line = {0};
    wchar_t node[PC_PATH];
    wchar_t path[PC_PATH];
    if (!path_argument(&line, pc_node, node) || !path_argument(&line, managed ? PC_BOOT : pc_cli, path) ||
        !path_argument(&line, managed ? PC_SDK : "--extension", path) ||
        !path_argument(&line, managed ? PC_SELF : pc_bridge, path)) {
        return pc_error("Invalid build paths. Check the CMake configuration.\n");
    }
    for (int i = 1; i < argc; ++i) {
        if (!argument(&line, argv[i])) {
            return pc_error("The command line is too long. Shorten the arguments.\n");
        }
    }
    line.data[line.used] = L'\0';
    STARTUPINFOW startup = {0};
    PROCESS_INFORMATION child = {0};
    startup.cb = sizeof(startup);
    if (!CreateProcessW(node, line.data, NULL, NULL, TRUE, 0, NULL, NULL, &startup, &child)) {
        return pc_error("Cannot start Pi. Check the configured Node executable.\n");
    }
    DWORD status = 2;
    const BOOL closed = CloseHandle(child.hThread);
    const bool done = WaitForSingleObject(child.hProcess, INFINITE) == WAIT_OBJECT_0 &&
                      GetExitCodeProcess(child.hProcess, &status);
    if (!CloseHandle(child.hProcess) || !closed || !done) {
        return pc_error("Cannot confirm Pi exit status. Check the child process.\n");
    }
    return (int)status;
}

int wmain(int argc, wchar_t **argv)
{
    char command[32] = {0};
    char target[PC_PATH] = {0};
    if (argc > 1 && !WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, argv[1], -1,
                                         command, (int)sizeof(command), NULL, NULL)) {
        command[0] = '\0';
    }
    if (argc > 2 && !WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, argv[2], -1,
                                         target, PC_PATH, NULL, NULL)) {
        target[0] = '\0';
    }
    if (strcmp(command, "save") == 0 && _setmode(_fileno(stdin), O_BINARY) == -1) {
        return pc_error("Cannot read the save request. Check standard input.\n");
    }
    const int status = pc_dispatch(argc, command, target);
    return status < 0 ? launch(argc, argv, status == PC_START_MANAGED) : status;
}
