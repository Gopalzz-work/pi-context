# Coding conventions

## 1) Naming Rules

| Item | Observed style | Example |
| --- | --- | --- |
| Modules | Lowercase; hyphens in multiword fixtures | [startup.ts](../../extension/startup.ts), [pi-host.ts](../../tests/fixtures/pi-host.ts) |
| Functions and local constants | camelCase | `registerCompaction`, `followChat` in [compaction.ts](../../extension/compaction.ts) |
| Types and error classes | PascalCase | `Choices` in [preferences.ts](../../extension/preferences.ts), `StartupConflict` in [startup.ts](../../extension/startup.ts) |
| Environment keys | Uppercase with underscores | `PI_TEST_PACKAGE` in [typecheck.ts](../../tests/typecheck.ts) |

## 2) Formatting and Linting

[Extension files](../../extension/) use two spaces, single quotes and semicolons.
[tsconfig.json](../../extension/tsconfig.json) enables strict checking and disables emit.
Run `bun tests/typecheck.ts`. [CI](../../.github/workflows/ci.yml) has no separate formatter or lint gate.

## 3) Import and Module Conventions

[plain.ts](../../extension/plain.ts) imports host packages by name, Node built-ins with
`node:` and local modules by relative path including `.ts`. Types can be separate or
inline type-only imports. [index.ts](../../extension/index.ts) exports the default extension
factory; helpers use named exports rather than an index of re-exports.

## 4) Error and Logging Conventions

[preferences.ts](../../extension/preferences.ts) checks unknown JSON before use and throws
on invalid input. [index.ts](../../extension/index.ts) distinguishes a managed conflict,
incomplete rollback and general save failure. [compaction.ts](../../extension/compaction.ts)
notifies through Pi and cancels on failure. These paths use UI messages, not a logging service.
Keep request bodies private per [verification](../verification.md).

## 5) Testing Conventions

Use descriptive `test` names and `expect` from `bun:test` in
[tests/integration/](../../tests/integration/). Use [withHost](../../tests/fixtures/pi-host.ts)
for disposable projects. The [focus probe](../../tests/fixtures/menu-focus.mjs) runs under Node
and uses strict assertions. See [Testing](TESTING.md) for the baseline and manual checks.

## 6) Evidence

- [Menu tests](../../tests/integration/menu.test.ts) and [startup tests](../../tests/integration/startup.test.ts)
- [Command error boundary](../../extension/index.ts) and [compiler configuration](../../extension/tsconfig.json)
