# Codebase structure

## 1) Top-Level Map

| Path | Purpose | Starting point |
| --- | --- | --- |
| `extension/` | Files loaded by Pi and the strict compiler config | [index.ts](../../extension/index.ts) |
| `tests/` | Type check, integration suites and disposable host fixtures | [Testing](TESTING.md) |
| `.pi/skills/` | Optional recommendation skill, separate from the extension | [trim-context](../../.pi/skills/trim-context/SKILL.md) |
| `.github/workflows/` | Windows and Linux checks | [ci.yml](../../.github/workflows/ci.yml) |
| `docs/` | Specifications, plans, decisions, guides and verification | [Handoff](../HANDOFF.md) |
| `build/` | Generated local paths, not an installation source | [typecheck.ts](../../tests/typecheck.ts) |

## 2) Entry Points

Pi discovers [index.ts](../../extension/index.ts) in the installed extension directory
or loads it with `pi -e ./extension/index.ts`. It registers `/context`, not a standalone
CLI or worker. The [skill](../../.pi/skills/trim-context/SKILL.md) can suggest a draft;
it does not replace the command.

## 3) Module Boundaries

Use the [module map](../architecture.md) to locate each dependency.
The [menu](../../extension/plain.ts) collects choices, [startup](../../extension/startup.ts)
calculates native edits, and [preferences](../../extension/preferences.ts) writes them.
Loopback servers belong in [fixtures](../../tests/fixtures/), not in the extension.

## 4) Naming and Organization Rules

Modules use lowercase names and relative imports with `.ts` extensions.
Tests use `tests/integration/*.test.ts`. Multiword fixtures include
[pi-host.ts](../../tests/fixtures/pi-host.ts) and [menu-focus.mjs](../../tests/fixtures/menu-focus.mjs).
The generated paths in [tests/typecheck.ts](../../tests/typecheck.ts) resolve host packages, not local aliases.

## 5) Evidence

- [Install list](../../README.md#install) and [test install helper](../../tests/integration/menu.test.ts)
- [Plain Pi scope](../specs/2026-12-16-plain-pi.md) and [startup scope](../specs/2026-12-16-project-startup.md)
