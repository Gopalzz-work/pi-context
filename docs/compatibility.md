# Pi 1.10.0 probes

Run the probes with Bun and Node.js on a machine with Pi 1.10.0 installed.
Set `PI_TEST_PACKAGE` to the directory that contains the package's `package.json` if you do not use the default Pi installation.
The tests run Node with a temporary home, a private agent directory and `PI_OFFLINE=1`.
Only the installed Pi program and its dependencies come from the host.
No test requires a provider account.

## Replay (#1)

`bun test tests/integration/prefix.test.ts` uses the public SDK and a loopback OpenAI Responses endpoint.
The endpoint closes each connection and reports zero cached tokens.
Pi sends the system instructions as an input item. The test checks these bytes separately.
Each run uses the same directory, clock, session ID and synthetic tool call IDs.
Pi opens the synthetic session again and selects a branch with `SessionManager.branch`.
The two native runs and the no-op extension produced equal prefixes on Windows.
The test checks replay, not cache retention. Repeat with the launcher before release.

## Isolation (#2)

`bun test tests/integration/capabilities.test.ts` checks these boundaries on Windows:

- CLI: `--no-extensions --no-mcp` prevented automatic extension starts and MCP requests on first use and resume.
  The enabled control started the extension and completed an MCP call.
  Explicit `-e` still loads code with `--no-extensions`. Reject this conflict before launch.
- CLI: `--no-approve` kept project code inactive in the untrusted directory.
  Do not pass project paths as explicit extensions. That would bypass the trust decision.
- Package resolution: the offline fixture has absent local and npm packages.
  The npm command is a recorder, not an installer. Do not infer that extension exclusion stops package installation.
  Block launches that could install a missing package.
- SDK: `excludeTools` prevented calls to the named extension tools directly, after tool search and inside codemode.
  The allowed sibling ran through both paths. The test repeats after reload and resume.
  A declaration filter alone does not prove execution isolation.

These are controls. The managed launcher has a separate test below.

## Exposure and startup (#3)

Run `bun test tests/integration/exposure.test.ts`. Each case uses an in-memory
`createMcpExtension({ loadConfig })` entry and a loopback MCP server.
The inventory session sends no prompt. A separate session makes the model calls.

| Selection | Initial request | Access | Startup |
| --- | --- | --- | --- |
| Disabled | No pulse tool | Direct, search and codemode attempts produce zero calls | No requests |
| Full (direct) | Includes the amplitude schema | Direct call | Eager |
| Deferred | No individual declaration | Tool search, then a direct call | Eager |
| Codemode | No full schema or agreed summary | `api("sample")`, then a script call | Eager |
| Compact probe | Fixed summary, no schema | Same details and call as codemode | Eager |

The Compact probe supplies its own section. Native codemode alone is not Compact.
Use the registered name in scripts. A server alias that works for lookup need not be callable.
The skill probe found a description but not the skill body. Do not offer other skill modes.

**Lazy is unavailable.** Pi connected and listed tools even in the inventory-only session for every enabled mode.
This fails the first condition for lazy startup. Concurrent first use cannot establish a first connection after startup in these modes.
Reject Lazy, including Full without local metadata. Do not connect early to satisfy it.
These probes do not establish deterministic ordering for multiple asynchronous servers.

## Managed launches (#10–#13)

`bun test tests/integration/enforcement.test.ts` runs the built executable with a disposable home.
The managed path pins the Node SDK to 1.10.0. It wraps the package resolver, resource loader
and extension registry in this process only. This depends on how this Pi version calls those methods.
Do not change the pin without repeating the startup, reload, resume and tool probes.

- The adapter filters native paths in place before extension imports. It does not convert a project
  extension to a command-line path. Pi decides trust before the project pass.
- The trusted bridge is independent of the extension category. The manager refuses conflicting flags.
  Missing packages are skipped. Managed startup sets Pi offline mode to avoid implicit installations.
- Skill and prompt exclusions are tested through RPC command discovery. Initial theme selection
  uses the in-process theme setting after Pi resolves trust, not a settings write. Check appearance during the manual gate.
- The managed MCP factory validates transport and authentication settings through Pi's registration API
  in a separate loader with no sessions. The real factory gets only selected native definitions.
  When MCP restrictions apply, extension-provided servers cannot substitute for native definitions.
  The native MCP editing command is not available in that mode.
- The launcher uses exact built-in exclusions, filters extension registrations before Pi builds
  callable tool wrappers, and applies MCP tool overrides by original name. The test requires a
  permitted sibling to run. A missing declaration by itself is not evidence of isolation.

Keep changes local. These tests use synthetic providers and do not establish production readiness.

## Release evidence (#18)

The Windows tests used Node 26.13.1, Bun 1.4.4 and Pi 1.10.0.
Both launcher paths use the SDK CLI entry. The extra selection filters apply only when required.
The launcher refuses a session whose directory differs from the launch directory.
On Windows, resource aliases that differ only by case cannot compete for one path.
The `--no-approve` path requests an untrusted plan before the first managed pass.
A change in the historical codemode projection can block a resume even after all saved choices are removed.

The Windows suite passed 67/67 on the final runtime changes, without reruns.
Earlier development runs had child timeouts during concurrent verification. The affected tests passed in isolation.
MinGW GCC 16.2 and MSVC 19.51 each passed 4/4 CTests. On WSL Ubuntu 26.04,
GCC 15.2 and Clang 21.1 with ASan and UBSan each passed 5/5 CTests.
Clang-tidy and Cppcheck passed for project entries on both systems. The Linux directory walker
has one local clang-tidy exception: the single-threaded walker owns its directory stream exclusively.
No vendor files were changed to satisfy project coding rules.

**Not verified:** Linux Pi integration and the manual terminal menu procedure on each platform.
These are required release gates. See [verification](verification.md).
