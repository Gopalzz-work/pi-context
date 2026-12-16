#include "../platform/platform.h"
#include "../config/native.h"
#include "../config/store.h"
#include "../config/internal.h"
#include "../../include/pi_context/catalog.h"
#include "paths.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

const char pc_node[] = PC_NODE;
const char pc_bridge[] = PC_BRIDGE;

int pc_error(const char *message)
{
    return fputs(message, stderr) == EOF ? 3 : 2;
}

/* Report an ordinal, not an untrusted key or value from a broken file. */
static bool location(const char *name, pc_location item)
{
    if (fputs(name, stderr) == EOF || fputs(": ", stderr) == EOF) return false;
    if (!item.number) return true;
    if (fputs(item.category ? "defaults item " : "resources item ", stderr) == EOF) return false;
    char digits[3 * sizeof(size_t)];
    size_t count = 0;
    do {
        digits[count++] = (char)('0' + item.number % 10);
        item.number /= 10;
    } while (item.number);
    while (count) {
        if (fputc(digits[--count], stderr) == EOF) return false;
    }
    return fputs(": ", stderr) != EOF;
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
    pc_location item = {0};
    if (pc_join(path, project->path, name) && pc_read(path, bytes, PC_JSON_LIMIT + 1, &size) == PC_OK) {
        problem = pc_parse_detail(bytes, size, out, &item);
    }
    free(bytes);
    if (problem == PC_VALID) return 0;
    if (!location(name, item) || fputs(pc_problem_name(problem), stderr) == EOF) return 3;
    return pc_error(". Check the file against the version 1 format.\n");
}

static int describe(const pc_catalog *catalog, const pc_layers *layers, const char *target)
{
    const pc_resource *found = NULL;
    const bool qualified = strchr(target, ':') != NULL;
    size_t matches = 0;
    for (size_t i = 0; i < catalog->count; ++i) {
        const pc_resource *item = &catalog->items[i];
        const char *candidate = qualified ? item->id : strrchr(item->id, ':') + 1;
        if (strcmp(candidate, target) != 0) continue;
        found = item;
        ++matches;
    }
    if (matches > 1 || (found && found->ambiguous)) {
        if (fputs("Ambiguous resource. Check these qualified IDs:\n", stderr) == EOF) return 3;
        for (size_t i = 0; i < catalog->count; ++i) {
            const char *id = catalog->items[i].id;
            if (strcmp(qualified ? id : strrchr(id, ':') + 1, target) == 0 &&
                (fputs(id, stderr) == EOF || fputc('\n', stderr) == EOF)) return 3;
        }
        return 2;
    }
    pc_decision d;
    if (found) d = found->decision;
    else if (!qualified || !pc_resolve(layers, target, &d)) return pc_error("Specify a qualified kind:source:name ID.\n");
    if (found && printf("personal: %s/%s/%s\nshared: %s/%s/%s\ninherited: %s\nlimitation: %s\n",
                        pc_value_name(found->personal.state), pc_value_name(found->personal.exposure),
                        pc_value_name(found->personal.startup), pc_value_name(found->shared.state),
                        pc_value_name(found->shared.exposure), pc_value_name(found->shared.startup),
                        pc_value_name(found->inherited), pc_limitation(found)) < 0) return 3;
    return printf("%s\nstate: %s (%s)\nexposure: %s (%s)\nstartup: %s (%s)\neffective: %s%s%s\n"
                  "Offline selection only. Native tool defaults describe initial activation, not execution restrictions.\n",
                  found ? found->id : target, pc_value_name(d.state.value), pc_layer_name(d.state.layer),
                  pc_value_name(d.exposure.value), pc_layer_name(d.exposure.layer),
                  pc_value_name(d.startup.value), pc_layer_name(d.startup.layer),
                  found ? pc_effective(found) : "unavailable", found && found->blocked_by ? " by " : "",
                  found && found->blocked_by ? found->blocked_by : "") < 0 ? 3 : 0;
}

static int explain(const pc_layers *layers, const char *target)
{
    pc_catalog catalog = {0};
    const int code = pc_discover(&catalog, layers, NULL, 0) ? describe(&catalog, layers, target) :
        pc_error("Cannot read inventory. Check native metadata and paths.\n");
    pc_catalog_free(&catalog);
    return code;
}

