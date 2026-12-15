# pi-context — integration/pi-context

## Current state

The branches and commits are local. No PR or release exists.
Issues #1–#5 and #7 are closed. The launcher resolves native built-in choices and checks both project files.
Use [configuration](configuration.md) for the schema, examples, offline diagnostics and #6 save protocol.
The launcher still stops before Pi for choices it cannot enforce.
The management command reports the native state. It is not yet the editor from #17.

See [compatibility](compatibility.md) for the Windows results and [the specification](specs/2026-12-14-pi-context.md) for the remaining gates.
Pi 1.10.0 connected during inventory in every enabled MCP mode. Reject Lazy.
An empty or invalid Git marker stops the launcher. Do not use extension visibility as evidence of isolation.

## Resume #8

Check the status of [#6](https://github.com/Gopalzz-work/pi-context/issues/6) before continuing.
The next independent ticket is [#8](https://github.com/Gopalzz-work/pi-context/issues/8).
Use the existing worktree `.git/inventory8` on `ticket/8-inventory`.
Fast-forward it to `integration/pi-context` before editing. Read the issue and its comments.
Issue #9 depends on #8. Check live GitHub dependencies before assignment.

- Read installed metadata without running project code, connecting to servers or installing packages.
- Distinguish an unknown tool list from an empty one. Preserve unavailable choices on refresh.
- Keep native resource order. Test two projects and compare the serialized prefix.

## Verification

On the integration branch, run `cmake --preset dev`, `cmake --build --preset dev`, `ctest --preset dev` and `bun test tests/integration`.
Use the same Pi 1.10.0 directory for CMake's `PI_PACKAGE` and the tests' `PI_TEST_PACKAGE`.
Reconfigure after moving a checkout. The build uses absolute paths for Node, Pi, Git and the bridge.
Use only trusted paths. Run the local c-cpp checker as specified in the plan.

Windows uses MinGW for the dev preset. For MSVC use the Visual Studio 18 2026 generator.
Run `.git/checker/c-cpp` on the project compilation database. Build yyjson separately through CMake.
Windows editor diagnostics for POSIX-only sources lack the Linux headers. Verify those sources in WSL.
WSL Ubuntu 26.04 passed the C tests with Clang ASan and UBSan.
Node and Bun were not on that distribution's PATH. Linux Pi integration and manual testing remain open.
Use synthetic loopback data only. Live provider tests and publishing require separate approval.
