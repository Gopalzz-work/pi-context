# 0010: Keep compaction separate from chat

## Status

Proposed

## Context

The [plain Pi specification](../specs/2026-12-16-plain-pi.md) requires a separate
summary model without changing the model that replies to the user.

## Decision

Keep the [current hook](../../extension/compaction.ts). Pass Pi's prepared history,
instructions and abort signal to Pi's compaction function. Use the registry for the
selected provider. Cancel if that selection fails or cannot be resolved.

TODO(owner): confirm reason

## Alternatives

- Always follow chat. This is the existing default, but gives no separate choice.
- Switch the chat model. The [plain Pi decision](0008-plain-pi.md) excludes this approach.

## Consequences

The selected provider receives history. The user may need to choose another model
before compaction can continue. [Menu tests](../../tests/integration/menu.test.ts)
check routing and the absence of a second provider request after failure.
