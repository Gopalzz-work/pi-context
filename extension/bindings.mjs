// Pi 1.10.0 exposes the original name on the MCP registration label only.
// Capture it here. Never reverse the sanitized runtime name or its hash.
export function recordMcp(pi, servers, bindings, select = tool => tool) {
  return new Proxy(pi, {
    get(target, key) {
      if (key !== 'registerTool') return Reflect.get(target, key);
      return tool => {
        const entries = servers.filter(server =>
          tool.namespace?.aliases?.includes(server.name) && tool.label?.startsWith(`${server.name}/`));
        if (!entries.length && !tool.namespace?.aliases?.length) return target.registerTool(tool);
        if (entries.length !== 1) throw new Error('Cannot identify an MCP registration. Check server aliases.');
        const [owner] = entries;
        const id = `server:${owner.scope}:${owner.name}`;
        const original = tool.label.slice(owner.name.length + 1);
        const tools = bindings[id] ??= Object.create(null);
        if (tools[original] && tools[original] !== tool.name) throw new Error('MCP registration changed. Start a fresh session.');
        tools[original] = tool.name;
        return target.registerTool(select(tool, id, original));
      };
    },
  });
}
