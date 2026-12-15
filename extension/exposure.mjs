// Only the verified Pi 1.10.0 MCP routes are selectable.
const modes = new Map([['compact', 'codemode'], ['deferred', 'deferred'], ['full', 'direct']]);

export function exposure(mode, native) {
  return modes.get(mode) ?? native;
}

function selection(plan, tools, id, name) {
  const item = tools.owners.get(id)?.get(name);
  return item?.exposure ?? plan.resources.find(row => row.id === id)?.exposure;
}

export function presentation(plan, tools, stop) {
  const lines = new Map();
  const explicit = new Map();
  const seen = new Set();
  let failed = false;
  let initial = true;
  let summary;
  const pending = new Set();
  return {
    check(pi, policy) {
      seen.clear();
      explicit.clear();
      failed = false;
      initial = true;
      const requests = new Set(plan.resources.filter(row =>
        !row.blockedBy && row.state !== 'disabled' && row.exposure !== 'inherit').map(row => row.exposure));
      if (!requests.size) return;
      const settings = pi.getSettings().codemode;
      if (settings?.mode === 'only' || Number(settings?.inlineBudget) > 0) {
        stop('Explicit exposure requires codemode.mode on and an inline budget of zero.');
      }
      const routes = new Set(pi.getAllTools().filter(tool => tool.reachesTools).map(tool => tool.name));
      if (requests.has('compact') && (!routes.has('codemode') || policy.autoEnableCodemode === false)) {
        stop('Compact requires codemode and automatic activation.');
      }
      if (requests.has('deferred') && !routes.has('tool_search')) stop('Deferred requires tool_search.');
    },
    register(tool, id, name) {
      seen.add(id);
      const mode = selection(plan, tools, id, name);
      if (tool.exposure === 'hidden' || !modes.has(mode)) return tool;
      // Pi 1.10.0 maps the server's codemode route to a deferred tool definition.
      const expected = mode === 'compact' ? 'deferred' : modes.get(mode);
      if (tool.exposure !== expected) stop('Pi cannot enforce the selected MCP exposure. Review the server schema.');
      explicit.set(tool.name, mode);
      // Pi preserves the order of already active tools. Defer initial activation
      // until every Full registration can be appended in one stable batch.
      if (mode === 'full') return { ...tool, defaultActive: false };
      if (mode === 'compact') {
        const text = tool.description.replace(/\s+/g, ' ').trim().slice(0, 120);
        const server = id.slice(id.lastIndexOf(':') + 1);
        const line = `${tool.name}: ${text} Details: api(${JSON.stringify(server)}).`;
        if (summary !== undefined && lines.get(tool.name) !== line) stop('MCP metadata changed. Start a fresh session.');
        lines.set(tool.name, line);
      }
      return tool;
    },
    pending(ready) {
      pending.add(ready);
      ready.then(() => pending.delete(ready), () => {
        failed = true;
        pending.delete(ready);
      });
    },
    async settle() {
      if (!pending.size) return;
      let timer;
      try {
        await Promise.race([
          Promise.allSettled([...pending]),
          new Promise(resolve => { timer = setTimeout(resolve, 10000); }),
        ]);
        if (pending.size) stop('MCP startup timed out. Check server availability.');
      } finally {
        clearTimeout(timer);
      }
    },
    append(event, pi, servers) {
      if (initial) {
        initial = false;
        const active = pi.getActiveTools();
        const direct = [...explicit.keys()].filter(name => explicit.get(name) === 'full').sort();
        for (const entry of servers) {
          const id = `server:${entry.scope}:${entry.name}`;
          const server = plan.resources.find(row => row.id === id);
          const requested = server?.exposure !== 'inherit' ||
            [...(tools.owners.get(id)?.values() ?? [])].some(row => row.exposure !== 'inherit');
          if (requested && (failed || !seen.has(id))) stop('Cannot confirm MCP readiness. Check the selected server.');
        }
        for (const [name, mode] of explicit) {
          if (active.includes(name) && mode !== 'full') {
            stop('The active tools conflict with this exposure. Start a fresh session.');
          }
        }
        const added = direct.filter(name => !active.includes(name));
        if (added.length) pi.setActiveTools([...active, ...added]);
        const visible = new Set(pi.getActiveTools());
        if (direct.some(name => !visible.has(name))) stop('Pi cannot activate the selected Full tools.');
      }
      summary ??= [...lines.keys()].sort().map(key => lines.get(key)).join('\n');
      if (summary) event.systemPromptOptions.sections.pi_context = summary;
    },
  };
}
