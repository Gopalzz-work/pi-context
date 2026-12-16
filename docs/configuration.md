# Inspect project choices

Use the [version 1 schema](../schemas/context.schema.json) for editor validation.
Associate the schema in the editor. Do not add a `$schema` field to a configuration file.
The C reader also rejects duplicate keys and files larger than 1 MiB.

- The [shared example](../examples/context.json) inherits native settings.
- The [personal example](../examples/context.local.json) exercises restrictions.
  It is a validation example, not permission to launch. This build stops before Pi if a restriction is not enforceable.

Use `pi-context doctor` before launch. It checks both files and the configured Pi and bridge paths.
It does not run Pi, check provider accounts, install a package or contact an MCP server.
A message such as `defaults item 2` refers to the second member of that object in file order.
The report does not repeat arbitrary input. Exit 0 means the offline checks passed.
Exit 2 means the launcher stopped. Exit 3 indicates a diagnostic output failure.

Use `pi-context explain tool:builtin:read` to inspect the winning layer.
The ID has three parts: kind, source and original name. See [precedence](adr/0003-layered-project-configuration.md).
Only known native facts have a winning layer. The built-in tool report uses the launch directory,
saved trust, global policy and `defaultTools`. It does not simulate extension trust handlers or per-launch overrides.
Native tool activation alone does not prove that a tool cannot execute.

An enabled but absent built-in tool with no other choices produces a warning.
Its saved entry stays intact. An unverified restriction blocks launch, even for an unavailable resource.
Do not start ordinary Pi to bypass a restriction.

## Managed launches

Run `pi-context doctor`, then start `pi-context` in the project.
Use `list --json` to find the exact resource ID. An enabled exception overrides a disabled
category default, but not a disabled package or Pi's project trust decision.

Use a single explicit enabled theme to choose the initial interactive theme.
To switch themes, disable the old theme and enable the new one in the same save.
The editor and the save command reject conflicting initial themes before writing either file or updating Git ignore rules.
They check the combined choices and, for shared saves, the shared choices without personal overrides.
A missing theme produces a warning. Duplicate theme names block a selection.
Use only state choices for skills, prompts, themes, packages and extensions.
Use `eager` for a server that should connect at startup. Pi 1.10.0 cannot provide lazy startup.

Do not pass resource overrides, package commands or a different agent directory on the managed command line.
Set the native agent directory before starting the launcher. The internal plan carries local paths;
do not publish it. See [compatibility](compatibility.md) for limits.

## Plain Pi

