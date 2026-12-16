# Project startup overrides

[Spec](../specs/2026-12-16-project-startup.md) · [ADR 0009](../adr/0009-native-project-overrides.md)

1. In `tests/integration/menu.test.ts`, drive trusted Pi with a synthetic package and a loopback server.
   Verify saved files, command removal, connection count, cancellation and restoration. Run `bun test tests/integration/menu.test.ts -t "native project"` before and after implementation.
2. Add `extension/startup.ts` for native changes. In `extension/preferences.ts`, coordinate the private save with validated project writes.
   Test configuration preservation, rollback on conflict, and trust boundaries with disposable files.
3. In `extension/plain.ts`, connect the inventory, confirmation and reset to the save operation. Keep Apply temporary.
   Update installation and user instructions. Run `bun tests/typecheck.ts` and `bun test tests/integration`. Both must pass.
   To undo, re-enable the rows and save before reverting the extension.
