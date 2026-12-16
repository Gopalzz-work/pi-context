# Verify plain Pi

Use Node.js 22.19 or later, Pi 1.10.0, Bun, TypeScript and Node type declarations.
For a nonstandard Pi installation set `PI_TEST_PACKAGE` to the absolute Pi package folder
that contains `package.json` and `dist`. The default is the Pi 1.10.0 installation under the user's home.

Run from the repository root:

```sh
bun tests/typecheck.ts
bun test tests/integration
```

The type check writes SDK paths to ignored `build/pi-types.json` and runs strict TypeScript on the extension.
The suite runs real Pi processes against disposable settings and loopback servers. It checks menu
actions, filtering, project isolation, replay, skill loading, summary routing and failures.
Do not use live credentials or publish request bodies. The workflow runs the same checks on Windows and Linux.

## Interactive check before release

In a trusted checkout, run `pi -e ./extension/index.ts` without a second installed copy.
Open `/context`. Check the seven groups, search and theme selection. Stage a tool filter and cancel it.
Check `/context status`. Select another compaction model, apply it and check that the chat model did not change.
Restore **Follow chat model**. Exit without sending prompts. Repeat on each target OS.
Record any keyboard or display issues. RPC tests do not replace this check.