With the [extension installed](../README.md#use-with-plain-pi), run `pi` and open `/context`.
Choose a group or use Search. Select items to toggle them. An asterisk marks a staged edit.
Enable all and Disable all affect the current group members. A parent filter takes precedence
over individual choices. Back keeps the draft. Refresh updates the inventory, for example after
an MCP server connects. The token estimate counts approximately one token per four UTF-8 bytes
of selected full tool schemas. It is not a provider usage measurement.

- **Apply** changes this session. **Cancel** discards the draft. **Save for project** also restores
  the choices when Pi starts or reloads here. Review the project path before confirming.
- **Settings → Reset to Pi defaults** stages removal of the overrides. Save to make this permanent.
  Use `/context status` to see active tools and override counts.
- Personal preferences live under `~/.pi/agent/pi-context/` (or the selected Pi agent directory).
  Files use a hash of the Git worktree root. Outside Git, the nearest folder with `.pi/settings.json`,
  `.pi/context.json` or `.pi/context.local.json` defines the project. Otherwise Pi uses the launch folder.
  The extension does not edit these files. If another session saves first, reload and review your changes.

Package filters cover known tools, skills and prompt templates. Extension and MCP filters cover
registered tools, including calls through Pi's nested tool API. Indirect tools can remain visible
in discovery. Skills are removed from the next structured prompt. Disabled skill and template
commands are intercepted before expansion. Their autocomplete entries can remain visible.
Themes use the interactive UI. Select one theme rather than toggling a whole group.

The inventory uses Pi's reported sources and commands. Extensions with no commands or tools
may not appear. Entries without controllable resources are view only. Filters cannot unload code,
stop hooks, grant trust or prevent a connection. Use `/mcp` for connections or `pi config` and
a restart for startup changes. Plain preferences are separate from managed restrictions.
The rest of this guide describes managed sessions.

## Managed editor

Open `/context`. If another extension uses that name, Pi assigns a suffix.
Use the command shown in the **Project choices** notification. Add `status` to inspect pending changes.
Search by name or source, or choose a category to see its members. Refresh repeats read-only discovery.
The menu reports only the tool registrations it can identify. Unknown tool counts do not mean zero tools.

Personal scope is the default. Select **Switch to shared** before editing to change the team file.
Select a resource or default, choose an action and continue in the same list.
Use **Back** to edit another category without losing the draft. **Undo last** removes the last action.
**Save** shows the destination and all actions in order. Confirm once to save the batch.
Decline to continue editing. **Cancel** at the main menu discards the draft.
Refresh and scope changes are available only with an empty draft.
Disabling a rule clears its local exposure and startup fields. It does not erase any child preferences.
If a concurrent edit prevents a save, choose **Reload** and reapply your choice to the new revision.

The editor does not restart Pi. A saved disable is not enforced in the current session.
Start a new managed launch for the change to take effect. Use `--no-session` if the launcher
refuses an incompatible history. Keep the old session file; do not clear caches.

## MCP exposure

Choose `full` to declare the schema immediately, `deferred` to discover it through tool search,
or `compact` to publish a short description and an on-demand codemode lookup.
An individual MCP tool can override its server. `inherit` leaves a lower-layer choice intact.
A disabled parent still blocks its tools. Exposure does not change when a server connects.

This adapter verifies explicit exposure for MCP servers and their tools only.
Keep codemode in normal mode with a zero inline budget. Do not disable the discovery route.
The launcher refuses an incompatible mode or registration instead of publishing a different declaration.
If a server does not become ready, check its native configuration, then start a fresh session.

## Offline inventory

Use `pi-context list` or `pi-context list --json` to refresh. Discovery reads local metadata only.
It never loads an extension, starts a server or installs a package. The manager sorts IDs by byte value.
Pi retains control of its native order. An unavailable ID keeps its saved choice.

The inventory covers conventional folders, plain local paths and managed npm and Git package folders.
It checks saved project trust before reading project resources. Unsupported globs, redirected paths
and unsupported package sources can make the inventory incomplete. Use simple scalar skill frontmatter.
A server or extension with no live registration data has an **unknown** tool list, not an empty one.

The bridge can pipe a JSON map to `list --bindings`. Keys are parent IDs and values are maps
from original names to measured registration names. An empty map means a measured empty list.
The command does not cache this input, interpret it as authority to launch, or accept tool arguments.

### Estimated declaration size

The report compares the selected and Full sizes for the same known tools.
A binding may provide `registered`, `fullBytes` and `compactBytes` instead of the registered name alone.
Send only UTF-8 byte counts, never descriptions, schemas, arguments or prompts. The estimator rounds each
size up to a multiple of four bytes and counts one token per four bytes. Deferred declarations count as
zero before activation. This estimate excludes shared namespace overhead and later tool calls.

A null estimate means the inputs do not support a comparison. An incomplete estimate covers only
the known subset. Unsupported choices do not contribute savings. These are not measured cache hits.

## Resource identity

Use `explain <name>` for an exact short name or a full ID. If the name is ambiguous, choose one of the listed IDs.
For example, `tool:global/server/example:check` belongs to `server:global:example`.
A package member uses a source such as `global/pkg/extras`. IDs do not include checkout paths.
A registered name is not a portable ID. The Pi adapter records the actual name at registration.

Read `state` for the resolved preference and `effective` for the result after parent checks.
A disabled package, extension or server blocks its children. The `blockedBy` field identifies the parent.
Selecting a child cannot enable its parent. A category default is a preference, not a parent.

## Save protocol for editors

Start `pi-context save` in the project for personal overrides. Only `save --shared` selects the shared file.
Read the destination and warnings through the `READY:` line. Confirm the destination with the user.
Send the following to standard input. End each header line with LF.

1. Send `cancel` to stop without changes. Otherwise send `confirm-root` for the first save outside Git.
   For other saves send `save`. If offered, send `save-ignore` instead only with the user's consent.
2. If the file was absent when editing started, send `new`.
   Otherwise send `existing N`, where N is the decimal byte count of the original file.
   After the line break, send exactly those original bytes, including any trailing newline.
3. Send the replacement JSON immediately, with no separator. Close standard input.
   Supply only version 1 choices. Do not put secrets in IDs or send native settings.

For example, the first personal save outside Git can use `confirm-root\nnew\n{"version":1}`.
Exit 4 means the project changed or the lock was unavailable. Review the file, reload and reapply the edit.
Do not retry with a fresh revision and stale choices. Exit 2 means the save failed. Exit 3 means the preview or diagnostic failed.

The lock coordinates pi-context writers. It does not lock out unrelated editors.
The command checks the original bytes again under the lock. A byte-identical save skips replacement.
The save never launches Pi or applies choices to a running session.

Git ignore consent covers both `/.pi/context.local.json` and `/.pi/.pi-context.tmp`.
If `.pi/.gitignore` exists, review its rules manually. The editor cannot override nested rules from the root.
The ignore update is a separate atomic replacement before the configuration write.
If the second step fails, the ignore rules remain. Check Git status before staging files.
If a save stops with a temporary file present, inspect it privately and move it out of the project before retrying.
Do not commit a temporary file. An ignore rule does not untrack a file.
Both systems use the same exclusive `.pi/.context.lock` marker. An interrupted Linux save can leave this marker.
Before removing a stale marker, confirm no Windows or Linux writer still holds it.
