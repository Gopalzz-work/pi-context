import { spawnSync } from 'node:child_process';

function choices(item) {
  return item ? [item.state, item.exposure, item.startup].join('/') : 'absent';
}

export function exposeSession(launcher, plan, bindings) {
  function status() {
    const child = spawnSync(launcher, ['list', '--json'], { encoding: 'utf8', timeout: 15000, maxBuffer: 16 << 20 });
    if (child.status !== 0) return 'Cannot inspect saved choices. Run pi-context doctor. Active choices are unchanged.';
    try {
      const saved = JSON.parse(child.stdout);
      const current = new Map(plan.resources.map(item => [item.id, item]));
      const pending = new Map(saved.resources.map(item => [item.id, item]));
      const changes = [];
      for (const field of ['personalDefaults', 'sharedDefaults']) {
        for (const [kind, choice] of Object.entries(saved[field] ?? {})) {
          const active = choices(plan[field]?.[kind]);
          if (active !== choices(choice)) changes.push(`${field} ${kind}: active ${active}, saved ${choices(choice)}`);
        }
      }
      for (const id of new Set([...current.keys(), ...pending.keys()])) {
        const before = current.get(id);
        const after = pending.get(id);
        if (choices(before) === choices(after) && before?.layer === after?.layer &&
            before?.blockedBy === after?.blockedBy && before?.effective === after?.effective) continue;
        changes.push(`${id}: active ${before?.state ?? 'absent'}, saved ${after?.state ?? 'absent'}` +
          ` (state/exposure/startup: ${choices(before)} → ${choices(after)}; ${before?.layer ?? "none"} → ${after?.layer ?? "none"})`);
      }
      return changes.length
        ? ['Pending restart. Saved changes are not enforced in this session.', ...changes].join('\n')
        : 'Active and saved resource choices match.';
    } catch {
      return 'Cannot parse the saved selection. Active choices are unchanged.';
    }
  }
  // The manager is loaded by Pi, not imported directly by the Node bootstrap.
  // Only share the in-process read interface. Do not export it to child environments.
  Object.defineProperty(globalThis, 'piContextSession', { value: Object.freeze({ launcher, status,
    active: id => plan.resources.find(row => row.id === id)?.effective ?? 'unknown',
    bindings: () => structuredClone(bindings) }) });
}

// Read only names on the selected branch. Pi owns all messages, keys and replay.
function historicalNames(branch) {
  const names = new Set();
  for (const entry of branch) {
    if (entry.type !== 'message' || entry.message.role !== 'system') continue;
    for (const tool of entry.message.toolsRemoved ?? []) names.delete(tool.name);
    for (const tool of entry.message.toolsAdded ?? []) names.add(tool.name);
  }
  return names;
}

export function sessionGuard(stop) {
  const projections = new Map();
  return pi => {
    // Check after native startup so the registry includes direct MCP tools.
    // Recheck on branch changes, including those with no process restart.
    pi.on('before_agent_start', (event, ctx) => {
      const previous = historicalNames(ctx.sessionManager.getBranch());
      const active = new Set(pi.getActiveTools());
      const hidden = new Set(event.systemPromptOptions.hiddenTools ?? []);
      const id = ctx.sessionManager.getSessionId();
      const initial = projections.get(id);
      // Pi persists tool declarations but not the hidden projection. We can
      // prove the projection only for turns observed in this process.
      if (initial && (initial.size !== hidden.size || [...initial].some(name => !hidden.has(name)))) {
        stop('The hidden tool set changed. Start a fresh session with --no-session.');
      }
      if (!initial) projections.set(id, hidden);
      for (const name of previous) {
        if (!active.has(name) || (!initial && hidden.has(name))) {
          stop('Saved tool declarations conflict with this selection. Start a fresh session with --no-session.');
        }
      }
    });
  };
}
