import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { menu } from './menu.ts';
import type { ExtensionAPI, ExtensionCommandContext } from '@earendil-works/pi-coding-agent';

declare global {
  var piContextSession: Readonly<{
    launcher: string;
    status: () => string;
    active: (id: string) => string;
    bindings: () => Record<string, Record<string, string>>;
  }> | undefined;
}

function activeStatus(pi: ExtensionAPI) {
  const names = pi.getActiveTools();
  return `Active tools (${names.length}) · this session: ${names.join(', ') || 'none'}`;
}

function applyTools(pi: ExtensionAPI, changes: Map<string, boolean>) {
  // Keep unrelated changes, including tools registered while the menu was open.
  const active = new Set(pi.getActiveTools());
  for (const [name, enabled] of changes) {
    if (enabled) active.add(name);
    else active.delete(name);
  }
  pi.setActiveTools([...active]);
}

// Plain Pi already loaded its resources. Only change the native active list, never startup policy.
async function sessionMenu(pi: ExtensionAPI, ui: ExtensionCommandContext['ui']) {
  const changes = new Map<string, boolean>();
  let filter = '';
  for (;;) {
    const original = new Set(pi.getActiveTools());
    const tools = pi.getAllTools().filter(tool => tool.exposure !== 'hidden' &&
      tool.name.toLowerCase().includes(filter.toLowerCase()));
    const labels = tools.map(({ name, exposure }) => {
      const active = changes.get(name) ?? original.has(name);
      return `${name} · ${active ? 'active' : 'inactive'}${changes.has(name) ? ' *' : ''} · ${exposure}`;
    });
    const apply = `Apply (${changes.size})`;
    const options = [...(changes.size ? [apply] : []), 'Search', ...(filter ? ['Clear search'] : []), 'Cancel', ...labels];
    const selection = await ui.select(`Context · this session · ${tools.length} tools\n` +
      'Select to toggle. Inactive deferred and codemode tools can still run.', options);
    if (!selection || selection === 'Cancel') return;
    if (selection === 'Search') {
      filter = (await ui.input('Filter tool names'))?.trim() ?? filter;
    } else if (selection === 'Clear search') {
      filter = '';
    } else if (selection === apply) {
      applyTools(pi, changes);
      const actual = new Set(pi.getActiveTools());
      const rejected = [...changes].filter(([name, enabled]) => actual.has(name) !== enabled);
      if (rejected.length) ui.notify(`Pi did not apply: ${rejected.map(([name]) => name).join(', ')}`, 'warning');
      ui.notify(activeStatus(pi), 'info');
      return;
    } else {
      const tool = tools[labels.indexOf(selection)];
      if (tool && !changes.delete(tool.name)) changes.set(tool.name, !original.has(tool.name));
    }
  }
}

export default function context(pi: ExtensionAPI) {
  const description = globalThis.piContextSession ? 'Inspect project resource choices' : 'Select active tools for this session';
  pi.on('session_start', (_event, ctx) => {
    const source = resolve(fileURLToPath(import.meta.url));
    const resolved = pi.getCommands().find(command => command.source === 'extension' &&
      resolve(command.sourceInfo.path) === source && /^context(?::[0-9]+)?$/.test(command.name));
    if (ctx.hasUI && resolved && resolved.name !== 'context') ctx.ui.notify(`Project choices: /${resolved.name}`, 'info');
  });
  pi.registerCommand('context', {
    description,
    async handler(args, ctx) {
      if (!ctx.hasUI) return;
      const runtime = globalThis.piContextSession;
      if (args.trim() === 'status') return ctx.ui.notify(runtime ? runtime.status() : activeStatus(pi), 'info');
      if (!runtime) return sessionMenu(pi, ctx.ui);
      try {
        await menu(pi, ctx.ui, runtime);
      } catch {
        ctx.ui.notify('Cannot read project choices. Run pi-context doctor and check the destination.', 'error');
      }
    },
  });
}
