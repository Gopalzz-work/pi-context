# pi-context — project resource selection and prompt stability

Status: design for review. Target: Pi 1.10.0 on Windows first, then Linux.

## Goal

Select installed Pi resources per project without changing global settings, other sessions or unrelated caches.
Reduce initial model context without losing access to permitted tools or needlessly changing the prompt prefix.

Use the [glossary](../../GLOSSARY.md) and decisions on [C11](../adr/0001-c11-core-and-typescript-bridge.md),
[launch isolation](../adr/0002-pre-start-resource-isolation.md) and [precedence](../adr/0003-layered-project-configuration.md).
The launcher does not replace `pi`, install packages, sandbox trusted code or guarantee provider cache hits.

## Acceptance criteria

### AC1 — Scope and trust

- `pi-context` starts Pi with the original working directory and compatible arguments, including resume and non-interactive use.
- Resolve the nearest Git working tree, including nested repositories and separate worktrees. Otherwise use the nearest ancestor with a context file.
- Without a configuration, preserve normal resource behaviour and offer `/context`. Do not write files on startup. Outside Git, confirm the proposed root before the first save.
- Treat project choices as data, never commands. Preserve Pi's trust checks, including when resolving a root above the working directory. Never turn untrusted paths into trusted command-line extensions.
- An ordinary `pi` launch remains unchanged. Two managed projects must work simultaneously without sharing mutable selection state.

### AC2 — Configuration and saves

Use versioned JSON and a matching JSON Schema. Follow ADR 0003 for both filenames and precedence.
Support category defaults and qualified exceptions. Use portable source identifiers or project-relative references in shared choices.
Never persist secrets. Keep machine-specific paths in personal overrides. Reject duplicate keys, contradictory choices, unknown fields and unsupported versions.

Default to personal changes. Show the target file before saving. Ask before editing `.gitignore`.
Warn if a personal file is tracked or not ignored. Never silently publish personal settings.
Detect stale writes under a lock. Offer review or reload instead of overwriting changes. Use atomic replacement and preserve the previous valid file on failure.

### AC3 — Discovery and identity

Discover packages, extensions, MCP servers, skills, prompts, themes and built-in, extension and MCP tools.
Use installed metadata first. Refresh without running disabled code or connecting to lazy servers. Show unknown inventories as unknown, not empty.
Use a qualified ID per kind, source and original name. Map it to Pi's actual runtime identifier, not a display label or prefix guess.
Reject ambiguous selections with candidates. Never resolve a collision by discovery order.
Warn about a missing resource, preserve its choice and continue only if all restrictions remain enforceable.

### AC4 — Isolation

Disabled parents block their children without erasing child choices. Keep the manager available in managed launches.
Disabled extensions must not execute. Disabled servers must not start or connect. Disabled tools must not execute directly, through search or through codemode.
Keep restrictions in force on reload, resume and branch changes. Reject conflicting arguments, invalid configuration and unsupported restrictions before affected code runs.
Report the reason and a corrective action. Never fall back to a less restrictive launch.
Do not edit native settings, MCP definitions, session history or Pi caches to implement a selection, even temporarily.

### AC5 — Modes and startup

`inherit` delegates to the next priority. `enabled` uses the resource's normal exposure. It does not force full exposure.
Show only applicable choices. A category default is not a disabled parent.

| Choice | Required behaviour |
| --- | --- |
| Disabled | Exclude the resource as in AC4. Merely hiding it does not qualify. |
| Compact | Supply a stable short description and a way to obtain details without a full initial schema. |
| Deferred | Omit the individual declaration until discovery. A namespace may remain visible. |
| Full | Make the complete declaration available immediately. |

For tools, verify native direct and deferred exposure. Compact needs a separate summary mechanism, not just a renamed codemode setting.
Use the server's exposure as the default for its tools. Allow individual exceptions within an enabled server.
Pi normally advertises skills by name and description. Do not claim full or deferred skill support without proving the distinct behaviour.
Packages and extensions control loading. Select themes by name. Do not offer meaningless exposure settings.

MCP startup is separate: eager connects at startup, lazy connects on first use. Test lazy startup before offering it.
Detect combinations that require unavailable metadata, such as a full schema from a disconnected server. Explain the conflict instead of connecting early.

### AC6 — Stable prefixes and cache integrity

- With identical inputs, preserve the exact request prefix that pi-context controls: instructions, resource summaries, ordered declarations and schemas. Preserve Pi's ordering for unchanged native resources.
- Resolve asynchronous discovery before publishing a selection. Order manager-generated entries deterministically by qualified ID. Never use arrival order, locale, timestamps, UI state or random identifiers in model-visible content.
- Opening, searching, refreshing or cancelling the menu, estimating tokens and saving an equivalent configuration must not alter the active prefix. Do not re-register unchanged tools or rewrite prior turns.
- Keep prefix-changing edits pending until a new managed launch by default. Show the running and saved states separately. A pending disable is not enforced in the running session.
- Freeze the manager's summaries, aliases and hidden declarations for the session. In Pi 1.10.0 a changed hidden set can filter earlier turns too. Never inject per-turn status into the system prompt.
- Leave replay to Pi. Preserve previous calls, IDs, names, namespaces, completion status, results and ordering across reconnects and resumes. Never reconstruct history from the current inventory.
- Compare intentional tool activation with an equivalent native Pi control. Use native append-only changes where supported. If a manager action would require a full checkpoint, defer it instead of silently changing the prefix.
- If a new restriction conflicts with a saved session, refuse an unsafe resume. Offer a fresh session without altering the original. Never preserve cache reuse by allowing a blocked tool.
- Never clear, migrate or rewrite provider keys, Pi caches, package stores or session files. Do not share private data across projects. Do not log prompts, schemas, secrets or tool arguments in diagnostics.
- Compare actual serialized request sections with synthetic data. Detect the first differing section and offset, not just equal token counts. Cover repeated turns, restart, resume, reordered discovery, lazy connection and concurrent projects. Include a deliberate mismatch to prove the detector works.

Treat a replay `prefix_mismatch` and a cache miss as separate signals. Do not change Pi's notice, retention or warming settings.
A provider can evict cached data or change routing. An intentional change to declarations, instructions, model or history can also reduce reuse. The release criterion is no unintended divergence caused by pi-context, not a guaranteed hit rate.

### AC7 — Controls and diagnostics

Provide a searchable `/context` menu with category counts, current scope, modes, details, manual refresh, save and cancel.
Show inherited choices, blocked parents, unavailable resources, protected resources and pending restarts.
Apply safe live changes only in the initiating session. Offer reload or restart for external changes. Never restart automatically.

Provide `pi-context list`, `list --json`, `explain <resource>` and `doctor`. Report the matching ID, source, winning layer and any enforcement limitation.
Keep estimates in the UI. Compare estimated declaration tokens with full exposure for the same inventory. Identify missing data and distinguish estimates from measured cache use.

### AC8 — Delivery gates

Use CMake, portable ISO C11 and the local `c-cpp-skills` checks. Limit TypeScript to Pi integration and tests that exercise Pi.
Run deterministic offline tests on Windows and Linux. Test Pi compatibility before implementing the full menu.
A failed isolation or prefix test blocks release. An unsupported optional capability must be unavailable, never silently approximated.
