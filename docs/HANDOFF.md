# pi-context — integration/pi-context

## Current state

The branches and commits are local. No PR or release exists.
Issues #1–#9 are closed. The launcher resolves native built-in choices and checks both project files.
Use [configuration](configuration.md) for the schema, examples, offline diagnostics and #6 save protocol.
The launcher still stops before Pi for choices it cannot enforce.
The management command reports the native state. It is not yet the editor from #17.

See [compatibility](compatibility.md) for the Windows results and [the specification](specs/2026-12-14-pi-context.md) for the remaining gates.
Pi 1.10.0 connected during inventory in every enabled MCP mode. Reject Lazy.
An empty or invalid Git marker stops the launcher. Do not use extension visibility as evidence of isolation.

## Resume managed sessions

Check the live status of #10–#13 and their dependents before assignment.
The shared managed launch path uses the pinned Pi SDK in a separate process. See [ADR 0007](adr/0007-managed-sdk-process.md).
The inventory uses `pc_discover` for metadata, `pc_select` for parent decisions and `list --bindings` for live registrations.
The Pi 1.10.0 MCP probe in `tests/fixtures/registrations.mjs` measures names at registration.
Use `extension/bindings.mjs` instead of constructing names from a prefix.

Run `bun test tests/integration/enforcement.test.ts` in a built checkout to repeat the real launcher probes.
For #14 use the MCP registration and exposure probes. For #15, compare request bytes, not tool-menu visibility.
The startup benchmark uses a synthetic terminal. It does not replace the manual #18 menu checks.
Never turn a project file into an explicit trusted command-line extension.
Reject unsupported choices before execution and preserve the native path for unrestricted sessions.

## Verification

On the integration branch, run `cmake --preset dev`, `cmake --build --preset dev`, `ctest --preset dev` and `bun test tests/integration`.
Use the same Pi 1.10.0 directory for CMake's `PI_PACKAGE` and the tests' `PI_TEST_PACKAGE`.
Reconfigure after moving a checkout. The build uses absolute paths for Node, Pi, Git and the bridge.
Use only trusted paths. Run the local c-cpp checker as specified in the plan.

Windows uses MinGW for the dev preset. For MSVC use the Visual Studio 18 2026 generator.
Run `.git/checker/c-cpp` on the project compilation database. Build yyjson separately through CMake.
Windows editor diagnostics for POSIX-only sources lack the Linux headers. Verify those sources in WSL.
WSL Ubuntu 26.04 passed the C tests with Clang ASan and UBSan.
Ubuntu has Bun at `~/.bun/bin/bun`, but Linux Node and Pi 1.10.0 were not found.
Linux Pi integration and manual testing remain open.
Use synthetic loopback data only. Live provider tests and publishing require separate approval.
