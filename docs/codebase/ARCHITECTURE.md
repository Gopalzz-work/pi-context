# Architecture

## 1) Architectural Style

An event-driven Pi extension. [index.ts](../../extension/index.ts) calls `plainContext`
once per extension instance. Its closure holds current choices, original tool states and
the compaction selection. Pi supplies the command context and invokes session hooks;
there is no launcher or background service. See the [module map](../architecture.md).

## 2) System Flow

Example: disable a configured MCP server and save for the project.

1. At `session_start`, [plain.ts](../../extension/plain.ts) reads preferences for the project
   and applies saved filters. The command builds a fresh inventory when opened.
2. The picker changes a copy of the current choices. The selected row stays relative
   to the navigation list when Apply and Save change the number of controls above it.
3. On Save, [startup.ts](../../extension/startup.ts) checks trust and the real launch
   directory. At a trusted root it plans a local `enabled: false` override for the server.
   A changed managed entry raises `StartupConflict`.
4. The [menu](../../extension/plain.ts) shows the project, model and write scope.
   Only confirmation calls `store.save`. [preferences.ts](../../extension/preferences.ts)
   stages temporary files, checks revisions again and replaces the private file last.
5. The command applies the resulting choices. The tool filter acts now; Pi reads the
   native override on restart. [The integration test](../../tests/integration/menu.test.ts)
   compares connection counts across launches.

## 3) Layer/Module Responsibilities

[Startup planning](../../extension/startup.ts) returns updates, not a live connection change.
[Persistence](../../extension/preferences.ts) owns the write sequence, not UI confirmation.
[Compaction](../../extension/compaction.ts) uses Pi's prepared history, not a chat model switch.

## 4) Reused Patterns

- `key` in [preferences.ts](../../extension/preferences.ts) hashes identity parts for both
  project files and resource choices. A row's label is not its storage key.
- [plain.ts](../../extension/plain.ts) applies the same parent checks to menu state and tool calls.
  The compaction callback reads the latest selection rather than copying it at registration.

## 5) Known Architectural Risks

Runtime filters cannot undo startup. A late tool can appear after prompt preparation;
[plain.ts](../../extension/plain.ts) checks again at `agent_start` and filters outgoing declarations.
Multi-file replacement is not a single transaction. [index.ts](../../extension/index.ts)
asks the user to inspect project files if restoration fails.

## 6) Evidence

- [Startup policy](../adr/0009-native-project-overrides.md) and [rollback tests](../../tests/integration/startup.test.ts)
- [Event handlers](../../extension/plain.ts) and [replay comparison](../../tests/integration/prefix.test.ts)
