# pi-context

Each project can select its own Pi resources without changing the choices for other projects.

## Language

**Project**:
The scope of one set of resource choices. A Git working tree is one project, including its subdirectories. Outside Git, the nearest enclosing folder with project settings defines the project.

**Resource**:
A package, extension, MCP server, tool, skill, prompt template or theme that a project can select.

**Package**:
A bundle of Pi resources. A package can contain extensions, skills, prompt templates and themes.
_Avoid_: Plugin

**Tool**:
An operation available to the model. Pi, an extension or an MCP server can provide a tool.

**Qualified resource ID**:
A stable name that distinguishes a resource by kind, source and name. Two packages can supply resources with the same display name.

**Managed launch**:
A Pi session start that applies the project's resource choices before resources load.

**Protected resource**:
A resource that must remain available during a managed launch. The project cannot disable the manager itself.

**Unavailable resource**:
A configured resource that is missing from this installation. Its saved choice remains valid.

**Effective state**:
The result of resolving a resource's choices, availability, parent state and trust requirements.
A pending restart can cause this state to differ from the running session.

**Category default**:
The choice for all resources of one kind, including new ones, unless an individual choice overrides it.
A category groups resources by kind. It is not a parent resource.

**Shared choice**:
A resource choice for everyone who uses the project.

**Personal override**:
A resource choice for one person in one project. It takes precedence over the shared choice.

**Inherit**:
Use the next lower priority. Personal overrides take priority over shared choices. If neither applies, use Pi's own settings and defaults.

**Enabled**:
A choice to use a resource in the project. This choice does not grant trust or enable a disabled parent.

**Disabled**:
A choice that excludes a resource from the project. A disabled extension must not load. A disabled MCP server must not start or connect.

**Blocked by parent**:
A resource is unavailable because its package, extension or MCP server is disabled. Its saved choice applies again when the parent becomes available.

**Exposure**:
The amount of information the model receives about an available resource. Exposure does not determine when the resource starts.

**Compact**:
An exposure mode that gives the model a short description. The model can request details when needed.

**Deferred**:
An exposure mode that omits the individual declaration until discovery. The model can still see the resource's namespace.

**Full**:
An exposure mode that gives the model the complete declaration immediately.

**Lazy startup**:
An MCP server starts or connects only when a caller first needs it. Deferred exposure alone does not delay startup.

**Prompt prefix**:
The initial part of a model request that can match an earlier request. A change near the start can prevent reuse of the rest.

**Pending restart**:
A saved choice that Pi cannot apply to the current session. It applies on the next managed launch.
