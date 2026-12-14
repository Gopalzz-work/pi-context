# Select resources before Pi starts

## Status

Proposed

## Context

An extension can run code before another extension can disable it.
Hiding a tool can also leave it callable through codemode.

## Decision

Use a C11 launcher to apply resource choices before Pi loads extensions or connects to MCP servers.

### Managed launch

- Find the project from the launch directory. Preserve the working directory and Pi's trust checks.
- Keep the management extension available even when the project disables other extensions.
- Warn about missing resources. Preserve their choices and continue without installing them.
- Prevent disabled extensions from loading and disabled MCP servers from starting or connecting.
- Exclude disabled tools from execution, including calls through codemode.
- Reject conflicting launch arguments. Stop on invalid configuration instead of falling back to global settings.
- If Pi cannot enforce a restriction, stop before the affected resource can run. Identify the resource and the reason.

## Alternatives

A menu that changes tool visibility after startup cannot prevent an extension from running.
Temporary edits to global settings could affect another session.

## Consequences

The following diagnostics and session controls are design requirements, not installed features.

### Diagnostics

Use `pi-context doctor` to diagnose launch problems.
Use `pi-context list` or `pi-context list --json` to inspect the resources.
Use `pi-context explain <resource>` or the details view in `/context` to inspect the effective state and its cause.

### Session boundaries

Separate resource startup from model exposure. A deferred tool may belong to an already connected server.
A lazy server must not connect to populate a menu or estimate token usage.

Apply live changes only where Pi supports them safely. Preserve the current prompt prefix when a change can wait.
Mark changes that require a new launch as pending restart. Show the active state separately from the saved choice.
When another session saves changes, offer to reload or restart. Never change or restart another session automatically.

The original `pi` command remains unchanged. A direct launch bypasses launcher restrictions.
Resource selection is not a security sandbox for code that a user trusts to run.
