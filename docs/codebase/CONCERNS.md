# Codebase concerns

## 1) Top Risks (Prioritized)

| Priority | Risk and impact | What to check |
| --- | --- | --- |
| 1 | A separate summary provider receives conversation history. | Check the provider before confirming in [the picker](../../extension/compaction.ts). |
| 2 | Runtime filtering does not stop live servers or remove loaded code. | Check [startup scope](../configuration.md#project-startup), restart in the same folder and inspect `/mcp`. |
| 3 | An interrupted save can leave settings out of sync. | Inspect project files after a rollback warning from [index.ts](../../extension/index.ts). |

## 2) Technical Debt

[plain.ts](../../extension/plain.ts) combines inventory, menu state and event handling.
A picker change can affect both terminal and RPC workflows; run [menu tests](../../tests/integration/menu.test.ts).
At `e0b0c36`, `wc -l extension/*.ts` showed no module over 500 lines (largest: 425).
`git grep -nE 'TODO|FIXME|HACK' -- extension` found no markers. Neither measurement proves correctness.

## 3) Security Concerns

[Startup planning](../../extension/startup.ts) checks ownership signatures and rejects
certain credential-bearing inherited package URLs. It is not a general secret scanner.
Project settings can contain paths and existing server details. Keep local files out of commits.
[Preferences](../../extension/preferences.ts) uses hashes for identifiers, not encryption.

## 4) Performance and Scaling Concerns

[The menu loop](../../extension/plain.ts) filters the inventory and recalculates the schema
estimate after each selection. Larger inventories increase that work. This is a code path,
not a measured slowdown. Profile a large inventory before adding caches.

## 5) Fragile/High-Churn Areas

At the baseline, `git log --since=2026-09-18 --no-merges --name-only --format= -- extension/ tests/`
showed 7 changes to `extension/index.ts`, 6 to `tests/integration/menu.test.ts` and 4 to
`extension/plain.ts` through 2026-12-16. The range includes launcher removal. Counts
indicate where to check interactions, not defects. Test both cancel and apply.

## 6) `[ASK USER]` Questions

None. The [startup specification](../specs/2026-12-16-project-startup.md) resolves the
older startup exclusion. The manual terminal check is a verification task, not a design decision.

## 7) Evidence

- [Trust and rollback tests](../../tests/integration/startup.test.ts)
- [Compatibility limits](../compatibility.md) and [test gaps](TESTING.md)
