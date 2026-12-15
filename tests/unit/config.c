#include "../../include/pi_context/config.h"
#include <stdio.h>
#include <string.h>

static int check(bool ok, const char *name)
{
    if (ok) return 0;
    return fputs(name, stderr) == EOF || fputc('\n', stderr) == EOF ? 2 : 1;
}

static int precedence(void)
{
    const char personal[] = "{\"version\":1,\"defaults\":{\"tool\":{\"state\":\"disabled\"}},"
        "\"resources\":{\"tool:builtin:read\":{\"state\":\"enabled\"}}}";
    const char shared[] = "{\"version\":1,\"defaults\":{\"server\":{\"startup\":\"eager\"}},"
        "\"resources\":{\"tool:builtin:write\":{\"state\":\"enabled\"},"
        "\"server:global:a\":{\"state\":\"enabled\",\"exposure\":\"deferred\",\"startup\":\"inherit\"}}}";
    pc_config *user = NULL;
    pc_config *team = NULL;
    int failures = check(pc_parse(personal, sizeof(personal) - 1, &user) == PC_VALID, "personal parse");
    failures += check(pc_parse(shared, sizeof(shared) - 1, &team) == PC_VALID, "shared parse");
    const pc_layers layers = { .personal = user, .shared = team };
    pc_decision result;
    failures += check(pc_resolve(&layers, "tool:builtin:write", &result) &&
        result.state.value == PC_DISABLED && result.state.layer == PC_PERSONAL_DEFAULT, "personal default");
    failures += check(pc_resolve(&layers, "tool:builtin:read", &result) &&
        result.state.value == PC_ENABLED && result.state.layer == PC_PERSONAL &&
        result.exposure.value == PC_INHERIT, "personal rule");
    failures += check(pc_resolve(&layers, "tool:new:future", &result) &&
        result.state.layer == PC_PERSONAL_DEFAULT, "new resource");
    failures += check(pc_resolve(&layers, "server:global:a", &result) &&
        result.exposure.value == PC_DEFERRED && result.exposure.layer == PC_SHARED &&
        result.startup.value == PC_EAGER && result.startup.layer == PC_SHARED_DEFAULT, "MCP dimensions");
    pc_config_free(team);
    pc_config_free(user);
    return failures;
}

static int invalid(void)
{
    const char *const corpus[] = {
        "{", "[]", "{}", "{\"version\":2}", "{\"version\":1,\"other\":{}}",
        "{\"version\":1,\"ver\\u0073ion\":1}",
        "{\"version\":1,\"defaults\":{\"tool\":{},\"tool\":{}}}",
        "{\"version\":1,\"defaults\":{\"tool\":{\"state\":\"enabled\",\"state\":\"disabled\"}}}",
        "{\"version\":1,\"defaults\":{\"tool\":{\"startup\":\"lazy\"}}}",
        "{\"version\":1,\"defaults\":{\"skill\":{\"exposure\":\"full\"}}}",
        "{\"version\":1,\"defaults\":{\"server\":{\"state\":\"disabled\",\"startup\":\"lazy\"}}}",
        "{\"version\":1,\"defaults\":{\"tool\":{\"state\":\"enabled\\u0000\"}}}",
        "{\"version\":1,\"resources\":{\"skill:/local:name\":{\"state\":\"enabled\"}}}",
        "{\"version\":1,\"resources\":{\"tool:../escape:x\":{\"state\":\"enabled\"}}}",
    };
    int failures = 0;
    for (size_t i = 0; i < sizeof(corpus) / sizeof(corpus[0]); ++i) {
        pc_config *config = NULL;
        failures += check(pc_parse(corpus[i], strlen(corpus[i]), &config) != PC_VALID && !config, "invalid document");
        pc_config_free(config);
    }
    return failures;
}

static int native(void)
{
    pc_layers layers = {.project = { .state = PC_ENABLED }, .global = { .state = PC_DISABLED },
                        .defaults = { .state = PC_ENABLED }};
    pc_decision decision;
    int errors = 0;
    for (pc_layer i = PC_NATIVE_PROJECT; i <= PC_DEFAULT; ++i) {
        errors += check(pc_resolve(&layers, "skill:source:name", &decision) &&
                        decision.state.layer == i, "native fallback");
        if (i == PC_NATIVE_PROJECT) layers.project.state = PC_INHERIT;
        if (i == PC_GLOBAL) layers.global.state = PC_INHERIT;
    }
    return errors;
}

int main(void)
{
    return precedence() + invalid() + native();
}