static bool rule_kind(const char *key, const char *kind)
{
    const size_t n = strcspn(key, ":");
    return n == strlen(kind) && strncmp(key, kind, n) == 0;
}

static int check_rules(const pc_config *config, const char *name, bool *managed)
{
    size_t defaults = 0;
    size_t resources = 0;
    for (size_t i = 0; ; ++i) {
        const pc_rule *rule = pc_rule_at(config, i);
        if (!rule) return 0;
        const bool category = !strchr(rule->key, ':');
        const pc_location item = {category, category ? ++defaults : ++resources};
        const pc_choice c = rule->choice;
        if (c.state == PC_INHERIT && c.exposure == PC_INHERIT && c.startup == PC_INHERIT) continue;
        if (rule_kind(rule->key, "tool") &&
            (c.exposure == PC_INHERIT || (!category && strstr(rule->key, "/server/"))) &&
            !(c.state == PC_ENABLED && pc_missing_builtin(rule->key))) {
            *managed = true;
            continue;
        }
        if ((rule_kind(rule->key, "server") && c.startup != PC_LAZY) ||
            rule_kind(rule->key, "extension") || rule_kind(rule->key, "package") ||
            rule_kind(rule->key, "skill") || rule_kind(rule->key, "prompt") || rule_kind(rule->key, "theme")) {
            *managed = true;
            continue;
        }
        if (!location(name, item)) return 3;
        if (c.state == PC_ENABLED && c.exposure == PC_INHERIT && c.startup == PC_INHERIT &&
            pc_missing_builtin(rule->key)) {
            if (fputs("Optional built-in tool unavailable. The choice is preserved.\n", stderr) == EOF) return 3;
            continue;
        }
        const pc_value mode = c.startup != PC_INHERIT ? c.startup :
                              c.exposure != PC_INHERIT ? c.exposure : c.state;
        if (fputs(pc_value_name(mode), stderr) == EOF) return 3;
        return pc_error(" is not supported by this launcher. Review the choice before launching.\n");
    }
}

static int check_themes(const pc_catalog *catalog)
{
    const char *theme = NULL;
    for (size_t i = 0; i < catalog->count; ++i) {
        const pc_resource *item = &catalog->items[i];
        if (!rule_kind(item->id, "theme")) continue;
        if (item->ambiguous) return pc_error("Ambiguous theme name. Remove duplicate themes.\n");
        if (!item->available || item->blocked_by || item->decision.state.value != PC_ENABLED) continue;
        const pc_layer layer = item->decision.state.layer;
        if (layer != PC_PERSONAL && layer != PC_SHARED) continue;
        if (theme) return pc_error("Multiple initial themes. Select one theme by name.\n");
        theme = strrchr(item->id, ':') + 1;
    }
    if (!theme) return 0;
    size_t matches = 0;
    for (size_t i = 0; i < catalog->count; ++i) {
        const pc_resource *item = &catalog->items[i];
        if (rule_kind(item->id, "theme") && item->available &&
            strcmp(strrchr(item->id, ':') + 1, theme) == 0) ++matches;
    }
    return matches == 1 ? 0 : pc_error("Ambiguous theme name. Remove duplicate themes.\n");
}

static bool selects_theme(const pc_config *config)
{
    for (size_t i = 0; ; ++i) {
        const pc_rule *rule = pc_rule_at(config, i);
        if (!rule) return false;
        if (rule->choice.state == PC_ENABLED && strncmp(rule->key, "theme:", 6) == 0) return true;
    }
}

int pc_check_saved_themes(const pc_layers *layers)
{
    if (!selects_theme(layers->personal) && !selects_theme(layers->shared)) return 0;
    pc_catalog catalog = {0};
    const int status = pc_discover(&catalog, layers, NULL, 0) && !catalog.incomplete ?
        check_themes(&catalog) : pc_error("Cannot verify themes. Check the inventory.\n");
    pc_catalog_free(&catalog);
    return status;
}

