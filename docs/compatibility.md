# Compatibility

Target: Pi 1.10.0. The extension runs after startup. It does not grant trust, change native settings
or prevent extensions, hooks or servers from starting. Use `/mcp` for connections and `pi config`
for extension loading. Restart Pi after startup changes.

Package filters cover known tools, skills and prompt templates. Extension and MCP filters cover
registered tools, including calls through Pi's nested tool API. Indirect tools can remain visible
in discovery. Disabled skills disappear from the next structured prompt. Pi can still show disabled
skill or template commands in autocomplete, but the extension blocks their expansion.

The inventory uses Pi's reported sources and commands. Extensions without commands or tools may
not appear. Entries without controllable resources can be view only.

The former launcher, its configuration files and its startup restrictions are not part of plain Pi.
There is no automatic conversion. Outside Git, a folder that contained only a former launcher
configuration no longer defines a project root. Check the destination before saving.
