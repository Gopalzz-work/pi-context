# pi-context — integration/pi-context

## Current state

Issues #1–#4 are closed. The branches and commits are local. No PR or release exists.
The integration branch contains the Pi probes and initial launcher through `215f200`.
The launcher accepts projects without context files. It refuses configured launches until it can enforce the choices.
The management command reports the native state. It is not yet the editor from #17.

See [compatibility](compatibility.md) for the Windows results and [the specification](specs/2026-12-14-pi-context.md) for the remaining gates.
Pi 1.10.0 connected during inventory in every enabled MCP mode. Reject Lazy.
An empty or invalid Git marker stops the launcher. Do not use extension visibility as evidence of isolation.

## Resume #5

The local branch `ticket/5-config` at `dceba84` contains the unmerged parser, resolver and initial `explain` command.
Use a new worktree on that branch. Merge the integration tip before submission.
Read [#5](https://github.com/Gopalzz-work/pi-context/issues/5) and its comments before continuing.

- Resolve the dependency gate. The project files pass clang-tidy. The full checker rejects the unmodified yyjson 0.13.0 sources.
  Clang-tidy reports upstream findings. Cppcheck cannot determine the 64-bit integer type in yyjson.h.
  Keep checks strict. Do not suppress the findings or edit the upstream sources.
- Connect trusted native project, global and Pi default values to the resolver.
  The unit test supplies these values. The CLI reports inherited values as unresolved when no native data is available.
- Run the complete suite before merging. Keep #5 open until its criteria pass.
  The next issues after #5 are #6, #7 and #8. Check the live GitHub dependencies before assignment.

## Verification

On the integration branch, run `cmake --preset dev`, `cmake --build --preset dev`, `ctest --preset dev` and `bun test tests/integration`.
Use the same Pi 1.10.0 directory for CMake's `PI_PACKAGE` and the tests' `PI_TEST_PACKAGE`.
Reconfigure after moving a checkout. The build uses absolute paths for Node, Pi, Git and the bridge.
Use only trusted paths. Run the local c-cpp checker as specified in the plan.

Windows passed both C tests, all 12 offline integration tests and the local checker through #4.
WSL Ubuntu 26.04 passed the C tests with Clang ASan and UBSan.
Node and Bun were not on that distribution's PATH. Linux Pi integration and manual testing remain open.
Use synthetic loopback data only. Live provider tests and publishing require separate approval.
