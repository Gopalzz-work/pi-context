# pi-context

Choose which tools and skills Pi sees and which model summarizes long conversations.
This is a plain Pi **1.10.0** extension. No separate launcher or build is required.

## Install

Copy these files from `extension/` into `~/.pi/agent/extensions/pi-context/`:

- `index.ts`
- `plain.ts`
- `preferences.ts`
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
MCP Servers, Tools, Prompts or Themes. Filters do not stop connections or unload code.

See [configuration](docs/configuration.md), [compatibility](docs/compatibility.md) and
[offline verification](docs/verification.md).
