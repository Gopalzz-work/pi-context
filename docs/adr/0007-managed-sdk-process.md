# Isolate the Pi 1.10.0 adapter in a launcher child

Pi's extension override runs after imports, and explicit extension paths can bypass project trust.
For configured sessions, use one dedicated Node process with the pinned Pi SDK and wrap the public resolver and registry methods in that process.
Apply the C selection to the entries that Pi resolves, without editing Pi's installation, settings or cache.

## Consequences

- This implements the pre-start check in ADR 0002. The manager never passes project code as a trusted CLI extension.
- Pi controls project trust, native ordering, registration names and history. A trust decision can require another inventory pass.
- The method call order is version-specific. Test the startup, reload, resume and tool counters before changing the pin.
- The wrapper is not a sandbox. It cannot protect against malicious code that the user authorizes to run.
