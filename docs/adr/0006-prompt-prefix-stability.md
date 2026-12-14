# Preserve the active prompt prefix

## Status

Proposed

## Context

Pi 1.10.0 can apply the current hidden declarations to earlier turns.
Changing earlier input can disrupt replay or reduce cache reuse.
A provider cache miss alone does not prove a replay mismatch.

## Decision

Keep manager-generated summaries, names and ordering stable for the session.
Let Pi replay its own history. Keep UI state and token estimates out of model input.
Defer prefix-changing edits until a new managed launch by default.
Refuse an unsafe resume rather than restore a prohibited tool.

## Alternatives

Rebuilding declarations on every turn could alter earlier input.
Clearing caches would not repair changed history and could affect other projects.

## Consequences

Distinguish running choices from saved choices. A pending disable is not yet active.
Compare serialized request sections before and after no-op actions, reconnects and resumes.
Include deliberate changes to prove that the comparison detects mismatches.
Block release on unintended divergence. Provider cache hits cannot be guaranteed.
