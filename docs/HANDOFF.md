# pi-context — integration/pi-context

## Current state

Issues #1–#17 are closed. [Draft PR #19](https://github.com/Gopalzz-work/pi-context/pull/19)
includes the [CI workflow](verification.md#continuous-integration). Linux Pi testing is deferred.
[Issue #18](https://github.com/Gopalzz-work/pi-context/issues/18) is **not ready**.
Read the issue and its comments before continuing. See the [build instructions](../README.md),
[configuration](configuration.md), [compatibility](compatibility.md) and [release checklist](verification.md).

## Resume #18

1. Use separate build directories and checkouts for Windows and Linux.
   On Ubuntu 26.04, Bun 1.4.4 is at `~/.bun/bin/bun`. No native Linux Node or Pi 1.10.0 installation
   was found. The inherited Windows `pi` and `npm` paths are not Linux runtimes.
   The developer must provide the runtimes. Do not install them without approval.
2. In a Linux checkout with Linux Node and Pi, set `PI_TEST_PACKAGE` to the absolute Pi package directory.
   Configure the dev preset with the same `PI_PACKAGE`. Run the complete offline suite.
3. Run `bun tests/manual-menu.ts` in an interactive terminal on each system.
   Record the human observations in #18. The loopback precheck, RPC tests and synthetic terminal
   startup check do not count as a manual test.
4. Recheck the release checklist on the final commit. Keep #18 open until all required checks pass.
   Do not use live providers, publish or push without separate approval.

## Verification

- Windows: MinGW and MSVC CTest each passed 4/4. The final Windows integration run passed
  67 tests across 13 files with 853 assertions. The strict bridge check and loopback precheck passed.
- WSL Ubuntu 26.04: GCC and Clang ASan/UBSan CTest each passed 5/5.
  The local C checker passed on both systems. Its Linux build is in `.git/checker-linux`.
  Windows editor diagnostics for POSIX files use the wrong headers. Verify those files in WSL.
- Reconfigure after a checkout move. Absolute SDK, bridge, Git, launcher and Node paths are build inputs.
  Build vendored yyjson separately and check only project code and tests.

## Boundaries to retain

Use the Pi 1.10.0 SDK startup path in a separate process. See [ADR 0007](adr/0007-managed-sdk-process.md).
Never convert project code to a trusted explicit CLI extension. Reject conflicting directory, trust,
identity and replay choices. Do not modify native settings or rewrite history to implement a restriction.
Lazy MCP startup is not supported. Deferred exposure does not delay connection.
