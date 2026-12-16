# pi-context module map

Pi loads [the extension](../extension/index.ts) into its own process.
Pi owns trust, resource loading, live connections and the conversation.
The extension changes what the current session can use. A confirmed project save can
also change what Pi loads on the next start.

| Module | Responsibility | Local dependencies |
| --- | --- | --- |
| [index.ts](../extension/index.ts) | Register `/context`, report command name collisions and translate save errors into notifications. | plain, startup |
| [plain.ts](../extension/plain.ts) | Build the inventory, edit a draft, apply filters and handle Pi events. | compaction, preferences, startup |
| [compaction.ts](../extension/compaction.ts) | Pick a model and pass Pi's prepared history to the selected provider for summaries. | preferences |
| [startup.ts](../extension/startup.ts) | Plan changes to package and MCP settings; check previously managed entries. | preferences |
| [preferences.ts](../extension/preferences.ts) | Resolve the project, hash resource keys, validate and replace files, and attempt rollback on failure. | Node built-ins only |

## What changes when?

- **Toggle:** edit the draft. **Cancel** discards it. **Back** keeps it.
- **Apply:** use the draft in this session. It does not stop a server or unload code.
- **Save for project:** confirm the scope, save private preferences and apply the draft.
  At a trusted project root, this can also write native overrides. Restart in that folder.
- **Compaction:** use Pi's default unless a separate summary model is selected.
  A failed selection does not fall back to a different provider.

See the [traced save flow](codebase/ARCHITECTURE.md), [configuration](configuration.md)
and [integration boundaries](codebase/INTEGRATIONS.md). The [plain Pi decision](adr/0008-plain-pi.md)
supersedes the launcher; [project overrides](adr/0009-native-project-overrides.md) retain Pi's startup process.
