# pi-context

Choose which tools and skills Pi sees and which model summarizes long conversations.
This is a plain Pi **1.10.0** extension. No separate launcher or build is required.

## Requirements

Pi **1.10.0** loads the TypeScript extension directly. You don't need Bun or a
compiler to use it. The tagged alpha includes an older launcher; use the plain
Pi files from this checkout together.

## Install

Copy these files from `extension/` into `~/.pi/agent/extensions/pi-context/`:

- `index.ts`
- `plain.ts`
- `preferences.ts`
- `startup.ts`
- `compaction.ts`

For the optional recommendation skill, copy [the trim-context folder](.pi/skills/trim-context/)
to `~/.pi/agent/skills/trim-context/`. Start Pi or use `/reload`.
To try the extension from a trusted checkout instead, run `pi -e ./extension/index.ts`.

**Upgrading:** Replace the old extension files together. The old `menu.ts` is no longer needed.
Existing plain Pi preferences still work. This extension does not read or enforce former launcher restrictions.
Check Pi startup settings before opening any project that relied on them.

## Choose a compaction model

1. Open **/context → Compaction model**.
2. Select a provider and model. That provider receives conversation history for summaries.
3. Choose **Apply** for this session or **Save for project** for future sessions too.
4. Use **/context status** to check the active and saved models.

Pi uses the selection for `/compact` and automatic compaction. It does not switch the chat model.
Choose **Follow chat model** to restore Pi's default. If the selected model is unavailable or fails,
compaction stops instead of silently sending a summary request to a different model.

## Trim the prompt

Ask `/skill:trim-context What can I trim for backend work?` The skill ranks candidates and
explains what you would lose. Ask it for a draft for the items you approve.

For example, if a skill named `cad-drawing` is active, enter `/context trim skill:cad-drawing`.
Review the list, choose **Continue**, then **Apply**. **Cancel** discards the draft.

For individual changes, open **/context**. Search by name or browse Packages, Extensions, Skills,
MCP Servers, Tools, Prompts or Themes. **Apply** changes only the current session.

To remove a package's commands or stop an MCP connection at startup:

1. Start Pi at the trusted project root.
2. Disable the item under **Packages** or **MCP Servers**.
3. Select **Save for project**. Review the project files in the confirmation.
4. Restart Pi in the same folder. To undo, enable the item, save and restart again.

See [configuration](docs/configuration.md), [compatibility](docs/compatibility.md) and
[offline verification](docs/verification.md).

## Build and test

There is no build step. For development, use Node.js 22.19 or later, Pi 1.10.0,
Bun, TypeScript (`tsc` on PATH) and Node type declarations. If Pi is installed
outside the default location, set `PI_TEST_PACKAGE` to the absolute path of the
Pi package that contains `package.json` and `dist/`.

Run from the repository root:

```sh
bun tests/typecheck.ts
bun test tests/integration
```

The tests use temporary projects and loopback servers, not your provider account.
See [Contributing](CONTRIBUTING.md) for the test environment and
[Architecture](docs/architecture.md) for the module map.

## License

[MIT](LICENSE).
