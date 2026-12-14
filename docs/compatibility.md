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
