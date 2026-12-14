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

These are controls, not a managed launcher. Reject unsupported selections.
Linux, individual MCP exclusions and the release matrix still need separate checks.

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
