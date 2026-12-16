# Plain Pi and batch editing

[Spec](../specs/2026-12-16-context-batch.md) · [Managed boundary](../adr/0007-managed-sdk-process.md)

1. Test the ordinary Pi command in tests/integration/menu.test.ts with the offline Pi CLI.
   In extension/index.ts, route plain sessions to a native tool picker. Check apply and cancel against real tool lists.
2. Extend tests/unit/store.cmake with valid and rejected batches. In src/cli/save.c and
   src/config/{internal.h,config.c}, accept bounded ID/action pairs in internal-edit.
   Validate the replacement before the existing revision check and single commit. Run CTest store.
3. Exercise multi-edit, undo, cancellation and competing writers through the managed RPC menu.
   In extension/menu.ts, retain a draft for one preview and scope. Confirm only on Save.
   Run the full offline suite, type check, C checks and manual fixture precheck.
4. Update README.md, docs/configuration.md, docs/verification.md and CHANGELOG.md.
   Verify keyboard behaviour separately in interactive Pi. Keep the old single-pair protocol valid.
   To roll back, restore bridge and CLI together. No saved data migration is needed.
