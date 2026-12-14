#include "../platform/platform.h"
#include "../config/native.h"
#include "../../include/pi_context/config.h"
#include "paths.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

const char pc_node[] = PC_NODE;
const char pc_cli[] = PC_CLI;
const char pc_bridge[] = PC_BRIDGE;

int pc_error(const char *message)
{
    return fputs(message, stderr) == EOF ? 3 : 2;
}

static int load(const pc_project *project, bool personal, pc_config **out)
{
    if (!(personal ? project->personal : project->shared)) return 0;
    const char *name = personal ? ".pi/context.local.json" : ".pi/context.json";
    char path[PC_PATH];
    size_t size = 0;
    char *bytes = malloc(PC_JSON_LIMIT + 1);
    if (!bytes) return pc_error("Insufficient memory to read the configuration.\n");
    pc_problem problem = PC_UNREADABLE;
    if (pc_join(path, project->path, name) && pc_read(path, bytes, PC_JSON_LIMIT + 1, &size) == PC_OK) {
        problem = pc_parse(bytes, size, out);
    }
    free(bytes);
    if (problem == PC_VALID) return 0;
    if (fputs(name, stderr) == EOF || fputs(": ", stderr) == EOF ||
        fputs(pc_problem_name(problem), stderr) == EOF) return 3;
    return pc_error(". Check the file against the version 1 format.\n");
}

static int explain(const pc_layers *layers, const char *target)
{
    pc_layers inputs = *layers;
    if (pc_native_choices(target, &inputs) != PC_VALID) {
        return pc_error("Cannot read native settings. Check the agent directory and native JSON files.\n");
    }
    pc_decision d;
    if (!pc_resolve(&inputs, target, &d)) return pc_error("Specify a qualified kind:source:name ID.\n");
    return printf("%s\nstate: %s (%s)\nexposure: %s (%s)\nstartup: %s (%s)\n"
                  "Offline selection only. Native tool defaults describe initial activation, not execution restrictions.\n", target,
                  pc_value_name(d.state.value), pc_layer_name(d.state.layer),
                  pc_value_name(d.exposure.value), pc_layer_name(d.exposure.layer),
                  pc_value_name(d.startup.value), pc_layer_name(d.startup.layer)) < 0 ? 3 : 0;
}

static int decide(const pc_layers *layers, const char *command, int argc, const char *target)
{
    if (strcmp(command, "explain") == 0) {
        return argc == 3 ? explain(layers, target) : pc_error("Use pi-context explain kind:source:name.\n");
    }
    if (pc_has_choices(layers->personal) || pc_has_choices(layers->shared)) {
        return pc_error("This build cannot enforce these choices. Use explain to inspect them.\n");
    }
    if (pc_inspect(pc_bridge) != PC_FILE || pc_inspect(pc_cli) != PC_FILE) {
        return pc_error("Pi or its management bridge is missing. Check the build paths.\n");
    }
    return -1;
}

int pc_dispatch(int argc, const char *command, const char *target)
{
    char cwd[PC_PATH];
    pc_project project;
    if (pc_cwd(cwd) != PC_OK || pc_find_root(cwd, &project) != PC_OK) {
        return pc_error("Cannot inspect this project. Check paths, links and permissions.\n");
    }
    pc_config *personal = NULL;
    pc_config *shared = NULL;
    int status = load(&project, false, &shared);
    if (!status) status = load(&project, true, &personal);
    if (!status) {
        const pc_layers layers = { .personal = personal, .shared = shared };
        status = decide(&layers, command, argc, target);
    }
    pc_config_free(personal);
    pc_config_free(shared);
    return status;
}
