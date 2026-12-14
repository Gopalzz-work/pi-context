# Distinguish resource identity from display names

## Status

Proposed

## Context

Different packages can supply resources with the same name.
Pi can normalize MCP tool names and add suffixes for long names or collisions.

## Decision

Identify a resource by kind, source and original name. Keep the actual Pi registration separate.
Use portable identifiers in shared choices. Resolve aliases against the registered inventory.
Reject an ambiguous selection and show the candidates.

## Alternatives

A display name can select the wrong resource. A constructed prefix can miss a registered tool.
Absolute local paths can break when another developer uses the same project.

## Consequences

Discovery must preserve both identities without running disabled code.
Show unknown inventories separately from empty ones.
If the manager cannot enforce a restriction, it must stop the launch.
