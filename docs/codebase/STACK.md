# Technology stack

## 1) Runtime Summary

| Area | Value | Evidence |
| --- | --- | --- |
| Language | Strict TypeScript, ES2023 target, ES modules | [tsconfig](../../extension/tsconfig.json) |
| Host | Pi 1.10.0; Node.js 22.19+ for verification | [Verification](../verification.md) |
| Package manager | Bun prepares an external test host in CI | [Workflow](../../.github/workflows/ci.yml) |
| Build | Pi loads TypeScript directly; no emitted JS or native build | [Installation](../../README.md#install) |

## 2) Production Frameworks and Dependencies

The [entry point](../../extension/index.ts) uses `@earendil-works/pi-coding-agent`.
The [resource picker](../../extension/plain.ts) also uses the host's `@earendil-works/pi-tui`.
The [preference store](../../extension/preferences.ts) uses Node crypto, filesystem and path modules.
There is no project dependency manifest or container image; install the files into Pi as a set.

## 3) Development Toolchain

[CI](../../.github/workflows/ci.yml) uses Node 26.13.1, Bun 1.4.4, TypeScript 7.0.2
and `@types/node` 22.19.19. These are test pins, not a version for this extension.
The [host fixture](../../tests/fixtures/pi-host.ts) checks the Pi package name and version.

## 4) Key Commands

From the repository root:

```sh
bun tests/typecheck.ts
bun test tests/integration
```

Standalone build and lint commands: N/A. The workflow runs the type check and test suite.

## 5) Environment and Config

[tests/typecheck.ts](../../tests/typecheck.ts) resolves Pi under the user's home by default.
For another installation, point `PI_TEST_PACKAGE` at the absolute Pi package folder.
The script writes SDK and TUI paths to ignored `build/pi-types.json`.
The [test host](../../tests/fixtures/pi-host.ts) sets `PI_CODING_AGENT_DIR` and `PI_OFFLINE` for children.

## 6) Evidence

- [Compiler options](../../extension/tsconfig.json) and [path generation](../../tests/typecheck.ts)
- [Test environment](../../.github/workflows/ci.yml) and [local checks](../verification.md)
