import type { ExtensionAPI, ExtensionCommandContext } from '@earendil-works/pi-coding-agent';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';

type UI = ExtensionCommandContext['ui'];
type Runtime = NonNullable<typeof globalThis.piContextSession>;
interface Choice {
  state: string;
  exposure: string;
  startup: string;
}

interface Row {
  personal: Choice;
  shared: Choice;
  personalDefault: Choice;
  sharedDefault: Choice;
  id: string;
  kind: string;
  parent: string;
  effective: string;
  blockedBy: string;
  protected: boolean;
  layer: string;
  exposure: string;
  startup: string;
  limitation: string;
  tools: string;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isChoice(value: unknown): value is Choice {
  return record(value) && typeof value.state === 'string' &&
    typeof value.exposure === 'string' && typeof value.startup === 'string';
}

function describe(choice: Choice) {
  return [choice.state, choice.exposure, choice.startup].join('/');
}

function isRow(value: unknown): value is Row {
  if (!record(value) || !isChoice(value.personal) || !isChoice(value.shared) ||
      !isChoice(value.personalDefault) || !isChoice(value.sharedDefault)) return false;
  if (!record(value) || typeof value.protected !== 'boolean') return false;
  return ['id', 'kind', 'parent', 'effective', 'blockedBy', 'layer', 'exposure', 'startup', 'limitation', 'tools']
    .every(field => typeof value[field] === 'string');
}

function inventory(pi: ExtensionAPI, runtime: Runtime, shared: boolean) {
  const live = new Map(pi.getAllTools().map(tool => [tool.name, tool]));
  const measured = Object.create(null);
  for (const [parent, tools] of Object.entries(runtime.bindings())) {
    const entries = Object.create(null);
    for (const [name, registered] of Object.entries(tools)) {
      const tool = live.get(registered);
      if (!tool) continue;
      const { description, parameters } = tool;
      const fullBytes = Buffer.byteLength(JSON.stringify({ name: registered, description, parameters }));
      const server = parent.slice(parent.lastIndexOf(':') + 1);
      const compactBytes = Buffer.byteLength(`${registered}: ${description.replace(/\s+/g, ' ').trim().slice(0, 120)} Details: api(${JSON.stringify(server)}).`);
      entries[name] = { registered, fullBytes, compactBytes };
    }
    if (Object.keys(entries).length) measured[parent] = entries;
  }
  const result = spawnSync(runtime.launcher, ['list', '--bindings'], {
    input: JSON.stringify(measured), encoding: 'utf8', timeout: 15000, maxBuffer: 16 << 20,
  });
  if (result.status !== 0) throw new Error('Inventory unavailable');
  const data: unknown = JSON.parse(result.stdout);
  if (!data || typeof data !== 'object' || !('resources' in data) || !Array.isArray(data.resources) ||
      !data.resources.every(isRow) || !('estimate' in data)) throw new Error('Invalid inventory');
  const rows: Row[] = data.resources;
  if (!('personalDefaults' in data) || !('sharedDefaults' in data)) throw new Error('Missing defaults');
  const defaults = shared ? data.sharedDefaults : data.personalDefaults;
  if (!record(defaults)) throw new Error('Invalid defaults');
  const estimate = data.estimate;
  let tokens = 'unknown';
  if (estimate && typeof estimate === 'object' && 'fullTokens' in estimate && 'selectedTokens' in estimate &&
      typeof estimate.fullTokens === 'number' && typeof estimate.selectedTokens === 'number') {
    tokens = `${estimate.selectedTokens} selected / ${estimate.fullTokens} Full (known tools only)`;
  }
  return { rows, defaults, cost: `Estimated declaration tokens: ${tokens}` };
}

// Start a revision check before presenting editable choices. This process
// holds no file lock while the user is reading the menu.
async function preview(launcher: string, shared: boolean) {
  const child = spawn(launcher, ['internal-edit', ...(shared ? ['--shared'] : [])], {
    stdio: 'pipe', windowsHide: true, timeout: 600000,
  });
  const closed = new Promise<number>(resolve => {
    child.on('error', () => resolve(2));
    child.on('close', code => resolve(code ?? 2));
  });
  child.stdin.on('error', () => child.kill());
  child.stderr.resume();
  const notes: string[] = [];
  for await (const line of createInterface({ input: child.stdout, crlfDelay: Infinity })) {
    if (!line.startsWith('READY:')) {
      notes.push(line);
      continue;
    }
    return {
      notes: notes.join('\n'), confirmRoot: line.includes('confirm-root'),
      ignore: notes.some(note => note.startsWith('Warning:') && note.includes('save-ignore')),
      finish(input = 'cancel\n') {
        if (!child.stdin.writableEnded) child.stdin.end(input);
        return closed;
      },
    };
  }
  child.kill();
  throw new Error('Cannot preview destination');
}

const sections = new Map([['tool', 'Tools'], ['server', 'MCP servers'], ['extension', 'Extensions'],
  ['package', 'Packages'], ['skill', 'Skills'], ['prompt', 'Prompt templates'], ['theme', 'Themes']]);

async function selectItem(ui: UI, report: ReturnType<typeof inventory>, group: string, runtime: Runtime, shared: boolean) {
  const { rows, defaults } = report;
  if (group === 'Category defaults') {
    const kind = await ui.select('Set a category default', [...sections.keys()]);
    if (!kind || !sections.has(kind)) return;
    const choice = defaults[kind];
    const label = `Default for ${kind} · ${shared ? 'shared' : 'personal'}: ${isChoice(choice) ? describe(choice) : 'unknown'}`;
    return { id: kind, kind, parent: '', label };
  }
  let matching: Row[];
  if (group === 'Search') {
    const term = await ui.input('Search by qualified ID');
    if (term === undefined) return;
    matching = rows.filter(row => row.id.toLowerCase().includes(term.toLowerCase()));
  } else {
    matching = rows.filter(row => group.startsWith(`${sections.get(row.kind)} (`));
  }
  if (!matching.length) {
    ui.notify('No matching resources. Refresh after installation.', 'info');
    return;
  }
  const labels = matching.map(row => `${row.id} · ${row.protected ? 'protected' : row.effective}`);
  const selected = await ui.select('Select a resource', labels);
  const item = selected && matching[labels.indexOf(selected)];
  if (!item) return;
  const label = [item.id, `Editing ${shared ? 'shared' : 'personal'} · state/exposure/startup`,
    `personal: ${describe(item.personal)} · personal default: ${describe(item.personalDefault)}`,
    `shared: ${describe(item.shared)} · shared default: ${describe(item.sharedDefault)}`,
    `Active: ${runtime.active(item.id)} · Effective on restart: ${item.effective} (${item.layer})`,
    item.blockedBy && `Blocked by ${item.blockedBy}`,
    `Exposure: ${item.exposure} · Startup: ${item.startup}`, item.tools === 'unknown' && 'Tool inventory unknown',
    item.limitation !== 'none' && item.limitation].filter(Boolean).join('\n');
  if (item.protected || item.effective === 'ambiguous') {
    ui.notify(label, 'info');
    return;
  }
  return { ...item, label };
}

async function choose(ui: UI, item: { kind: string; parent: string; label: string }) {
  const actions = new Map([['Enable', 'enabled'], ['Disable', 'disabled'], ['Inherit state', 'inherit']]);
  if (item.kind === 'server' || item.parent.startsWith('server:')) {
    actions.set('Compact', 'compact').set('Deferred', 'deferred').set('Full', 'full').set('Inherit exposure', 'reset-exposure');
  }
  if (item.kind === 'server') actions.set('Eager startup', 'eager').set('Inherit startup', 'reset-startup');
  const result = await ui.select(item.label, [...actions.keys(), 'Cancel']);
  return result && actions.get(result);
}

export async function menu(pi: ExtensionAPI, ui: UI, runtime: Runtime) {
  let shared = false;
  for (;;) {
    const transaction = await preview(runtime.launcher, shared);
    try {
      const report = inventory(pi, runtime, shared);
      const { rows, cost } = report;
      const scope = shared ? 'shared' : 'personal';
      const groups = [...sections].map(([key, label]) => `${label} (${rows.filter(row => row.kind === key).length})`);
      const group = await ui.select(`Context · ${scope}\n${cost}\nLazy startup unavailable`,
        ['Search', 'Refresh', 'Active and pending', `Switch to ${shared ? 'personal' : 'shared'}`, 'Category defaults', ...groups, 'Cancel']);
      if (!group || group === 'Cancel') return;
      if (group === 'Refresh') continue;
      if (group === 'Active and pending') {
        ui.notify(runtime.status(), 'info');
        continue;
      }
      if (group.startsWith('Switch to ')) {
        shared = !shared;
        continue;
      }
      const item = await selectItem(ui, report, group, runtime, shared);
      if (!item) continue;
      const action = await choose(ui, item);
      if (!action) return;
      const change = `${item.id}: ${action}${action === 'disabled' ? ' (clears this rule’s modes)' : ''}`;
      if (!await ui.confirm(`Save ${scope} choices?`, `${transaction.notes}\n${change}\nApply on the next managed launch.`)) return;
      const ignore = transaction.ignore && await ui.confirm('Update .gitignore?', 'Ignore the personal file and its temporary file?');
      const save = transaction.confirmRoot ? 'confirm-root' : 'save';
      const consent = ignore ? 'save-ignore' : save;
      const code = await transaction.finish(`${consent}\n${item.id}\n${action}\n`);
      if (code === 4) {
        const conflict = await ui.select('Concurrent change. Review and reload before editing.', ['Reload', 'Review later']);
        if (conflict === 'Reload') continue;
      } else if (code === 0) {
        ui.notify(runtime.status(), 'info');
      } else {
        ui.notify('Save failed. Check permissions, mode conflicts and Git ignore rules. Run pi-context doctor.', 'error');
      }
      return;
    } finally {
      await transaction.finish();
    }
  }
}
