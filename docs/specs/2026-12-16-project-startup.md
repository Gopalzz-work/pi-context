# Project startup overrides

Goal: Make confirmed project saves control native Pi 1.10.0 startup. This replaces the startup exclusion in the plain Pi specification.
Do not change the launcher, trust decisions, global files, or active connections.

1. Save package filters in `.pi/settings.json` and file-backed server filters in `.pi/mcp.json` for trusted projects.
   After restart, Pi must omit disabled package commands and must not connect to disabled servers.
2. Preserve unrelated configuration. Do not copy server credentials. Restore only managed changes on re-enable or reset.
3. Cancel and Apply do not write files. Keep private preferences for runtime filters and compaction.
   Do not write native files without project trust. Show the scope before confirmation.
4. Reject malformed, redirected or conflicting writes. Keep the original settings if saving fails.

Open questions: none.
