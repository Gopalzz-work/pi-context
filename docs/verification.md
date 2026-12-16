# Offline release checklist

Record the OS, compiler and runtime versions, Git commit, commands and results on each target.
Use a trusted local checkout and disposable settings. Never submit request bodies, credentials or histories.
The suite uses synthetic responses and loopback MCP servers. No live account or API key is needed.

## Continuous integration

[GitHub Actions](../.github/workflows/ci.yml) runs the dev preset on pull requests to `main` and pushes to `main`.
All four jobs run CTest. Linux uses GCC and Clang. The Clang job also runs ASan, UBSan,
clang-tidy and Cppcheck. Windows uses MSVC and MinGW. The MinGW job sets up Pi 1.10.0
in a temporary directory, checks the bridge types and menu fixture, and runs the offline integration suite.

CI does not run Linux Pi or the manual menu checks. A passing workflow is not release approval.

## Windows and Linux

1. Follow [Build](../README.md#optional-managed-launch-build) separately on each OS. Confirm that `node --version`,
   `bun --version`, and the Pi package path refer to that OS. Use Pi 1.10.0.
2. Run `cmake --build --preset dev`, `ctest --preset dev`, then `bun test tests/integration`.
   The integration tests use the executable in `build/dev`.
3. If TypeScript and Node declarations are installed, run `tsc -p build/dev/bridge.json`.
   CMake sets the bridge type paths from the selected Pi installation.
4. Run `c-cpp doctor`, `c-cpp test --project .` and `c-cpp check --project .` with the local checker.
   Use `.git/checker/c-cpp` instead of `c-cpp` when the binary is local to this checkout.
   Verify the compilation database covers project sources and tests but not vendor sources.
5. Run `bun tests/manual-menu.ts --check` to check executable and fixture setup.
   This is not a manual test. Then complete the following interactive procedure.

### Manual menu procedure

In a trusted checkout, run `pi -e ./extension/index.ts` or start `pi` with the extension installed.
Open `/context`, check the seven groups, select Tools and toggle two entries. Cancel and check
`/context status`. Repeat with Apply and check that both states changed. Under Themes, apply
a different theme and verify that the global theme setting does not change. Exit without sending prompts.

For the optional managed path, run `bun tests/manual-menu.ts` in a real terminal. The helper creates a temporary home, project,
agent directory and loopback provider. It launches from a nested folder. It deletes the temporary data on exit.

1. Enter `/context`. Check that personal scope is selected, category counts are visible, and estimates are labelled.
2. Refresh. Search for `builtin:read`. Cancel, reopen the manager and confirm the choice is unchanged.
3. Search for `builtin:read` again and select **Disable**. Use **Back** and disable the skill default.
   Select **Save (2)**. Confirm both edits and the personal destination ending in `.pi/context.local.json`.
4. Enter `/context status`. Confirm the saved disable is pending and not enforced.
5. Exit Pi without sending a model prompt. Require the helper to report success. Record the result and any
   display or keyboard problem. Repeat on the other OS. Do not use the automated RPC tests as a manual sign-off.

## Compiler matrix

Use separate build directories. The following commands assume CMake can find each compiler and Git.
The Linux commands are for a Linux shell, not a Windows shell that translates POSIX paths.

```sh
cmake -S . -B build/msvc -G "Visual Studio 18 2026" -A x64
cmake --build build/msvc --config Debug
ctest --test-dir build/msvc -C Debug --output-on-failure
```

```sh
cmake -S . -B build/gcc -G Ninja -DCMAKE_C_COMPILER=gcc
cmake --build build/gcc
ctest --test-dir build/gcc --output-on-failure

cmake -S . -B build/sanitized -G Ninja -DCMAKE_C_COMPILER=clang \
  -DCMAKE_EXPORT_COMPILE_COMMANDS=ON \
  -DCMAKE_C_FLAGS="-g -fsanitize=address,undefined -fno-omit-frame-pointer -fno-sanitize-recover=all"
cmake --build build/sanitized
ctest --test-dir build/sanitized --output-on-failure
```

## Decision

- Check startup, reload and resume counters. Disabled extensions must not load. Disabled MCP servers
  must not connect. Disabled tools must not run through direct calls, tool search or codemode.
  An enabled sibling must still run.
- Check untrusted projects, nested directories, Git worktrees, competing saves, and two projects
  with opposite choices. Confirm unchanged native settings and scope isolation.
- Compare serialized prefixes for normal turns, activation, reconnect, branch changes, menu actions and resume.
  The deliberate mismatches must still be detected. A cache miss is not a replay failure.
- Pi 1.10.0 connects enabled MCP servers at startup. Check that Lazy is rejected **before** a connection.
  Do not claim that Deferred is a lazy transport.
- A failure or a missing required check means **not ready**. Record timeouts and reruns separately.
  No automatic unrestricted fallback, cache deletion, live-provider calls or publication.