static int validate_plan(const pc_layers *layers, bool plan, pc_value trust)
{
    int status = 0;
    pc_catalog catalog = {.runtime_trust = trust};
    if (!pc_discover(&catalog, layers, NULL, 0) || catalog.incomplete) {
        status = pc_error("Incomplete inventory. Review project trust, paths and package metadata.\n");
    }
    for (size_t i = 0; !status && i < catalog.count; ++i) {
        const pc_resource *item = &catalog.items[i];
        if (item->unsupported) {
            status = fputs(item->unsupported, stderr) == EOF ? 3 :
                pc_error(". Review the exposure, startup and discovery tools.\n");
            break;
        }
        if (item->ambiguous) status = pc_error("Ambiguous resource. Review pi-context list.\n");
        if (rule_kind(item->id, "tool") && !item->available && !*item->parent &&
            item->decision.state.value == PC_DISABLED) {
            status = pc_error("Cannot bind a disabled tool. Inspect its qualified source before launching.\n");
        }
        if (!item->available && !*item->parent && item->decision.state.value == PC_ENABLED && !plan &&
            fputs("Optional resource unavailable. The choice is preserved.\n", stderr) == EOF) status = 3;
    }
    if (!status) status = check_themes(&catalog);
    if (!status && plan && !pc_plan(&catalog, layers)) status = 3;
    pc_catalog_free(&catalog);
    return status;
}

static int decide(const pc_layers *layers, const char *command, int argc, const char *target)
{
    if (strcmp(command, "explain") == 0) {
        return argc == 3 ? explain(layers, target) : pc_error("Use pi-context explain kind:source:name.\n");
    }
    if (strcmp(command, "list") == 0) {
        const bool measured = argc == 3 && strcmp(target, "--bindings") == 0;
        const bool json = measured || (argc == 3 && strcmp(target, "--json") == 0);
        if (!json && argc != 2) return pc_error("Use pi-context list [--json].\n");
        pc_catalog catalog = {0};
        char *bytes = measured ? malloc(PC_JSON_LIMIT + 1) : NULL;
        if (measured && !bytes) return pc_error("Cannot allocate the tool inventory.\n");
        const size_t size = measured ? fread(bytes, 1, PC_JSON_LIMIT + 1, stdin) : 0;
        const int code = (measured && ferror(stdin)) || !pc_discover(&catalog, layers, bytes, size) ?
            pc_error("Cannot read inventory. Check native metadata and paths.\n") :
            pc_report(&catalog, layers, json) ? 0 : 3;
        free(bytes);
        pc_catalog_free(&catalog);
        return code;
    }
    const bool doctor = strcmp(command, "doctor") == 0;
    if (doctor && argc != 2) return pc_error("Use pi-context doctor without arguments.\n");
    const bool plan = strcmp(command, "internal-plan") == 0;
    bool managed = false;
    int status = check_rules(layers->personal, ".pi/context.local.json", &managed);
    if (!status) status = check_rules(layers->shared, ".pi/context.json", &managed);
    if (status) return status;
    if (pc_inspect(pc_bridge) != PC_FILE || pc_inspect(PC_SDK) != PC_FILE ||
        pc_inspect(managed ? PC_BOOT : PC_NATIVE_BOOT) != PC_FILE) {
        return pc_error("Pi or its management bridge is missing. Check the build paths.\n");
    }
    pc_value trust = PC_INHERIT;
    if (plan && argc == 3 && strcmp(target, "trusted") == 0) trust = PC_ENABLED;
    if (plan && argc == 3 && strcmp(target, "untrusted") == 0) trust = PC_DISABLED;
    if (plan && (!managed || (argc != 2 && trust == PC_INHERIT))) {
        return pc_error("No managed selection. Review the configuration.\n");
    }
    if (managed) {
        status = validate_plan(layers, plan, trust);
        if (status || plan) return status;
    }
    if (doctor) return puts("Project configuration and Pi paths passed the offline checks.") < 0 ? 3 : 0;
    return managed ? PC_START_MANAGED : PC_START_NATIVE;
}

int pc_dispatch(int argc, const char *command, const char *target)
{
    char cwd[PC_PATH];
    pc_project project;
    if (pc_cwd(cwd) != PC_OK || pc_find_root(cwd, &project) != PC_OK) {
        return pc_error("Cannot inspect this project. Check paths, links and permissions.\n");
    }
    const bool editing = strcmp(command, "internal-edit") == 0;
    if (editing || strcmp(command, "save") == 0) {
        const pc_input input = editing ? PC_MENU : PC_DOCUMENT;
        if (argc == 2) return pc_save(&project, input, false);
        if (argc == 3 && strcmp(target, "--shared") == 0) return pc_save(&project, input, true);
        return pc_error("Use pi-context save [--shared].\n");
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
