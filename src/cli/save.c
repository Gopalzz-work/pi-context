#include "../config/store.h"
#include "../config/internal.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
    char path[PC_PATH];
    pc_destination target;
    pc_visibility visibility;
    pc_bytes expected;
    bool confirm, editing;
} preview;

/* A null data pointer denotes an absent file, not an empty file. */
static bool snapshot(const char *path, char *buffer, pc_bytes *image)
{
    const pc_kind kind = pc_inspect(path);
    *image = (pc_bytes){0};
    if (kind == PC_ABSENT) return true;
    image->data = buffer;
    return kind == PC_FILE && pc_read(path, buffer, PC_JSON_LIMIT + 1, &image->size) == PC_OK &&
           image->size <= PC_JSON_LIMIT;
}

static bool same(pc_bytes a, pc_bytes b)
{
    if (!a.data || !b.data) return a.data == b.data;
    return a.size == b.size && memcmp(a.data, b.data, a.size) == 0;
}

static bool display(const preview *plan)
{
    for (size_t i = 0; plan->path[i]; ++i) {
        const unsigned char c = (unsigned char)plan->path[i];
        if (c < 32 || c == 127) return false;
    }
    if (printf("Destination: %s\n", plan->path) < 0) return false;
    if (plan->visibility == PC_TRACKED && puts("Warning: personal file or its temporary file is tracked. Review the Git index first.") < 0) return false;
    if (plan->visibility == PC_VISIBLE && puts("Warning: personal file or its temporary file is not ignored. Use save-ignore to add both rules to .gitignore.") < 0) return false;
    if (plan->confirm && puts("First save outside Git. Use confirm-root to accept this project root.") < 0) return false;
    return puts(plan->confirm ? "READY: confirm-root or cancel" : "READY: save or cancel") >= 0 && fflush(stdout) == 0;
}

static bool add_ignore(pc_lock *lock, const char *root, char *buffer)
{
    const char rule[] = "/.pi/context.local.json\n/.pi/.pi-context.tmp\n";
    char path[PC_PATH];
    pc_bytes old;
    /* A nested exclusion file can negate root rules. Do not edit either in that case. */
    if (!pc_join(path, root, ".pi/.gitignore") || pc_inspect(path) != PC_ABSENT) return false;
    if (!pc_join(path, root, ".pi/.pi-context.tmp") || pc_inspect(path) != PC_ABSENT) return false;
    if (!pc_join(path, root, pc_filename(PC_IGNORE_FILE)) || !snapshot(path, buffer, &old) ||
        old.size > PC_JSON_LIMIT - sizeof(rule) || memchr(buffer, '\0', old.size)) return false;
    size_t n = old.size;
    if (n && buffer[n - 1] != '\n') buffer[n++] = '\n';
    for (size_t i = 0; i < sizeof(rule) - 1; ++i) buffer[n++] = rule[i];
    return pc_replace(lock, PC_IGNORE_FILE, (pc_bytes){buffer, n}) && pc_visibility_of(root) == PC_IGNORED;
}

static int conflict(void)
{
    return fputs("Project changed or busy. Review the current file and reload before saving.\n", stderr) == EOF ? 3 : 4;
}

/* Read the opposite file under the same lock, including files created since preview. */
static int check_selection(const char *root, pc_destination target, const pc_config *candidate, char *buffer)
{
    const bool shared = target == PC_SHARED_FILE;
    char path[PC_PATH];
    pc_bytes image;
    pc_config *other = NULL;
    if (!pc_join(path, root, shared ? ".pi/context.local.json" : ".pi/context.json") ||
        !snapshot(path, buffer, &image) ||
        (image.data && pc_parse(image.data, image.size, &other) != PC_VALID)) {
        return pc_error("Cannot read the other project file. Check both configurations.\n");
    }
    const pc_layers layers = {
        .personal = shared ? other : candidate,
        .shared = shared ? candidate : other
    };
    int status = pc_check_saved_themes(&layers);
    /* A personal override must not hide a conflict in a new team configuration. */
    if (!status && shared && other) status = pc_check_saved_themes(&(pc_layers){.shared = candidate});
    pc_config_free(other);
    return status;
}

