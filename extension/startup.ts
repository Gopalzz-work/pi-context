import { realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { key, readConfig, type Choices, type Managed, type StartupPlan } from './preferences.ts';

export class StartupConflict extends Error {}

type Config = Record<string, unknown>;
type Target = { group: string; id: string };
const fields = ['extensions', 'skills', 'prompts', 'themes'];

function object(value: unknown): Config {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected an object');
  return Object.fromEntries(Object.entries(value));
}

function load(directory: string, name: string) {
  const file = join(directory, name);
  const before = readConfig(file);
  const data = before === undefined ? {} : object(JSON.parse(before.replace(/^\uFEFF/, '')));
  return { file, before, data };
}

function packages(data: Config): unknown[] {
  if (data.packages === undefined) return [];
  if (!Array.isArray(data.packages)) throw Error('Invalid packages');
  return data.packages;
}

function source(entry: unknown) {
  const name = typeof entry === 'string' ? entry : object(entry).source;
  if (typeof name !== 'string' || !name.trim()) throw Error('Invalid package source');
  return name;
}

// A relative package path is relative to the settings file, not to the session cwd.
function scoped(name: string, directory: string) {
  if (/^(?:npm:|git:|https?:|ssh:|git@|~[/\\])/.test(name)) return name;
  return resolve(directory, name);
}

function patterns(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every(item => typeof item === 'string')) throw Error('Invalid package filter');
  return value;
}

