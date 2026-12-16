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
  if (typeof value.protected !== 'boolean') return false;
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
    stdio: 'pipe', windowsHide: true,
  });
  // Bound startup, not the time the user spends editing. EOF cancels an abandoned preview.
  const startup = setTimeout(() => child.kill(), 30000);
  child.once('close', () => clearTimeout(startup));
  const closed = new Promise<number>(resolve => {
    child.on('error', () => resolve(2));
    child.on('close', code => resolve(code ?? 2));
  });
  child.stdin.on('error', () => child.kill());
  let themeError = '';
  createInterface({ input: child.stderr, crlfDelay: Infinity }).on('line', line => {
    if (/^(Multiple initial themes|Ambiguous theme name|Cannot verify themes)\. [A-Za-z ]+\.$/.test(line)) themeError = line;
  });
  const notes: string[] = [];
  for await (const line of createInterface({ input: child.stdout, crlfDelay: Infinity })) {
    if (!line.startsWith('READY:')) {
      notes.push(line);
      continue;
    }
    clearTimeout(startup);
    return {
      get themeError() { return themeError; },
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

interface Edit { id: string; action: string }
interface Item { id: string; kind: string; parent: string; label: string; summary: string; readonly: boolean }
type Report = ReturnType<typeof inventory>;
type Transaction = Awaited<ReturnType<typeof preview>>;

function resource(item: Row, runtime: Runtime, scope: string): Item {
  const label = [item.id, `Editing ${scope} · state/exposure/startup`,
    `personal: ${describe(item.personal)} · personal default: ${describe(item.personalDefault)}`,
    `shared: ${describe(item.shared)} · shared default: ${describe(item.sharedDefault)}`,
    `Active: ${runtime.active(item.id)} · Saved: ${item.effective} (${item.layer})`,
    item.blockedBy && `Blocked by ${item.blockedBy}`,
    `Exposure: ${item.exposure} · Startup: ${item.startup}`, item.tools === 'unknown' && 'Tool inventory unknown',
    item.limitation !== 'none' && item.limitation].filter(Boolean).join('\n');
  return { id: item.id, kind: item.kind, parent: item.parent, label,
    summary: item.protected ? 'protected' : item.effective, readonly: item.protected || item.effective === 'ambiguous' };
}

async function itemsFor(ui: UI, group: string, report: Report, runtime: Runtime, scope: string): Promise<Item[]> {
  if (group === 'Category defaults') {
    return [...sections.keys()].map(kind => {
      const choice = report.defaults[kind];
      const summary = isChoice(choice) ? describe(choice) : 'unknown';
      return { id: kind, kind, parent: '', summary, readonly: false,
        label: `Default for ${kind} · ${scope}: ${summary}` };
    });
  }
  const term = group === 'Search' ? await ui.input('Search by qualified ID') : '';
  if (term === undefined) return [];
  const rows = report.rows.filter(row => group === 'Search'
    ? row.id.toLowerCase().includes(term.toLowerCase()) : group.startsWith(`${sections.get(row.kind)} (`));
  if (!rows.length) ui.notify('No matching resources. Refresh after installation.', 'info');
  return rows.map(row => resource(row, runtime, scope));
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

function review(edits: Edit[]) {
  return edits.map(({ id, action }) => `${id}: ${action}${action === 'disabled' ? ' (clears this rule’s modes)' : ''}`).join('\n');
}

async function save(ui: UI, transaction: Transaction, scope: string, edits: Edit[]) {
  const summary = review(edits);
  if (edits.length > 6) {
    const choice = await ui.select('Review all changes before saving', ['Continue to confirmation', 'Back', ...summary.split('\n')]);
    if (choice !== 'Continue to confirmation') return;
  }
  const detail = edits.length > 6 ? `${edits.length} changes` : summary;
  const message = `${transaction.notes}\n${detail}\nApply on the next managed launch.`;
  if (!await ui.confirm(`Save ${scope} choices?`, message)) return;
  const ignore = transaction.ignore && await ui.confirm('Update .gitignore?', 'Ignore the personal file and its temporary file?');
  const command = transaction.confirmRoot ? 'confirm-root' : 'save';
  const consent = ignore ? 'save-ignore' : command;
  const pairs = edits.map(edit => `${edit.id}\n${edit.action}\n`).join('');
  return transaction.finish(`${consent}\nbatch\n${pairs}end\n`);
}

async function editScope(ui: UI, runtime: Runtime, report: Report, transaction: Transaction, shared: boolean) {
  const scope = shared ? 'shared' : 'personal';
  const groups = [...sections].map(([key, label]) => `${label} (${report.rows.filter(row => row.kind === key).length})`);
  const switchScope = `Switch to ${shared ? 'personal' : 'shared'}`;
  const edits: Edit[] = [];
  let items: Item[] = [];
  for (;;) {
    const draft = new Map<string, string>();
    for (const { id, action } of edits) {
      const previous = draft.get(id);
      draft.set(id, previous ? `${previous} → ${action}` : action);
    }
    const labels = items.map(({ id, summary }) => `${id} · ${summary}${draft.has(id) ? ` · draft: ${draft.get(id)}` : ''}`);
    const saveLabel = `Save (${edits.length})`;
    const controls = edits.length ? [saveLabel, 'Undo last'] : [];
    const navigation = items.length ? ['Back', ...labels] : ['Search', 'Category defaults', ...groups,
      'Active and pending', ...(edits.length ? [] : ['Refresh', switchScope]), 'Cancel'];
    const title = items.length ? 'Select a resource or default' : `${report.cost}\nLazy startup unavailable`;
    const selected = await ui.select(`Context · ${scope} · ${edits.length} staged\n${title}`, [...controls, ...navigation]);
    if (selected === 'Back' || (!selected && items.length)) {
      items = [];
    } else if (!selected || selected === 'Cancel') {
      return 'close';
    } else if (selected === 'Refresh') {
      return 'reload';
    } else if (selected === switchScope) {
      return 'switch';
    } else if (selected === 'Active and pending') {
      ui.notify(runtime.status(), 'info');
    } else if (selected === 'Undo last') {
      edits.pop();
    } else if (selected === saveLabel) {
      const code = await save(ui, transaction, scope, edits);
      if (code === undefined) continue;
      if (code === 4) {
        const conflict = await ui.select('Concurrent change. Review and reload before editing.', ['Reload', 'Review later']);
        if (conflict === 'Reload') return 'reload';
      } else if (code === 0) {
        ui.notify(runtime.status(), 'info');
      } else {
        ui.notify(transaction.themeError || 'Save failed. Check permissions, mode conflicts and Git ignore rules. Run pi-context doctor.', 'error');
      }
      return 'close';
    } else if (items.length) {
      const item = items[labels.indexOf(selected)];
      if (!item) continue;
      if (item.readonly) {
        ui.notify(item.label, 'info');
        continue;
      }
      const label = item.label + (draft.has(item.id) ? `\nDraft: ${draft.get(item.id)}` : '');
      const action = await choose(ui, { ...item, label });
      if (action) edits.push({ id: item.id, action });
    } else {
      items = await itemsFor(ui, selected, report, runtime, scope);
    }
  }
}

export async function menu(pi: ExtensionAPI, ui: UI, runtime: Runtime) {
  let shared = false;
  for (;;) {
    const transaction = await preview(runtime.launcher, shared);
    try {
      const result = await editScope(ui, runtime, inventory(pi, runtime, shared), transaction, shared);
      if (result === 'close') return;
      if (result === 'switch') shared = !shared;
    } finally {
      await transaction.finish();
    }
  }
}