static int commit(const pc_project *project, const preview *plan, pc_bytes input,
                  const pc_config *candidate, bool ignore, char *buffer)
{
    char cwd[PC_PATH];
    pc_project current;
    pc_bytes actual;
    if (pc_cwd(cwd) != PC_OK || pc_find_root(cwd, &current) != PC_OK ||
        strcmp(current.path, project->path) != 0 || current.git != project->git) return conflict();
    pc_lock *lock = pc_lock_project(project->path);
    if (!lock) return conflict();
    int result = 0;
    if (!snapshot(plan->path, buffer, &actual) || !same(plan->expected, actual) ||
        (plan->visibility != PC_UNKNOWN && pc_visibility_of(project->path) != plan->visibility)) {
        result = conflict();
    } else {
        result = check_selection(project->path, plan->target, candidate, buffer);
    }
    if (!result && ignore && !add_ignore(lock, project->path, buffer)) {
        result = pc_error("Cannot confirm Git ignore rules. Review .gitignore and .pi/.gitignore before retrying.\n");
    } else if (!result && !same(plan->expected, input) && !pc_replace(lock, plan->target, input)) {
        result = pc_error(ignore ? "Git ignore rules saved, but configuration replacement failed. Check permissions.\n" :
                                   "Cannot replace the configuration. Check permissions and temporary files.\n");
    }
    if (!pc_unlock(lock)) return pc_error("Cannot release the save lock. Review the destination.\n");
    return result;
}

static bool read_line(char *line, size_t capacity)
{
    size_t n = 0;
    int ch = 0;
    while ((ch = fgetc(stdin)) != '\n') {
        if (ch <= 0 || n + 1 >= capacity) return false;
        line[n++] = (char)ch;
    }
    if (n && line[n - 1] == '\r') --n;
    line[n] = '\0';
    return true;
}

/* Check the editor's base as well as the interval between preview and commit.
 * Never use a caller-provided byte count as an allocation or read size. */
static bool matches_base(pc_bytes expected, char *scratch)
{
    char line[32];
    if (!read_line(line, sizeof(line))) return false;
    if (!expected.data) return strcmp(line, "new") == 0;
    const char prefix[] = "existing ";
    const size_t start = sizeof(prefix) - 1;
    if (strncmp(line, prefix, start) != 0) return false;
    size_t end = strlen(line);
    size_t size = expected.size;
    do {
        if (end == start) return false;
        --end;
        if (line[end] != (char)('0' + size % 10)) return false;
        size /= 10;
    } while (size);
    return end == start &&
           fread(scratch, 1, expected.size, stdin) == expected.size &&
           memcmp(expected.data, scratch, expected.size) == 0;
}

enum { EDIT_LIMIT = 4096 };

/* The JSON writer borrows IDs and values, so keep all pairs alive until serialization. */
static size_t read_changes(pc_change *changes)
{
    if (!read_line(changes[0].id, sizeof(changes[0].id))) return 0;
    size_t count = 1;
    if (strcmp(changes[0].id, "batch") == 0) {
        /* EOF between pairs is an interrupted batch, not permission to commit. */
        count = 0;
        for (;;) {
            pc_change next = {0};
            if (!read_line(next.id, sizeof(next.id))) return 0;
            if (strcmp(next.id, "end") == 0) break;
            if (count == EDIT_LIMIT || !read_line(next.action, sizeof(next.action))) return 0;
            changes[count++] = next;
        }
    } else if (!read_line(changes[0].action, sizeof(changes[0].action))) return 0;
    return fgetc(stdin) == EOF && !ferror(stdin) ? count : 0;
}