function disablePackage(entries: unknown[], globals: unknown[], directory: string, agent: string, id: string): Managed | undefined {
  const local = entries.find(entry => key('package', source(entry)) === id);
  const global = globals.find(entry => key('package', source(entry)) === id);
  if (!local && !global) return; // Temporary -e package.
  const name = local ? source(local) : scoped(source(global), agent);
  if (!local && (/[?#\r\n]/.test(name) || /:\/\/[^/]*@/.test(name))) throw Error('Private package source');
  const matches = entries.filter(entry => scoped(source(entry), directory) === scoped(name, directory));
  if (matches.length > 1) throw Error('Ambiguous package');
  const previous = matches[0];
  let prior: Managed['prior'];
  let entry: Config;
  if (previous === undefined) {
    prior = 'added';
    entry = { source: name, autoload: false };
  } else if (typeof previous === 'string') {
    prior = 'string';
    entry = { source: previous };
  } else {
    prior = 'filters';
    entry = object(previous);
  }
  const empty = fields.filter(field => field in entry && !patterns(entry[field]).length);
  // Empty arrays do not disable an inherited package. A delta needs a negative glob.
  for (const field of fields) {
    const list = patterns(entry[field]);
    if (entry.autoload !== false && list.some(p => p.startsWith('+'))) throw Error('Conflicting exact include');
    if (entry.autoload !== false && field in entry && !list.length) continue;
    entry[field] = [...list, '!*'];
  }
  if (previous === undefined) entries.push(entry);
  else entries[entries.indexOf(previous)] = entry;
  return { id, target: key('package', source(entry)), prior, empty, signature: key(JSON.stringify(entry)) };
}

function restorePackage(entries: unknown[], marker: Managed) {
  const index = entries.findIndex(item => key('package', source(item)) === marker.target);
  if (index < 0) return;
  const entry = object(entries[index]);
  for (const field of fields) {
    const list = patterns(entry[field]);
    if (marker.prior === 'filters' && entry.autoload !== false && field in entry && !list.length) continue;
    if (list.at(-1) !== '!*') throw Error('Project filters changed');
    if (list.length === 1 && !marker.empty?.includes(field)) delete entry[field];
    else entry[field] = list.slice(0, -1);
  }
  if (marker.prior === 'added' && entry.autoload === false && Object.keys(entry).length === 2) entries.splice(index, 1);
  else if (marker.prior === 'string' && Object.keys(entry).length === 1) entries[index] = source(entry);
  else entries[index] = entry;
}

function servers(data: Config) {
  return data.mcpServers === undefined ? {} : object(data.mcpServers);
}

function disableServer(local: Config, global: Config, id: string): Managed | undefined {
  const name = [...Object.keys(local), ...Object.keys(global)].find(n => key('server', n) === id);
  if (!name) return; // An extension registration has no file-backed transport to override.
  if (!/^[\w-]+$/.test(name) || name === '__proto__') throw Error('Invalid server name');
  const exists = Object.hasOwn(local, name);
  const entry = exists ? object(local[name]) : {};
  if (entry.enabled !== undefined && typeof entry.enabled !== 'boolean') throw Error('Invalid server state');
  if (entry.enabled === false) return;
  let prior: Managed['prior'] = 'inherited';
  if (exists) prior = entry.enabled === true ? 'enabled' : 'server';
  local[name] = { ...entry, enabled: false };
  return { id, target: id, prior, signature: key(JSON.stringify(local[name])) };
}

function restoreServer(local: Config, marker: Managed) {
  const name = Object.keys(local).find(n => key('server', n) === marker.target);
  if (!name) return;
  const entry = object(local[name]);
  if (entry.enabled !== false) return;
  if (marker.prior === 'enabled') entry.enabled = true;
  else delete entry.enabled;
  if (marker.prior === 'inherited' && !Object.keys(entry).length) delete local[name];
  else local[name] = entry;
}

export function canSaveStartup(root: string, cwd: string, trusted: boolean) {
  return trusted && root === realpathSync(cwd);
}

export function startupPlan(root: string, agent: string, rows: Target[], draft: Choices, previous: Managed[]): StartupPlan {
  const directory = join(root, '.pi');
  if (directory === realpathSync(agent)) throw Error('Project and agent directories overlap');
  const managed: Managed[] = [];
  const pending = rows.filter(row => draft.get(row.id) === false);
  const plan: StartupPlan = { managed, updates: [] };
  function update(name: string, group: string, edit: (data: Config, global: Config, remove: Managed[], add: Target[]) => void) {
    const isPackage = group === 'Packages';
    const markers = previous.filter(item => ['added', 'string', 'filters'].includes(item.prior) === isPackage);
    const requested = pending.filter(row => row.group === group);
    if (!markers.length && !requested.length) return;
    const { file, before, data } = load(directory, name);
    const original = JSON.stringify(data);
    const current = new Map<string, unknown>();
    if (isPackage) {
      for (const entry of packages(data)) current.set(key('package', source(entry)), entry);
    } else {
      for (const [server, entry] of Object.entries(servers(data))) current.set(key('server', server), entry);
    }
    const remove: Managed[] = [];
    for (const item of markers) {
      if (!current.has(item.target)) continue; // A missing override can be created again on save.
      if (key(JSON.stringify(current.get(item.target))) !== item.signature) {
        throw new StartupConflict(`A managed entry in .pi/${name} changed. Review that file before saving. No preferences changed.`);
      }
      if (draft.get(item.id) === false) managed.push(item);
      else remove.push(item);
    }
    const add = requested.filter(row => !managed.some(item => item.id === row.id));
    if (!remove.length && !add.length) return;
    edit(data, add.length ? load(agent, name).data : {}, remove, add);
    if (JSON.stringify(data) !== original) plan.updates.push({ file, before, after: `${JSON.stringify(data, null, 2)}\n` });
  }
  update('settings.json', 'Packages', (data, global, remove, add) => {
    const entries = packages(data);
    const globals = packages(global);
    for (const item of remove) restorePackage(entries, item);
    for (const { id } of add) {
      const marker = disablePackage(entries, globals, directory, agent, id);
      if (marker) managed.push(marker);
    }
    if (entries.length) data.packages = entries;
    else if (remove.some(item => item.prior === 'added')) delete data.packages;
  });
  update('mcp.json', 'MCP Servers', (data, global, remove, add) => {
    const local = servers(data);
    const globals = servers(global);
    for (const item of remove) restoreServer(local, item);
    for (const { id } of add) {
      const marker = disableServer(local, globals, id);
      if (marker) managed.push(marker);
    }
    if (Object.keys(local).length) data.mcpServers = local;
    else if (remove.some(item => item.prior === 'inherited')) delete data.mcpServers;
  });
  return plan;
}
