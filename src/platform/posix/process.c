#include "platform/platform.h"
#include "paths.h"
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

static int pc_launch(int argc, char **argv, bool managed)
{
    if (argc < 1 || (size_t)argc > SIZE_MAX / sizeof(char *) - 4) {
        return 2;
    }
    char **args = calloc((size_t)argc + 4, sizeof(*args));
    if (!args) {
        return 2;
    }
    args[0] = PC_NODE;
    args[1] = managed ? PC_BOOT : PC_CLI;
    args[2] = managed ? PC_SDK : "--extension";
    args[3] = managed ? PC_SELF : PC_BRIDGE;
    for (int i = 1; i < argc; ++i) {
        args[(size_t)i + 3] = argv[i];
    }
    execv(PC_NODE, args);
    free(args);
    return pc_error("Cannot start Pi. Check the configured Node executable.\n");
}

int main(int argc, char **argv)
{
    const int status = pc_dispatch(argc, argc > 1 ? argv[1] : "", argc > 2 ? argv[2] : "");
    return status < 0 ? pc_launch(argc, argv, status == PC_START_MANAGED) : status;
}
