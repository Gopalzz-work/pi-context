# Inspect project choices

Use the [version 1 schema](../schemas/context.schema.json) for editor validation.
Associate the schema in the editor. Do not add a `$schema` field to a configuration file.
The C reader also rejects duplicate keys and files larger than 1 MiB.

- The [shared example](../examples/context.json) inherits native settings.
- The [personal example](../examples/context.local.json) exercises restrictions.
  It is a validation example, not permission to launch. This build stops before Pi if a restriction is not enforceable.

Use `pi-context doctor` before launch. It checks both files and the configured Pi and bridge paths.
It does not run Pi, check provider accounts, install a package or contact an MCP server.
A message such as `defaults item 2` refers to the second member of that object in file order.
The report does not repeat arbitrary input. Exit 0 means the offline checks passed.
Exit 2 means the launcher stopped. Exit 3 indicates a diagnostic output failure.

Use `pi-context explain tool:builtin:read` to inspect the winning layer.
The ID has three parts: kind, source and original name. See [precedence](adr/0003-layered-project-configuration.md).
Only known native facts have a winning layer. The built-in tool report uses the launch directory,
saved trust, global policy and `defaultTools`. It does not simulate extension trust handlers or per-launch overrides.
Native tool activation alone does not prove that a tool cannot execute.

An enabled but absent built-in tool with no other choices produces a warning.
Its saved entry stays intact. An unverified restriction blocks launch, even for an unavailable resource.
Do not start ordinary Pi to bypass a restriction.