static bool unchanged(const pc_config *base, const pc_config *updated, const pc_change *changes, size_t count)
{
    for (size_t i = 0; i < count; ++i) {
        const char *id = changes[i].id;
        const bool category = strchr(id, ':') == NULL;
        const pc_choice old = pc_lookup(base, id, category);
        const pc_choice next = pc_lookup(updated, id, category);
        if (old.state != next.state || old.exposure != next.exposure || old.startup != next.startup) return false;
    }
    return true;
}

static int edit(const pc_project *project, const preview *plan, bool ignore, char *scratch)
{
    const pc_bytes empty = {"{\"version\":1}", 13};
    const pc_bytes base = plan->expected.data ? plan->expected : empty;
    pc_config *config = NULL;
    if (pc_parse(base.data, base.size, &config) != PC_VALID) return pc_error("Check the original configuration.\n");
    pc_change *changes = calloc(EDIT_LIMIT, sizeof(*changes));
    const size_t count = changes ? read_changes(changes) : 0;
    size_t size = 0;
    char *json = pc_changed(config, changes, count, &size);
    pc_config *validated = NULL;
    int result = 0;
    if (!json || pc_parse(json, size, &validated) != PC_VALID) {
        result = pc_error("Invalid edit. Enable the resource before changing its modes.\n");
    } else {
        const pc_bytes updated = unchanged(config, validated, changes, count) ? plan->expected : (pc_bytes){json, size};
        result = commit(project, plan, updated, validated, ignore, scratch);
    }
    pc_config_free(validated);
    free(json);
    free(changes);
    pc_config_free(config);
    return result;
}

static int request(const pc_project *project, const preview *plan, char *document, char *scratch)
{
    if (!display(plan)) return 3;
    char action[32];
    if (!read_line(action, sizeof(action))) return pc_error("Incomplete save action. Retry or cancel.\n");
    if (strcmp(action, "cancel") == 0) return 0;
    const bool ignore = plan->visibility == PC_VISIBLE && strcmp(action, "save-ignore") == 0;
    if (!ignore && strcmp(action, plan->confirm ? "confirm-root" : "save") != 0) {
        return pc_error("Save not confirmed. Review the destination and try again.\n");
    }
    if (plan->editing) return edit(project, plan, ignore, scratch);
    if (!matches_base(plan->expected, scratch)) return conflict();
    const size_t count = fread(document, 1, PC_JSON_LIMIT + 1, stdin);
    pc_config *validated = NULL;
    if (!feof(stdin) || ferror(stdin) || pc_parse(document, count, &validated) != PC_VALID) {
        return pc_error("Invalid save document. Supply only version 1 resource choices up to 1 MiB.\n");
    }
    const int result = commit(project, plan, (pc_bytes){document, count}, validated, ignore, scratch);
    pc_config_free(validated);
    return result;
}

int pc_save(const pc_project *project, pc_input input, bool shared)
{
    preview plan = {
        .editing = input == PC_MENU,
        .target = shared ? PC_SHARED_FILE : PC_LOCAL,
        .visibility = PC_UNKNOWN,
        .confirm = !project->git && !project->shared && !project->personal
    };
    if (!shared && project->git) {
        plan.visibility = pc_visibility_of(project->path);
        if (plan.visibility == PC_UNKNOWN) return pc_error("Cannot verify personal file visibility. Check the Git index.\n");
    }
    const size_t capacity = PC_JSON_LIMIT + 1;
    char *memory = malloc(3 * capacity);
    char dir[PC_PATH];
    int result = 0;
    if (!memory || !pc_join(dir, project->path, ".pi") || !pc_join(plan.path, dir, pc_filename(plan.target)) ||
        !snapshot(plan.path, memory, &plan.expected)) {
        result = pc_error("Cannot preview the destination. Check its size, path and permissions.\n");
    } else {
        result = request(project, &plan, memory + capacity, memory + 2 * capacity);
    }
    free(memory);
    return result;
}
