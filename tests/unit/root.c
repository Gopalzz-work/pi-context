#include "pi_context/root.h"
#include <string.h>

int main(int argc, char **argv)
{
    pc_project project;
    if (argc != 4 || pc_find_root(argv[1], &project) != PC_OK) {
        return 1;
    }
    const bool git = strcmp(argv[3], "git") == 0;
    return strcmp(project.path, argv[2]) != 0 || project.git != git ||
           project.personal || project.shared == git;
}
