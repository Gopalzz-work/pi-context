# pi-context

Use project-specific Pi resources without editing native settings. This is a local development build.
**Do not release it until [#18](https://github.com/Gopalzz-work/pi-context/issues/18) passes.**
The compatibility target is Pi **1.10.0**. Other builds are not verified.

## Use with plain Pi

No build or launcher is required. Copy the four files from `extension/` into
`~/.pi/agent/extensions/pi-context/`: `index.ts`, `menu.ts`, `plain.ts` and `preferences.ts`.
Start `pi` or run `/reload`. To try a trusted checkout without installing it, run `pi -e ./extension/index.ts`.

Open **/context**. Choose Packages, Extensions, Skills, MCP Servers, Tools, Prompts or Themes.
Use Search to find a resource. Toggle individual items or select Enable all or Disable all in a group.
Choose **Apply** for this session, **Save for project** for future sessions too, or **Cancel** to discard edits.
Use **/context status** to list active tools. See [plain Pi preferences](docs/configuration.md#plain-pi).

These filters do not prevent startup. Use `/mcp` to control server connections and `pi config` to
change which extensions load. Plain Pi does not enforce the optional managed launcher's configuration.

## Optional managed launch: build

Use a trusted checkout, including the bundled yyjson 0.13.0 source. The build needs Git, CMake 3.22 or later,
Ninja, a C11 compiler, Node.js 22.19 or later, and the installed Pi package and dependencies for your OS.
Use Bun for the offline tests. Do not use a Windows executable as a Linux runtime.

For the default Pi install, run these commands from the repository root:

```sh
cmake --preset dev
cmake --build --preset dev
ctest --preset dev
```

For a different install, set `PI_TEST_PACKAGE` to the absolute directory that contains Pi's
`package.json` and `dist` folder, not the executable or agent settings directory. Configure with
`cmake --preset dev -DPI_PACKAGE="$PI_TEST_PACKAGE"` instead of the first command above.
On PowerShell use `-DPI_PACKAGE="$env:PI_TEST_PACKAGE"`.
CMake resolves Node and Git during configuration. Reconfigure in a fresh build directory if the
checkout or runtime moves. Do not share a build directory between operating systems.

Use `build/dev/pi-context.exe` on Windows or `build/dev/pi-context` on Linux.
Keep the build and checkout together. The executable uses absolute paths to its own bridge and the trusted runtimes.
Use an absolute executable path from your project or put the build directory on your PATH.

## Inspect and launch

```sh
pi-context list
pi-context list --json
pi-context explain tool:builtin:read
pi-context doctor
pi-context
```

`list` and `doctor` do not start Pi. The inventory distinguishes unknown tool lists from empty ones.
The last command starts a managed session. Without choices, Pi's SDK CLI loads the manager without resource filtering.
Start from the same directory as a saved session. A cross-directory resume is refused before activation.
An ordinary `pi` command is unchanged and does **not** enforce project choices.

Open **/context**. Use the displayed command name if an extension also registers that name.
Search by name or source. Select multiple resources or defaults. Use **Back** to change categories.
Choose **Save** and review the destination and all changes together.
Personal changes go to `.pi/context.local.json`. Select shared scope explicitly to edit `.pi/context.json`.
The nearest Git worktree defines the project. Outside Git, the nearest ancestor with either file wins.
Confirm the proposed root before the first save outside Git.

Use **/context status** to compare active and saved choices. Pending disables do not stop tools in
the running session. Exit and start a new managed session. A disabled parent blocks its children
without deleting their preferences. Project choices never grant trust.

See [configuration and recovery](docs/configuration.md), the [schema](schemas/context.schema.json),
[examples](examples/), [compatibility](docs/compatibility.md) and the [verification checklist](docs/verification.md).

## Limits and recovery

- The manager is not a sandbox for code you trust. It does not install missing packages.
  Incomplete discovery, an ambiguous restriction or a conflicting launch flag can stop startup.
  Check `doctor`, remove the conflict, and retry the managed launch.
- Only verified MCP tools support explicit Compact, Deferred and Full exposure.
  **Lazy startup is unavailable.** Deferred exposure does not defer a server connection.
- After a concurrent edit, reload and review the new choices. Do not overwrite another writer.
  After an interrupted save, inspect temporary files privately. Remove a stale lock only after
  confirming that no writer remains on either system.
- If a restriction conflicts with history, leave the old session untouched and use
  `pi-context --no-session` for a fresh, ephemeral session. Do not delete caches, edit history
  or fall back to an unrestricted launch.
- Estimates are not cache statistics. A provider cache miss is not proof of a replay mismatch.
  A reproducible unintended prefix difference or unauthorized resource start blocks release.
