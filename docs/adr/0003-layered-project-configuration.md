# Separate shared choices from personal overrides

## Status

Proposed

## Context

A team can share resource choices without imposing each developer's preferences on the team.

## Decision

Keep the two scopes separate. Do not edit Pi's native project or global configuration, even temporarily.

### Project scope

Use the Git working tree root, including for launches from a subdirectory.
Outside Git, use the nearest enclosing folder with a pi-context configuration.
Without project choices, retain normal Pi resource behaviour.

### Configuration layers

- Store shared choices in `.pi/context.json`.
- Store personal overrides in `.pi/context.local.json`. Keep this file out of Git.
- Edit personal overrides by default. Require an explicit switch to edit shared choices.
- Use versioned JSON with a JSON Schema for validation and editor completion.
- Never store credentials in either file.
- Ask before adding `.pi/context.local.json` to the project's `.gitignore`.

Resolve each choice in this order. Skip absent choices and `inherit`:

1. Personal choice for the resource
2. Personal category default
3. Shared choice for the resource
4. Shared category default
5. Native Pi project settings
6. Global Pi settings
7. Pi defaults

For example, a personal default that disables skills overrides a shared choice that enables one skill.
No choice overrides a trust restriction or disables the manager.

## Alternatives

One shared file would mix personal preferences with team choices.
Global overrides would also affect unrelated projects.

## Consequences

Use an atomic save and check for concurrent changes before replacing a file.
Show the winning scope so a user can explain an unexpected choice.

### Resource selection

A category default covers existing and newly installed resources. Individual choices can override that default.
Without a category or individual choice, new resources inherit Pi's settings.

A disabled parent blocks its children even when a child is explicitly enabled.
Preserve each child's choice so it can apply again when the parent becomes available.
