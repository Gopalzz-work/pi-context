# pi-context

## Session routine

At session start, run `/session-start`. Before the session ends, run `/session-end`.

## Folder map

- `extension/`: Pi loads the five TypeScript files together. There is no native build.
- `.pi/`: share the trim skill, not local settings or MCP connection details.
- `build/`: generated SDK paths; rerun the type check instead of editing them.
- `docs/`: the startup spec replaces the plain Pi spec's original startup exclusion.

## Local checks

Use Node.js 22.19+, Pi 1.10.0, Bun, Node declarations and `tsc` on PATH.
For other install paths set `PI_TEST_PACKAGE` to the absolute Pi package root.
From the repo root, run `bun tests/typecheck.ts` then `bun test tests/integration`.
Baseline: 19 tests. A lower count is a failure.
Use synthetic data and loopback providers only. Never publish request bodies.
Never change trust or global Pi settings. Only save native overrides at a trusted project root.

## Project documents

Read [the handoff](docs/HANDOFF.md) for current work and unverified assumptions.
Use [the glossary](GLOSSARY.md) for project terms.

- [Specification](docs/specs/2026-12-16-plain-pi.md): scope and acceptance criteria.
- [Implementation plan](docs/plans/2026-12-16-plain-pi.md): proposed phases and test gates.
- [Architecture decisions](docs/adr/): proposed design choices and trade-offs.
- [Changelog](CHANGELOG.md): unreleased work.

For local checks and test limits, see [verification](docs/HANDOFF.md#verification).
Target plain Pi only. [ADR 0008](docs/adr/0008-plain-pi.md) supersedes the launcher design.

## Docs index

- Before changing module structure, read [the overview](docs/architecture.md).
- Before changing dependencies, read [STACK](docs/codebase/STACK.md).
- Before moving files, read [STRUCTURE](docs/codebase/STRUCTURE.md).
- Before changing event or save order, read [ARCHITECTURE](docs/codebase/ARCHITECTURE.md).
- Before editing TypeScript, read [CONVENTIONS](docs/codebase/CONVENTIONS.md).
- Before touching providers or storage, read [INTEGRATIONS](docs/codebase/INTEGRATIONS.md).
- Before adding tests, read [TESTING](docs/codebase/TESTING.md).
- Before assessing risk, read [CONCERNS](docs/codebase/CONCERNS.md).
- Before changing startup, read [the startup spec](docs/specs/2026-12-16-project-startup.md).
- Before changing a design choice, read [the ADRs](docs/adr/).
- Before a release, read [the changelog](CHANGELOG.md) and [verification](docs/verification.md).

@docs/architecture.md

## Doc update rules

When you change behaviour, add a line under `Unreleased` in `CHANGELOG.md`.
When you change structure, update `docs/architecture.md`. When you make a design choice, add an ADR.

## Agent skills

### Issue tracker

Use GitHub Issues for specifications and tickets.
See `docs/agents/issue-tracker.md`.

### Triage labels

Use the five default Matt Pocock triage labels.
See `docs/agents/triage-labels.md`.

### Domain docs

Use a single-context layout with one root glossary.
See `docs/agents/domain.md`.
