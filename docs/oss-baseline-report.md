# pi-context OSS baseline

The baseline run prepared local changes on `docs/oss-baseline` without committing, pushing or tagging. The owner subsequently authorized publication through a pull request.

## Files written

- Updated `README.md`, `CLAUDE.md`, `docs/HANDOFF.md`, `CHANGELOG.md`, `.gitignore` and `.github/workflows/ci.yml`.
- Added `LICENSE` (MIT), `CONTRIBUTING.md`, `.editorconfig`, `docs/architecture.md`, `docs/adr/0010-compaction-routing.md`, `docs/adr/0011-managed-restore.md`, the seven guides below and `docs/oss-baseline-report.md`.
- No source or test changes. The local Pi settings and MCP configuration remain ignored.

## Guide results

All seven files under `docs/codebase/` passed the core-section, evidence and local link checks.

| Guide | Verified against |
| --- | --- |
| `STACK.md` | Pi and tool versions, SDK paths, compiler settings and CI |
| `STRUCTURE.md` | Tracked layout, install list and command registration |
| `ARCHITECTURE.md` | Session hooks, draft, confirmation, write order and restart |
| `CONVENTIONS.md` | Module imports, naming, errors and tests |
| `INTEGRATIONS.md` | Provider routing, credentials, project files and failure handling |
| `TESTING.md` | Three suites, temporary projects, loopback providers and manual checks |
| `CONCERNS.md` | History counts, trust limits, restoration and unmeasured performance |

## Intent, version and open items

- The launcher in `docs/specs/2026-12-14-pi-context.md` is historical. `docs/adr/0008-plain-pi.md` supersedes it; `extension/index.ts` registers a Pi command directly.
- `docs/specs/2026-12-16-plain-pi.md` excludes startup changes. `docs/specs/2026-12-16-project-startup.md` explicitly replaces that exclusion. `extension/plain.ts` and `extension/startup.ts` gate native writes on confirmation at a trusted project root.
- No version conflict found. The only tag is `v0.1.0-alpha.1` (2026-12-16). The current extension has no build version; Pi 1.10.0 is its host, not its release number.
- Six TODOs: four handoff prompts and two proposed ADR reasons. No unresolved guide questions.

## Verification and next actions

- PASS: `bun tests/typecheck.ts`, `bun test tests/integration` (19 passed, 0 failed), `git diff --check` and `actionlint .github/workflows/ci.yml`.
- Gitleaks reported no findings in the scanned remote history, issue and PR text. This is not a guarantee that all public metadata is free of personal information.
- The baseline run did not trigger GitHub Actions or run interactive terminal checks or live provider tests. Source alone cannot establish hardware, rig or field behavior.
- Review the draft decisions and complete the handoff. Run the interactive checks in `docs/verification.md` before a release.

Synced at: e0b0c3685369f95414dc4ae95ba69a07ab55fc0e
