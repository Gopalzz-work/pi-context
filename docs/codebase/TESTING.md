# Testing patterns

## 1) Test Stack and Commands

Bun runs the suites with `bun:test` assertions. Node runs Pi and the SDK probes.
See [tool versions](STACK.md) and [host setup](../verification.md).

```sh
bun tests/typecheck.ts
bun test tests/integration
```

For the picker regression alone: `bun test tests/integration/menu.test.ts -t "interactive toggles"`.

## 2) Test Layout

Suites live in [tests/integration/](../../tests/integration/); helpers in
[tests/fixtures/](../../tests/fixtures/). The [type check](../../tests/typecheck.ts)
targets the extension, not the test files. Run both commands.

## 3) Test Scope Matrix

| Scope | Exercised behavior | Evidence |
| --- | --- | --- |
| Focused file tests | Trust, stale writes, rollback, restoration | [startup.test.ts](../../tests/integration/startup.test.ts) |
| Pi process and component tests | RPC drafts, project isolation, MCP, trim, model routing, repeated Enter | [menu.test.ts](../../tests/integration/menu.test.ts) |
| Replay | Compare native and extension requests after reconnect, resume and branching | [prefix.test.ts](../../tests/integration/prefix.test.ts) |
| Manual release check | Real terminal, search, themes and model selection | [Verification](../verification.md#interactive-check-before-release) |

## 4) Mocking and Isolation Strategy

[withHost](../../tests/fixtures/pi-host.ts) creates a temporary home, project and agent
directory and removes them in a finally block. The [provider](../../tests/fixtures/provider.ts)
and [MCP server](../../tests/fixtures/mcp-server.ts) listen on loopback.
[Session replay](../../tests/fixtures/session.mjs) uses the installed SDK.
If the Pi package check fails, verify `PI_TEST_PACKAGE` points to the package, not its parent.

## 5) Coverage and Quality Signals

At `e0b0c36`, `bun test tests/integration` passed 19 tests: 12 menu, 2 prefix, 5 startup.
[CI](../../.github/workflows/ci.yml) requires at least 19 passing tests on each OS.
It excludes skipped and filtered cases from the JUnit count. It does not measure percentage coverage.
[The picker probe](../../tests/fixtures/menu-focus.mjs) sends keys to a component;
it does not establish how a real terminal displays it.

## 6) Evidence

- [Host lifecycle](../../tests/fixtures/pi-host.ts) and [CI matrix](../../.github/workflows/ci.yml)
- [Replay comparison](../../tests/fixtures/replay.ts) and [release checks](../verification.md)
