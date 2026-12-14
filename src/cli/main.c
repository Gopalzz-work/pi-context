#include "platform/platform.h"
#include "paths.h"
#include <stdio.h>

const char pc_node[] = PC_NODE;
const char pc_cli[] = PC_CLI;
const char pc_bridge[] = PC_BRIDGE;

int pc_error(const char *message)
{
    return fputs(message, stderr) == EOF ? 3 : 2;
}

int pc_preflight(void)
{
    char cwd[PC_PATH];
    pc_project project;
    if (pc_cwd(cwd) != PC_OK || pc_find_root(cwd, &project) != PC_OK) {
        return pc_error("Cannot inspect this project. Check paths, links and permissions.\n");
    }
    if (project.personal || project.shared) {
        return pc_error("This build cannot enforce project choices. Use a compatible build.\n");
    }
    if (pc_inspect(pc_bridge) != PC_FILE || pc_inspect(pc_cli) != PC_FILE) {
        return pc_error("Pi or its management bridge is missing. Check the build paths.\n");
    }
    return 0;
}
