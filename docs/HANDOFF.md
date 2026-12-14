# 2026-12-14 — main

## Done

- Set up private [Gopalzz-work/pi-context](https://github.com/Gopalzz-work/pi-context) and the local Git remote.
- Recorded the agent workflow in `CLAUDE.md` and `docs/agents/`, and project terms in `GLOSSARY.md`.
- Wrote `docs/specs/2026-12-14-pi-context.md` and `docs/plans/2026-12-14-pi-context.md`.
- Recorded six proposed decisions in `docs/adr/` and summarized the session in `CHANGELOG.md`.
- Published 18 GitHub issues across seven milestones. Verified 24 native blocking relationships.

## In progress

- Documentation only. No source code, build targets or tests exist. All 18 issues remain open.
- No commits yet. All documents are local and untracked. GitHub has the tickets but not these files.

## Next

These three independent issues are unblocked. Use disposable projects and synthetic data.

1. [#1](https://github.com/Gopalzz-work/pi-context/issues/1): Compare native and managed replay. Include a deliberate prefix mismatch.
2. [#2](https://github.com/Gopalzz-work/pi-context/issues/2): Count forbidden starts, connections and calls, including codemode.
3. [#3](https://github.com/Gopalzz-work/pi-context/issues/3): Test exposure modes separately from lazy MCP connections.

## Gotchas

- Pi loads extensions before an ordinary menu can disable them. Preserve project trust during launch.
- Deferred does not mean disconnected. Compact needs a verified summary mechanism.
- A cache miss and a replay mismatch are different. Never clear caches or rewrite history to mask either.
- Create a branch before the first commit. The plan lists future commands, not available build targets.

## Unverified

- No Pi runtime probes, prefix comparisons, C11 builds or Windows and Linux integration tests ran.
- Provider cache reuse and lazy startup remain unproven. No live-provider tests were authorized.
