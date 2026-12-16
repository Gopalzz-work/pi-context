import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export type Choices = Map<string, boolean>;

// Keep paths, package URLs, and project-controlled configuration out of the preference file.
export function key(...parts: string[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

function projectRoot(cwd: string) {
  const start = realpathSync(cwd);
  let fallback: string | undefined;
  for (let dir = start; ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return dir;
    if (!fallback && existsSync(join(dir, '.pi', 'settings.json'))) fallback = dir;
    if (dirname(dir) === dir) return fallback ?? start;
  }
}

export type Update = { file: string; before: string | undefined; after: string };

export function readConfig(file: string) {
  const folder = lstatSync(dirname(file), { throwIfNoEntry: false });
  if (folder && !folder.isDirectory()) throw Error('Invalid configuration directory');
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return undefined;
  if (!stat.isFile() || stat.size > 1024 * 1024) throw Error('Invalid configuration file');
  return readFileSync(file, 'utf8');
}

// Stage all files before replacing any. Keep the exclusive preferences lock until the last rename.
function commit(updates: Update[]) {
  const staged = new Set<string>();
  const written: Update[] = [];
  try {
    for (const { file, before, after } of updates) {
      if (Buffer.byteLength(after) > 1024 * 1024) throw Error('Configuration too large');
      if (readConfig(file) !== before) throw Error('Configuration changed');
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      const temp = `${file}.tmp`;
      writeFileSync(temp, after, { flag: 'wx', mode: 0o600 });
      staged.add(temp);
    }
    for (const update of updates.toReversed()) {
      const { file, before } = update;
      if (readConfig(file) !== before) throw Error('Configuration changed');
      renameSync(`${file}.tmp`, file);
      staged.delete(`${file}.tmp`);
      written.push(update);
    }
  } catch (error) {
    const failures = [error];
    for (const { file, before, after } of written.reverse()) {
      try {
        if (readConfig(file) !== after) continue;
        if (before === undefined) unlinkSync(file);
        else {
          writeFileSync(`${file}.tmp`, before, { flag: 'wx', mode: 0o600 });
          staged.add(`${file}.tmp`);
          renameSync(`${file}.tmp`, file);
          staged.delete(`${file}.tmp`);
        }
      } catch (failure) {
        failures.push(failure);
      }
    }
    if (failures.length > 1) throw new AggregateError(failures, 'Incomplete rollback');
    throw error;
  } finally {
    for (const temp of staged) unlinkSync(temp);
  }
}

export function validModelId(value: unknown): value is string {
  return typeof value === 'string' && /^[^/]+\/.+$/u.test(value) &&
    ![...value].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
}

// Record ownership and the prior shape, not the package source or server definition.
export type Managed = {
  id: string;
  target: string;
  signature: string;
  prior: 'added' | 'string' | 'filters' | 'server' | 'enabled' | 'inherited';
  empty?: string[];
};
export type StartupPlan = { managed: Managed[]; updates: Update[] };

function isManaged(item: unknown): item is Managed {
  return !!item && typeof item === 'object' && 'id' in item && typeof item.id === 'string' && /^[a-f0-9]{64}$/.test(item.id) &&
    'target' in item && typeof item.target === 'string' && /^[a-f0-9]{64}$/.test(item.target) &&
    'signature' in item && typeof item.signature === 'string' && /^[a-f0-9]{64}$/.test(item.signature) &&
    (!('empty' in item) || (Array.isArray(item.empty) && item.empty.every(name => typeof name === 'string'))) &&
    'prior' in item && typeof item.prior === 'string' && ['added', 'string', 'filters', 'server', 'enabled', 'inherited'].includes(item.prior);
}

function decode(text: string | undefined) {
  const choices: Choices = new Map();
  if (text === undefined) return { choices, managed: [], compactionModel: undefined };
  const data: unknown = JSON.parse(text);
  if (!data || typeof data !== 'object' || !('version' in data) || data.version !== 1 ||
      !('choices' in data) || !Array.isArray(data.choices)) throw Error('Invalid preferences');
  for (const item of data.choices) {
    if (!Array.isArray(item) || item.length !== 2 || typeof item[0] !== 'string' ||
        !/^[a-f0-9]{64}$/.test(item[0]) || typeof item[1] !== 'boolean' || choices.has(item[0])) {
      throw Error('Invalid choice');
    }
    choices.set(item[0], item[1]);
  }
  const compactionModel = 'compactionModel' in data ? data.compactionModel : undefined;
  if (compactionModel !== undefined && !validModelId(compactionModel)) throw Error('Invalid compaction model');
  const managed: unknown = 'managed' in data ? data.managed : [];
  if (!Array.isArray(managed) || !managed.every(isManaged)) throw Error('Invalid startup preferences');
  return { choices, managed, compactionModel };
}

export function preferences(agent: string, cwd: string) {
  const root = projectRoot(cwd);
  const file = join(agent, 'pi-context', `${key(root)}.json`);
  let revision = readConfig(file);
  const state = decode(revision);
  const saved = state.choices;
  return {
    root, saved,
    get compactionModel() { return state.compactionModel; },
    get managed(): Managed[] { return state.managed; },
    save(choices: Choices, compactionModel?: string, startup?: StartupPlan) {
      if (compactionModel !== undefined && !validModelId(compactionModel)) throw Error('Invalid compaction model');
      const managed = startup?.managed ?? state.managed;
      const next = `${JSON.stringify({ version: 1, choices: [...choices], compactionModel, managed })}\n`;
      commit([{ file, before: revision, after: next }, ...(startup?.updates ?? [])]);
      state.managed = managed;
      revision = next;
      state.compactionModel = compactionModel;
      if (choices !== saved) {
        saved.clear();
        for (const [id, state] of choices) saved.set(id, state);
      }
    },
  };
}
