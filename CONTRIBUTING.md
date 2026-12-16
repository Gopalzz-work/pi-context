# Contributing to pi-context

Use [GitHub Issues](docs/agents/issue-tracker.md) to describe a change. For a bug,
include your OS, Pi version, the steps and the expected result. Use synthetic examples.
Keep request bodies, provider credentials and local project configuration out of reports.

## Prepare a checkout

Pi loads TypeScript directly. No build step or launcher is required.
Use Pi 1.10.0, Node.js 22.19 or later, Bun, TypeScript and Node declarations.
Put `tsc` on PATH. [CI](.github/workflows/ci.yml) shows the pinned test host,
including the package layout for Pi, its sibling TUI module and Node types.
If Pi isn't in the default installation directory, set `PI_TEST_PACKAGE` to the
absolute package directory containing `package.json` and `dist/`.

## Verify a change

Run from the repo root:

```sh
bun tests/typecheck.ts
bun test tests/integration
```

The first command generates ignored paths in `build/`. The second runs offline
tests with disposable projects and loopback providers. Add a regression test for a
bug and check that it fails before the fix. For UI changes, also follow the
[interactive checklist](docs/verification.md#interactive-check-before-release).
Do not test with a second installed copy of the extension.

## Submit a change

Use a short, scoped commit subject like `fix: keep the selected resource in focus after toggling it`.
History also uses `feat:`, `test:`, `docs:` and `ci:`. Explain what changed,
how you checked it and what remains unverified. Update the [changelog](CHANGELOG.md)
for user-visible changes. Review the [module map](docs/architecture.md) before
changing storage, startup or compaction behavior.
