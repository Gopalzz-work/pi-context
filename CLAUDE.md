# pi-context

## Project documents

Read [the handoff](docs/HANDOFF.md) for current work and unverified assumptions.
Use [the glossary](GLOSSARY.md) for project terms.

- [Specification](docs/specs/2026-12-14-pi-context.md): scope and acceptance criteria.
- [Implementation plan](docs/plans/2026-12-14-pi-context.md): proposed phases and test gates.
- [Architecture decisions](docs/adr/): proposed design choices and trade-offs.
- [Changelog](CHANGELOG.md): unreleased work.

For current build commands and test limits, see [verification](docs/HANDOFF.md#verification).
Apply the c-cpp checks to project code and tests only. Define third-party targets in `vendor/CMakeLists.txt`.
Build and link those targets, but keep them out of the project compilation database.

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
