# pi-context — implementation plan

Status: proposed for review. No implementation or tests exist yet.
[Specification](../specs/2026-12-14-pi-context.md) · [Vocabulary](../../GLOSSARY.md#language)

Design references: [C11](../adr/0001-c11-core-and-typescript-bridge.md#decision),
[launch](../adr/0002-pre-start-resource-isolation.md#decision), [scope](../adr/0003-layered-project-configuration.md#decision),
[identity](../adr/0004-resource-identity.md#decision), [exposure](../adr/0005-exposure-and-startup.md#decision)
and [prefix stability](../adr/0006-prompt-prefix-stability.md#decision).

The [18 GitHub issues](https://github.com/Gopalzz-work/pi-context/issues) divide this plan into testable deliveries.
Use their blocking relationships for execution order. The seven milestones group issues by outcome, not by plan phase.
All implementation, build, fixture and test paths below are new. Paths are relative to the repository root.

## Working rules

Use a failing test first for each behaviour. Run the narrow check before the phase gate. Keep selection logic in C11.
Run probes in disposable directories with synthetic settings, credentials and histories. Use loopback transports, not live accounts.
Do not install packages, use the real agent directory or change global settings during tests.

## Phase 1 — Prove Pi can enforce the choices (AC1, AC3–AC6, AC8)

### 1A. Detect changed request prefixes

- New: `tests/fixtures/pi-host.ts` starts the pinned Pi build in isolation. `tests/fixtures/replay.ts` supplies synthetic provider events. `tests/integration/prefix.test.ts` captures serialized requests at the test transport.
- Interface: `comparePrefix(reference, candidate, boundary)` returns equality or the first differing section and byte offset. Derive the boundary from the prior immutable input, not the candidate. Compare ordered tool definitions, instructions and prior input items separately. Check cache keys within a session. Do not sort or redact away real differences in the comparison.
- First prove the detector rejects a missing `completed` status, a changed namespace, a reordered tool, a changed description and one hidden historical declaration. A new user message after the boundary must pass.
- Gate: `bun test tests/integration/prefix.test.ts`. Compare two identical native runs with controlled IDs and a fixed clock. Test multi-turn tool results, transport reconnect with full history, resume and branch switch. Only emit section and offset on failure.

### 1B. Determine the supported feature set before building the UI

- New: `tests/fixtures/probe-extension.ts` records startup and calls. `tests/fixtures/mcp-server.ts` counts connections, inventory requests and executions. `tests/integration/capabilities.test.ts` checks the Pi adapter contract.
- Compare ordinary Pi, a no-op bridge and restricted runs. Assert zero forbidden starts and calls, not just absence from a menu. Cover direct calls, codemode, search, reload, untrusted projects, conflicting flags and subdirectories. Confirm no implicit package installation.
- Probe in-memory MCP selection, indirect compact summaries, deferred search, direct exposure and lazy connection independently. Require zero lazy connections during discovery and exactly one on concurrent first use. Record unsupported combinations in `docs/compatibility.md` without claiming support.
- Gate: `bun test tests/integration/capabilities.test.ts`. Stop if required isolation cannot be enforced. Disable unsupported optional modes. Repeat phase 1 against the real launcher in phases 4 and 6.

Pi 1.10.0 review points: `docs/extensions.md:2684` (provider checkpoints), `dist/core/agent-session.js:1446` (historical projection), `docs/settings.md:20–23` (separate notices), `dist/extensions/mcp/index.js:315` (registered names), and sibling `pi-ai/dist/api/openai-responses-shared.js:296` (replay). These are evidence, not private APIs to import.

## Phase 2 — Build the portable configuration engine (AC1, AC2, AC8)

- New: `CMakeLists.txt`, `CMakePresets.json`, `include/pi_context/config.h`, `src/config/config.c`, `src/core/resolve.c`, `tests/unit/config.c`. Define `pi_context_core` and `config_test`. Use ISO C11 without compiler extensions. Select a reviewed, locally available JSON reader before adding any dependency. Seek approval if a new installation is required.
- Interface: `pc_parse(bytes, size, config, error)` validates version 1. `pc_resolve(layers, resource, decision)` returns mode, startup, winning layer and reason. Inputs are borrowed. Return explicit errors without partially applying invalid data.
- Test every precedence pair, including personal category versus shared exception. Reject duplicate keys, bad modes, unsupported versions and conflicting choices. Test disabled parents, restored child choices and inherited new resources.
- Gate: `cmake --preset dev`, `cmake --build --preset dev`, `ctest --preset dev -R '^config$'`. Expect all cases to pass. Register all later C tests in the same preset.

### 2B. Find roots and preserve concurrent edits

- New: `src/platform/platform.h`, `src/platform/windows/files.c`, `src/platform/posix/files.c`, `src/config/store.c`, `tests/unit/store.c`. Keep OS types private. Target: `store_test`.
- Interface: `pc_find_root(cwd, root)` and `pc_save(scope, expected_revision, bytes, size)`. Compare the revision under a lock. Write a sibling temporary file and replace atomically. Never follow a redirected write outside the approved target.
- Gate: build `store_test`, then `ctest --preset dev -R '^store$'`. Verify nested repositories, worktrees, non-Git parents, no writes on first launch, interrupted saves, a stale second writer and unchanged native files.

## Phase 3 — Identify resources without executing them (AC3, AC4, AC6)

- New: `include/pi_context/catalog.h`, `src/discovery/catalog.c`, `src/core/selection.c`, `tests/unit/catalog.c`. Target: `catalog_test`.
- Interface: `pc_catalog_add(source, kind, original_name, registered_name)` preserves both identities. `pc_select(catalog, layers, selection)` returns an immutable ordered selection. Bind Pi's actual registered tool names when known. Keep unknown inventories explicit.
- Gate: build `catalog_test`, then `ctest --preset dev -R '^catalog$'`. Shuffle discovery order, change locale and move the checkout. Expect identical manager declarations. Test duplicate skill names, long MCP names, `a-b` versus `a_b`, case differences, aliases and exact exclusions. Ambiguous names must never select a different tool.

## Phase 4 — Enforce selection before startup (AC1, AC3–AC6)

- New: `src/launcher/launch.c`, `src/platform/windows/process.c`, `src/platform/posix/process.c`, `src/cli/main.c`, `extension/index.ts`, `tests/integration/launch.test.ts`. Target: `pi-context`.
- Interface: `pc_plan_launch(selection, argv, plan)` validates capability and trust before spawn. Forward arguments without a shell. Pass a private versioned selection to the bridge, never credentials or project-provided executable code. Bind the tested Pi mechanisms from phase 1. Keep the manager's hidden set fixed. Allow Pi to own transcript updates.
- Gate: build `pi-context`, then `bun test tests/integration/launch.test.ts tests/integration/prefix.test.ts tests/integration/capabilities.test.ts`. Test conflicting flags, resume with newly blocked tools, forwarded paths with spaces, different working directories, out-of-order MCP responses, and concurrent projects with opposite restrictions. Compare before/after sentinel files in both projects and the fake agent directory. Use an equivalent native baseline for Pi's own writes.

## Phase 5 — Explain each decision (AC2, AC3, AC5–AC7)

- New: `schemas/context.schema.json`, `examples/context.json`, `src/cli/diagnostics.c`, `tests/integration/cli.test.ts`. Target: `pi-context`.
- Interface: `list [--json]`, `explain <id>` and `doctor`. Use the same resolver as launch. Return actionable failures without writing settings, launching servers or exposing secrets. Match schema acceptance to the C reader on a shared corpus.
- Gate: `bun test tests/integration/cli.test.ts`. Verify stable JSON ordering, ambiguous IDs, unavailable capabilities, malformed inputs and secret-free output. Confirm diagnostics leave the active prefix unchanged.

## Phase 6 — Manage choices inside Pi (AC2, AC5–AC7)

- Extend `extension/index.ts`. Add `extension/menu.ts` and `tests/integration/menu.test.ts`. Register `/context` and show the resolved command if Pi disambiguates it. Use the C resolver and save interface for edits.
- Test personal scope by default, explicit shared scope, search, refresh, scope changes, cancel, estimated savings, unknown inventory, protected manager, `.gitignore` consent and concurrent edits. Display active versus pending choices. Changes to the prompt prefix must not mutate the running session.
- Gate: `bun test tests/integration/menu.test.ts tests/integration/prefix.test.ts`. Compare request bytes before and after UI actions, semantic no-op saves and external changes. Exercise the actual menu manually on both targets.

## Phase 7 — Release checks and recovery (AC1–AC8)

- New: `README.md` for usage and recovery, `tests/integration/isolation.test.ts` for the end-to-end matrix. Update `docs/compatibility.md` with the tested Pi build, providers simulated, platform and evidence per mode.
- On Windows and Linux run `cmake --build --preset dev`, `ctest --preset dev --output-on-failure` and `bun test tests/integration`. Require all mandatory cases to pass. Run `c-cpp doctor`, `c-cpp test --project .` and `c-cpp check --project .` with the local checker. Include strict warnings, clang-tidy and host ASan/UBSan tests. Check MSVC, Clang and GCC on applicable targets.
- Compare native and managed controls after deferred discovery, lazy connection, resume, reconnect and intentional history changes. Distinguish replay rejection from provider cache eviction. A real-provider smoke test is optional and requires separate approval. Never use cache-hit percentages as the sole pass condition.
- Highest risk: a launch option bypasses trust or a changed declaration alters replay. Block release on either regression. Stop the affected managed session and retain its history. Revert to the last verified launcher or leave the managed project stopped. Never clear caches or fall back automatically to unrestricted Pi.
