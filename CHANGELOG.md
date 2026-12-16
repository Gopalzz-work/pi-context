# Changelog

Changes are grouped by release following [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Choose a separate model for manual and automatic compaction. Apply it for one session or save it for the project.
- Ask `/skill:trim-context` for recommendations. Review a tool and skill draft with `/context trim`.
- Group resources in `/context`. Apply temporary filters or save package and MCP server overrides in trusted projects.
- Check resource filtering, replay and compaction with Pi 1.10.0 and loopback providers.

### Fixed

- Keep the selected resource highlighted when a toggle adds or removes Apply and Save.
- Keep request data out of menu assertion failures and fail CI if fewer than 19 integration tests pass.

### Removed

- Removed the managed launcher, C build, SDK bridge and shared configuration. Plain Pi filters do not enforce startup restrictions.

## [0.1.0-alpha.1] - 2026-12-16

### Added

- Select multiple tools for the current session in plain Pi.
- Discover resources, review declaration estimates and save batches of project choices in the former launcher.
- Check project boundaries, resource isolation and prompt replay with offline Pi tests.

### Fixed

- Reject conflicting initial themes before replacing saved choices.

[Unreleased]: https://github.com/Gopalzz-work/pi-context/compare/v0.1.0-alpha.1...main
[0.1.0-alpha.1]: https://github.com/Gopalzz-work/pi-context/tree/v0.1.0-alpha.1
