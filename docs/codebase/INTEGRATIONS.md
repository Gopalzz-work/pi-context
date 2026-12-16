# External integrations

## 1) Integration Inventory

| System | Purpose and dependency | Access | Evidence |
| --- | --- | --- | --- |
| Pi host and TUI | Required for the interactive picker; RPC uses standard dialogs | Pi supplies the extension context | [plain.ts](../../extension/plain.ts) |
| Model provider | Receives history when a separate compaction model is used | Pi's model registry resolves credentials | [compaction.ts](../../extension/compaction.ts) |
| MCP servers | Optional tool providers; Pi owns connections | Server definitions remain in Pi configuration | [startup.ts](../../extension/startup.ts) |

## 2) Data Stores

[preferences.ts](../../extension/preferences.ts) uses a JSON file under the agent's
`pi-context/` directory, named by a hash of the project root. It holds choice keys,
the model ID and restoration markers. A Git root takes precedence over the nearest
`.pi/settings.json`; otherwise the launch directory is the fallback.

[Startup planning](../../extension/startup.ts) can change project `.pi/settings.json`
and `.pi/mcp.json`. Agent settings provide inherited entries; they are not write targets.
No database or queue is involved.

## 3) Secrets and Credentials Handling

An inherited server needs only an enable flag in the project. An existing local definition
may already contain sensitive values. Package filters can disclose local paths.
Review files before sharing; see [configuration](../configuration.md#project-startup).
The [test host](../../tests/fixtures/pi-host.ts) uses synthetic credentials.
Production credential rotation is outside this extension.

## 4) Reliability and Failure Behavior

[Compaction](../../extension/compaction.ts) passes Pi's abort signal through. It does not add
its own retry, deadline or alternate provider. An unavailable selection cancels compaction.
[Preferences](../../extension/preferences.ts) checks file size, type and previous contents.
On failure it tries to restore files still matching its writes; it cannot promise crash recovery.

## 5) Observability for Integrations

Use `/context status` for counts and model choices and `/mcp` for live connections.
The menu's schema estimate is not a provider bill or cache metric.
See [compatibility](../compatibility.md) and [configuration](../configuration.md).
The extension does not add a metrics or tracing backend.

## 6) Evidence

- [Model routing and failure tests](../../tests/integration/menu.test.ts)
- [Configuration preservation tests](../../tests/integration/startup.test.ts)
