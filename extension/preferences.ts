import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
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

function read(file: string) {
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
}

export function validModelId(value: unknown): value is string {
  return typeof value === 'string' && /^[^/]+\/.+$/u.test(value) &&
    ![...value].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
}

function decode(text: string | undefined) {
  const choices: Choices = new Map();
  if (text === undefined) return { choices, compactionModel: undefined };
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
  return { choices, compactionModel };
}

export function preferences(agent: string, cwd: string) {
  const root = projectRoot(cwd);
  const file = join(agent, 'pi-context', `${key(root)}.json`);
  let revision = read(file);
  const state = decode(revision);
  const saved = state.choices;
  return {
    root, saved,
    get compactionModel() { return state.compactionModel; },
    save(choices: Choices, compactionModel?: string) {
      if (compactionModel !== undefined && !validModelId(compactionModel)) throw Error('Invalid compaction model');
      const next = `${JSON.stringify({ version: 1, choices: [...choices], compactionModel })}\n`;
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      // Exclusive creation also serializes two Pi sessions saving the same project.
      const temp = `${file}.tmp`;
      writeFileSync(temp, next, { flag: 'wx', mode: 0o600 });
      try {
        if (read(file) !== revision) throw Error('Preferences changed');
        renameSync(temp, file);
      } catch (error) {
        unlinkSync(temp);
        throw error;
      }
      revision = next;
      state.compactionModel = compactionModel;
      if (choices !== saved) {
        saved.clear();
        for (const [id, state] of choices) saved.set(id, state);
      }
    },
  };
}
