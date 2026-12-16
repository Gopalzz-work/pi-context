# Project preferences

Open `/context`. If another extension uses that name, Pi assigns a suffix. Use the command
shown in the **Project choices** notification, including the suffix for `status` or `trim`.

## Resource filters

Choose a group or use **Search**. Select an item to toggle it. An asterisk marks a staged change.
**Enable all** and **Disable all** affect current group members. A parent filter takes precedence
over individual choices. **Back** keeps the draft. **Refresh** updates the inventory after a server connects.
For themes, choose one theme in interactive Pi.

The token estimate counts about one token per four UTF-8 bytes of selected full tool schemas.
It does not measure provider usage, skill text, conversation history or cache hits.

### Draft a trim

Use `/context trim tool:name skill:name` with one or more exact, case-sensitive names.
Use letters, digits, underscores, dots and hyphens. The command stages filters, not toggles.
It rejects the entire draft for an unknown, duplicate, inactive or blocked target, or for the trim skill itself.
Use the regular menu for names that require disambiguation. The command does not apply or save preferences automatically.

## Compaction

**Compaction model** lists the session's scoped models or, without a scope, Pi's available models.
The picker omits virtual routers because they can send history to a different provider.
Choose a provider that may process the conversation. Check that the model can accept the history.
Pi still decides when to compact, which messages to summarize and which recent messages to keep.
The selection applies to automatic compaction and `/compact [instructions]`, not to chat or branch summaries.

If Pi cannot read preferences, select a model or **Follow chat model** before compaction.
If compaction fails, check provider access and context capacity. Select another model or **Follow chat model**.
Use `/context status` to compare the active model with the saved one.

## Save and undo

- **Apply** changes this session. **Cancel** discards the draft.
- **Save for project** applies and saves the complete draft, including earlier session changes.
  Check the project path, files and model before confirmation. If another session saves first, reload and review again.
- Restore individual choices to undo a change. **Settings → Reset to Pi defaults** stages removal of all overrides,
  including the compaction model. Save to make the reset permanent.

### Project startup

Start Pi at the trusted project root. **Save for project** writes package filters to `.pi/settings.json`
and configured server overrides to `.pi/mcp.json`. A user-level server needs only `{"enabled": false}`.
Pi keeps its connection details in your agent directory. Package filters can include local paths.
Review these files before sharing them. Restart Pi in the same folder to use the overrides.

An existing private filter does not change startup automatically. Open `/context` and select **Save for project** to migrate it.
Outside a trusted project root, saves are private only. Return to the trusted root to remove a managed startup override.
Pi reads native files from its launch folder, not from a parent worktree.

Individual tool, skill, prompt, extension and theme choices stay private. So do temporary packages,
servers registered only by extensions, and the compaction model. **Apply** never unloads code or stops a connection.

### Private preferences

Personal preferences live under `~/.pi/agent/pi-context/` or the selected Pi agent directory.
The file name is a hash of the Git worktree root. Outside Git, the nearest folder with
`.pi/settings.json` defines the project. Otherwise Pi uses the launch folder.
The file stores hashed resource keys, undo information for startup overrides and the selected provider/model ID. It contains no provider credentials.
