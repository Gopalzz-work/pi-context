# Compatibility

Target: Pi 1.10.0. The extension runs after startup. It cannot grant trust or change global settings.
[Project saves](configuration.md#project-startup) can disable package resources and configured MCP servers at the next start.
Pi can still list a configured package or a disabled server. Use `/mcp` for live connections and `pi config` for individual startup resources.

Package filters cover known tools, skills and prompt templates. Extension and MCP filters cover
registered tools, including calls through Pi's nested tool API. Indirect tools can remain visible
in discovery. Individually filtered skills disappear from the next structured prompt. Pi can still show disabled
skill or template commands in autocomplete, but the extension blocks their expansion.

The inventory uses Pi's reported sources and commands. Extensions without commands or tools may
not appear. Entries without controllable resources can be view only.

The former launcher, its configuration files and its startup restrictions are not part of plain Pi.
There is no automatic conversion. Outside Git, a folder that contained only a former launcher
configuration no longer defines a project root. Check the destination before saving.
