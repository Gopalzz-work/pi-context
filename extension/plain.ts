import type { ExtensionAPI, ExtensionCommandContext, ExtensionContext, SourceInfo, ToolInfo } from '@earendil-works/pi-coding-agent';
import { DynamicBorder, getAgentDir, getSelectListTheme, keyHint } from '@earendil-works/pi-coding-agent';
import { Container, SelectList, Text } from '@earendil-works/pi-tui';
import { readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { describeModel, pickModel, registerCompaction, type Selection } from './compaction.ts';
import { key, preferences, type Choices, type Managed } from './preferences.ts';
import { canSaveStartup, startupPlan } from './startup.ts';

const hints = {
  Packages: 'Apply filters this session. Save at the trusted project root to disable package resources on restart.',
  Extensions: 'Filter tools only. Commands and hooks stay loaded. Use pi config and restart to unload.',
  Skills: 'Hide skill descriptions on the next turn and skip /skill: expansion.',
  'MCP Servers': 'Apply filters tool calls. Save at the trusted project root to disable configured servers on restart.',
  Tools: 'Filter tool calls. Indirect tools keep their native exposure when allowed.',
  Prompts: 'Skip expansion of selected prompt commands. Autocomplete entries remain.',
  Themes: 'Choose one theme for this project. Pi settings stay unchanged.',
};
type Group = keyof typeof hints;
const groups = Object.keys(hints).filter((name): name is Group => Object.hasOwn(hints, name));
type Row = {
  group: Group; id: string; name: string; detail: string; parents: string[];
  initial: boolean; tokens?: number; readonly?: boolean; indirect?: boolean;
};
type Store = ReturnType<typeof preferences>;

function packageName(source: string) {
  return basename(source.split(/[?#]/)[0]).replace(/@[^@/]+$/, '').replace(/^npm:/, '');
}

function packageId(source: string) {
  return key('package', source);
}

function extensionId(info: SourceInfo) {
  return key('extension', info.scope, info.path);
}

function serverName(tool: ToolInfo) {
  if (tool.sourceInfo.path !== 'builtin:mcp' || !tool.namespace?.name.startsWith('mcp__')) return;
  return tool.namespace.aliases?.[0] ?? tool.namespace.name.slice(5);
}

function resource(group: 'Skills' | 'Prompts' | 'Tools', name: string, info: SourceInfo, tool?: ToolInfo): Row {
  const parents: string[] = [];
  if (info.origin === 'package') parents.push(packageId(info.source));
  const server = tool && serverName(tool);
  if (server) parents.push(key('server', server));
  if (tool && info.source !== 'builtin' && info.source !== 'sdk') parents.push(extensionId(info));
  const scope = info.source === 'builtin' ? 'built-in' : info.scope;
  const source = server ?? (info.origin === 'package' ? packageName(info.source) : scope);
  return { group, name, id: key(group, info.scope, info.path, name), parents, initial: true,
    detail: tool ? `${tool.exposure} · ${source}` : source };
}

function allowed(row: Row, choices: Choices) {
  return row.parents.every(parent => choices.get(parent) !== false);
}

function enabled(row: Row, choices: Choices) {
  return allowed(row, choices) && (choices.get(row.id) ?? row.initial);
}

// Pi's live namespaces omit servers which have no tools. Read names, never transport details.
function configuredServers(directory: string): string[] {
  try {
    const file = join(directory, 'mcp.json');
    const stat = statSync(file);
    if (!stat.isFile() || stat.size > 1024 * 1024) return [];
    const data: unknown = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    if (data && typeof data === 'object' && 'mcpServers' in data && data.mcpServers &&
        typeof data.mcpServers === 'object') return Object.keys(data.mcpServers).filter(n => /^[\w-]+$/.test(n));
  } catch { /* No readable configuration. Live bindings remain available. */ }
  return [];
}

function inventory(pi: ExtensionAPI, ctx: ExtensionCommandContext, self: string, originals: Choices, theme?: string, managed: Managed[] = []) {
  const rows = new Map<string, Row>();
  const add = (row: Row) => rows.set(row.id, row);
  function addPackage(source: string) {
    const target = packageId(source);
    const id = managed.find(item => item.target === target)?.id ?? target;
    add({ group: 'Packages', name: packageName(source), id, parents: [], initial: true, detail: '' });
  }
  function addExtension(info: SourceInfo) {
    if (resolve(info.path) === self || info.source === 'builtin' || info.source === 'sdk') return;
    const entry = /^index\.[cm]?[jt]s$/.test(basename(info.path)) ? basename(dirname(info.path)) : basename(info.path);
    const name = info.origin === 'package' ? `${packageName(info.source)} / ${entry}` : entry;
    const parents = info.origin === 'package' ? [packageId(info.source)] : [];
    add({ group: 'Extensions', name, id: extensionId(info), parents, initial: true, detail: info.scope });
  }
  const servers = new Set([...configuredServers(getAgentDir()), ...pi.getMcpServers().map(s => s.name)]);
  if (ctx.isProjectTrusted()) for (const name of configuredServers(join(ctx.cwd, '.pi'))) servers.add(name);
  for (const entry of pi.getSettings().packages ?? []) addPackage(typeof entry === 'string' ? entry : entry.source);
  for (const { sourceInfo: info, source, name } of pi.getCommands()) {
    if (info.origin === 'package') addPackage(info.source);
    if (source === 'extension') addExtension(info);
    else if (source === 'skill') add(resource('Skills', name.replace(/^skill:/, ''), info));
    else add(resource('Prompts', name, info));
  }
  const active = new Set(pi.getActiveTools());
  for (const tool of pi.getAllTools()) {
    if (tool.exposure === 'hidden') continue;
    const { name, sourceInfo: info, description, parameters } = tool;
    if (info.origin === 'package') addPackage(info.source);
    addExtension(info);
    const server = serverName(tool);
    if (server) servers.add(server);
    const row = resource('Tools', name, info, tool);
    const declared = originals.get(row.id) ?? active.has(name);
    row.indirect = tool.exposure === 'codemode' || tool.exposure === 'deferred';
    row.initial = row.indirect || declared;
    if (!row.indirect || declared) row.tokens = Math.ceil(Buffer.byteLength(JSON.stringify({ name, description, parameters })) / 4);
    add(row);
  }
  for (const name of servers) {
    add({ group: 'MCP Servers', name, id: key('server', name), parents: [], initial: true, detail: '' });
  }
  for (const { name, path } of ctx.ui.getAllThemes()) {
    add({ group: 'Themes', name, id: key('theme', name), parents: [], initial: name === theme,
      detail: path ? 'installed' : 'built-in' });
  }
  const list = [...rows.values()];
  const counts = new Map<string, number>();
  const names = new Set<string>();
  const duplicates = new Set<string>();
  for (const row of list) {
    const name = `${row.group}:${row.name}`;
    if (names.has(name)) duplicates.add(name);
    names.add(name);
    if (row.group === 'Extensions') continue;
    for (const id of row.parents) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  for (const row of list) {
    if (duplicates.has(`${row.group}:${row.name}`)) row.name += ` [${row.id.slice(0, 10)}]`;
    if (!['Packages', 'Extensions', 'MCP Servers'].includes(row.group)) continue;
    const count = counts.get(row.id) ?? 0;
    row.readonly = !count && row.group === 'Extensions';
    const empty = row.group === 'MCP Servers' ? 'tools unknown · see /mcp' : 'startup only';
    const unit = row.group === 'Packages' ? 'resources' : 'tools';
    row.detail = count ? `${count} known ${unit}` : empty;
  }
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

function differences(a: Choices, b: Choices) {
  return [...new Set([...a.keys(), ...b.keys()])].filter(id => a.get(id) !== b.get(id)).length;
}

function change(draft: Choices, row: Row, value: boolean) {
  if (row.readonly) return;
  if (value === row.initial) draft.delete(row.id);
  else draft.set(row.id, value);
}

function label(row: Row, draft: Choices, current: Choices) {
  const filter = row.indirect || ['Packages', 'Extensions', 'MCP Servers'].includes(row.group);
  const on = filter ? 'allowed' : 'active';
  const off = filter ? 'filtered' : 'inactive';
  const indicator = enabled(row, draft) ? on : off;
  const state = allowed(row, draft) ? indicator : 'blocked by parent';
  const mark = draft.get(row.id) === current.get(row.id) ? '' : ' *';
  return `${row.name} · ${row.readonly ? 'view only' : state}${mark} · ${row.detail}`;
}

function stageTrim(rows: Row[], draft: Choices, targets: string[]) {
  if (!targets.length) return false;
  for (const target of targets) {
    if (!/^(tool|skill):[\w.-]+$/.test(target) || target === 'skill:trim-context') return false;
    const group = target.startsWith('tool:') ? 'Tools' : 'Skills';
    const row = rows.find(item => item.group === group && item.name === target.slice(target.indexOf(':') + 1));
    if (!row || !enabled(row, draft)) return false;
    change(draft, row, false);
  }
  return true;
}

function pickResource(ctx: ExtensionCommandContext, title: string, options: string[], index: number) {
  return ctx.ui.custom<string | undefined>((tui, theme, _keys, done) => {
    const list = new SelectList(options.map(value => ({ value, label: value })), 10, getSelectListTheme());
    list.setSelectedIndex(index);
    list.onSelect = item => done(item.value);
    list.onCancel = () => done(undefined);

    const panel = new Container();
    panel.addChild(new DynamicBorder());
    panel.addChild(new Text(theme.fg('accent', theme.bold(title)), 1, 1));
    panel.addChild(list);
    panel.addChild(new Text(`↑↓ navigate  ${keyHint('tui.select.confirm', 'select')}  ${keyHint('tui.select.cancel', 'cancel')}`, 1, 1));
    panel.addChild(new DynamicBorder());
    return {
      capturesViewportInput: list.capturesViewportInput,
      render: width => panel.render(width),
      invalidate: () => panel.invalidate(),
      handleInput(data) {
        // Keep the shortcuts from Pi's standard extension picker.
        if (data === 'j') list.handleInput('\x1b[B');
        else if (data === 'k') list.handleInput('\x1b[A');
        else list.handleInput(data === '\n' ? '\r' : data);
        tui.requestRender();
      },
    };
  }, { blocked: { kind: 'question', message: title.split('\n')[0] } });
}

async function edit(ctx: ExtensionCommandContext, inventory: () => Row[], current: Choices,
  currentModel: Selection, args: string, store?: Store) {
  const { ui } = ctx;
  const draft = new Map(current);
  let rows = inventory();
  const native = store && canSaveStartup(store.root, ctx.cwd, ctx.isProjectTrusted());
  let compactionModel = currentModel;
  if (args) {
    const [action, ...targets] = args.split(/\s+/);
    if (action !== 'trim' || !stageTrim(rows, draft, targets)) {
      ui.notify('Expected trim with exact active tool:name or skill:name entries. Nothing changed.', 'warning');
      return;
    }
    const review = await ui.select('Review filters before applying', ['Continue', 'Cancel', ...targets]);
    if (review !== 'Continue') return;
  }
  let group: Group | undefined;
  let search: string | undefined;
  // A toggle changes labels and the Apply/Save prefix, but not the order within navigation.
  let navigationIndex: number | undefined;
  for (;;) {
    const categories = groups.map(name => `${name} (${rows.filter(row => row.group === name).length})`);
    const modelLabel = `Compaction model · ${describeModel(compactionModel)}${compactionModel === currentModel ? '' : ' *'}`;
    const pending = differences(current, draft) + Number(compactionModel !== currentModel);
    const controls = pending ? [`Apply (${pending}) · this session`] : [];
    const migrate = native && rows.some(row => ['Packages', 'MCP Servers'].includes(row.group) && draft.get(row.id) === false);
    if (store && (migrate || differences(store.saved, draft) || store.compactionModel !== compactionModel)) controls.push('Save for project');
    const items = rows.filter(row => (!group || row.group === group) && (search === undefined ||
      `${row.name} ${row.detail} ${row.group}`.toLowerCase().includes(search)));
    const inside = group || search !== undefined;
    const labels = inside ? items.map(row => `${label(row, draft, current)}${group ? '' : ` · ${row.group}`}`) : [];
    const bulk = group && group !== 'Themes' && search === undefined && items.some(r => !r.readonly);
    const navigation = inside ? ['Back', 'Search', ...(bulk ? ['Enable all', 'Disable all'] : []), 'Cancel', ...labels]
      : [...categories, modelLabel, 'Search', 'Settings', 'Refresh', 'Cancel'];
    const estimate = rows.reduce((n, r) => n + (r.tokens && enabled(r, draft) ? r.tokens : 0), 0);
    const title = `Context · ${group ?? 'Plain Pi'} · ${pending} staged\nEstimated full tool schemas: ~${estimate} tokens`;
    const hint = group ? hints[group] : 'Choose a group or search across groups.';
    const note = group === 'Themes' && ctx.mode !== 'tui' ? 'Themes are available in interactive Pi.' : hint;
    const filter = search === undefined ? '' : ` · ${items.length} matches`;
    const prompt = `${title}${filter}\n${note}`;
    const options = [...controls, ...navigation];
    const index = navigationIndex === undefined ? 0 : controls.length + navigationIndex;
    const selected = inside && ctx.mode === 'tui'
      ? await pickResource(ctx, prompt, options, index)
      : await ui.select(prompt, options);
    navigationIndex = undefined;
    if (selected === 'Cancel' || (!selected && !inside)) return;
    if (!selected || selected === 'Back') {
      if (search === undefined) group = undefined;
      else search = undefined;
    } else if (selected === 'Refresh') {
      rows = inventory();
    } else if (selected === 'Search') {
      const text = await ui.input('Filter by name or source');
      if (text !== undefined) search = text.trim().toLowerCase() || undefined;
    } else if (selected === modelLabel) {
      compactionModel = await pickModel(ctx, compactionModel);
    } else if (selected === 'Settings') {
      const option = await ui.select(`Project: ${store?.root ?? 'session only'}\nApply is temporary. Save restores choices on startup.`,
        ['Back', 'Reset to Pi defaults', 'Startup and reload help']);
      if (option === 'Reset to Pi defaults') {
        draft.clear();
        compactionModel = undefined;
      }
      if (option === 'Startup and reload help') ui.notify(`${hints.Extensions}\n${hints['MCP Servers']}\n${hints.Tools}`, 'info');
    } else if (selected === 'Save for project' && store && compactionModel !== null) {
      if (!native && store.managed.some(item => draft.get(item.id) !== false)) {
        ui.notify('To restore startup settings, start Pi at the trusted project root.', 'warning');
        continue;
      }
      const plan = native ? startupPlan(store.root, getAgentDir(), rows, draft, store.managed) : undefined;
      const files = plan?.updates.map(update => `.pi/${basename(update.file)}`).join(', ');
      let scope = native ? 'Private preferences only. No startup changes.'
        : 'Private preferences only. Start Pi at the trusted project root to change startup.';
      if (files && plan) {
        const changes = [...plan.managed, ...store.managed].filter(item => !plan.managed.includes(item) || !store.managed.includes(item));
        const summary = changes.map(item => {
          const name = rows.find(row => row.id === item.id)?.name ?? item.id.slice(0, 10);
          return `${draft.get(item.id) === false ? 'Disable' : 'Restore'} ${name}`;
        });
        scope = `Write ${files}. These files can contain local paths. Restart Pi to change startup.\n${summary.join('\n')}`;
      }
      if (await ui.confirm('Save project preferences and apply?', `Project: ${store.root}\nCompaction: ${describeModel(compactionModel)}\n${scope}`)) {
        store.save(draft, compactionModel, plan);
        ui.notify(files ? `Saved ${files}. Restart Pi to use the startup settings.` : 'Saved private preferences.', 'info');
        return { draft, compactionModel };
      }
    } else if (selected === `Apply (${pending}) · this session`) return { draft, compactionModel };
    else if (selected === 'Enable all' || selected === 'Disable all') {
      navigationIndex = navigation.indexOf(selected);
      for (const row of items) change(draft, row, selected === 'Enable all');
    } else if (categories.includes(selected)) group = groups[categories.indexOf(selected)];
    else {
      const row = items[labels.indexOf(selected)];
      if (!row) continue;
      navigationIndex = navigation.indexOf(selected);
      if (row.readonly) ui.notify(hints[row.group], 'info');
      else if (!allowed(row, draft)) ui.notify('Enable the parent first.', 'warning');
      else if (row.group === 'Themes') {
        for (const item of rows) if (item.group === 'Themes') change(draft, item, row === item);
      } else change(draft, row, !enabled(row, draft));
    }
  }
}

export function plainContext(pi: ExtensionAPI, self: string) {
  let store: Store | undefined;
  let current: Choices = new Map();
  const originals: Choices = new Map();
  let initialTheme: string | undefined;
  let compactionModel: Selection;
  registerCompaction(pi, () => compactionModel);

  function selectTools(names: string[]) {
    const active = new Set(names);
    for (const tool of pi.getAllTools()) {
      if (tool.exposure === 'hidden') continue;
      const row = resource('Tools', tool.name, tool.sourceInfo, tool);
      const controlled = current.has(row.id) || !allowed(row, current);
      if (!controlled && !originals.has(row.id)) continue;
      if (!originals.has(row.id)) originals.set(row.id, active.has(tool.name));
      row.initial = originals.get(row.id) ?? false;
      if (enabled(row, current)) active.add(tool.name);
      else active.delete(tool.name);
      if (!controlled) originals.delete(row.id);
    }
    return [...active];
  }

  function syncTools() {
    const before = pi.getActiveTools();
    const after = selectTools(before);
    if (before.length !== after.length || before.some((name, i) => name !== after[i])) pi.setActiveTools(after);
    const selected = new Set(after);
    return before.filter(name => !selected.has(name));
  }

  function apply(ctx: ExtensionContext, next: Choices) {
    const previous = current;
    current = next;
    if (!current.size && !previous.size) return;
    syncTools();
    if (ctx.mode !== 'tui') return;
    const themes = ctx.ui.getAllThemes();
    const selected = themes.find(t => current.get(key('theme', t.name)));
    const reset = themes.some(t => previous.get(key('theme', t.name)));
    const name = selected?.name ?? (reset ? initialTheme : undefined);
    if (name && name !== ctx.ui.theme.name) {
      // Passing a string to Pi also saves the global theme. Use the instance instead.
      const theme = ctx.ui.getTheme(name);
      if (!theme || !ctx.ui.setTheme(theme).success) ctx.ui.notify('Theme unavailable. Try /reload.', 'warning');
    }
  }

  pi.on('session_start', (_event, ctx) => {
    initialTheme = ctx.mode === 'tui' ? ctx.ui.theme.name : undefined;
    store = undefined;
    try {
      store = preferences(getAgentDir(), ctx.cwd);
    } catch {
      ctx.ui.notify('Cannot read preferences. Saving is disabled. Choose a model before compaction.', 'warning');
    }
    compactionModel = store ? store.compactionModel : null;
    apply(ctx, new Map(store?.saved));
  });
  pi.on('before_agent_start', event => {
    if (!current.size) return;
    const options = event.systemPromptOptions;
    options.skills = options.skills.filter(skill => enabled(resource('Skills', skill.name, skill.sourceInfo), current));
    // Include tools registered since session_start, for example by a connecting server.
    options.selectedTools = selectTools(options.selectedTools);
  });
  // Built-in MCP may finish connecting after our before_agent_start handler. Pi has
  // already assembled this run's declarations at agent_start. Update the live set and
  // omit those late declarations from the outgoing copy, never the session entries.
  let late = new Set<string>();
  pi.on('agent_start', () => {
    late = new Set(current.size ? syncTools() : []);
  });
  pi.on('context_with_system', event => {
    if (!late.size) return;
    return { messages: event.messages.map(message => {
      if (message.role !== 'system') return message;
      return { ...message, toolsAdded: message.toolsAdded?.filter(tool => !late.has(tool.name)),
        toolsRemoved: message.toolsRemoved?.filter(tool => !late.has(tool.name)) };
    }) };
  });
  // Inactive codemode and deferred tools are still callable through other tools.
  pi.on('tool_call', event => {
    if (!current.size) return;
    const tool = pi.getAllTools().find(t => t.name === event.toolName);
    if (!tool) return;
    const row = resource('Tools', tool.name, tool.sourceInfo, tool);
    if (!enabled(row, current)) return { block: true, reason: 'Tool disabled in /context.' };
  });
  pi.on('input', (event, ctx) => {
    if (!current.size || !event.text.startsWith('/')) return;
    const name = event.text.slice(1).split(/\s/, 1)[0];
    const cmd = pi.getCommands().find(c => c.name === name);
    if (!cmd || cmd.source === 'extension') return;
    const row = cmd.source === 'skill' ? resource('Skills', name.slice(6), cmd.sourceInfo) : resource('Prompts', name, cmd.sourceInfo);
    if (enabled(row, current)) return;
    ctx.ui.notify(`/${name} is disabled in /context.`, 'warning');
    return { action: 'handled' };
  });

  return async (ctx: ExtensionCommandContext, args: string) => {
    if (args !== 'status') {
      const result = await edit(ctx, () => inventory(pi, ctx, self, originals, initialTheme, store?.managed),
        current, compactionModel, args, store);
      if (!result) return;
      compactionModel = result.compactionModel;
      apply(ctx, result.draft);
    }
    const names = pi.getActiveTools();
    ctx.ui.notify(`Active tools (${names.length}): ${names.join(', ') || 'none'}\n` +
      `${current.size} overrides · ${store?.saved.size ?? 0} saved · ${store?.managed.length ?? 0} managed startup overrides\n` +
      `Compaction: ${describeModel(compactionModel)} · saved: ${store ? describeModel(store.compactionModel) : 'unavailable'}`, 'info');
  };
}
