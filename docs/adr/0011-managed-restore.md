# 0011: Restore only unchanged managed entries

## Status

Proposed

## Context

A project save can change native files shared with other editors.
The [startup specification](../specs/2026-12-16-project-startup.md) requires undo
without replacing unrelated settings or copying inherited credentials.

## Decision

Keep an entry signature and its prior shape in [private preferences](../../extension/preferences.ts).
On restore, [startup planning](../../extension/startup.ts) checks the current entry
against that signature. Stop on a conflict rather than restoring over another edit.

TODO(owner): confirm reason

## Alternatives

- Keep only private runtime filters. They do not change the next startup.
- Restore a whole file snapshot. That could undo unrelated edits.

## Consequences

An edited managed entry needs review. A missing override may be recreated on save.
Replacement is per file; recovery after a write error is best effort.
See [startup tests](../../tests/integration/startup.test.ts).
