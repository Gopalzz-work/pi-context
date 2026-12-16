import { spawn, spawnSync, which } from 'bun';
import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { comparePrefix } from '../fixtures/replay.ts';
import { withHost } from '../fixtures/pi-host.ts';

const exe = resolve(import.meta.dir, '../../build/dev', process.platform === 'win32' ? 'pi-context.exe' : 'pi-context');
const valid = '{"version":1}';
const changed = '{"version":1,"defaults":{"tool":{"state":"disabled"}}}';
type Env = Record<string, string | undefined>;

function git(cwd: string, env: Env, ...args: string[]) {
  const path = which('git');
  if (!path) throw Error('Git is required');
  expect(spawnSync([path, ...args], { cwd, env }).exitCode).toBe(0);
}

async function prepare(cwd: string, env: Env, shared = false) {
  const path = join(cwd, '.pi', shared ? 'context.json' : 'context.local.json');
  const previous = existsSync(path) ? readFileSync(path, 'utf8') : null;
  const proc = spawn([exe, 'save', ...(shared ? ['--shared'] : [])], {
    cwd, env, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe',
  });
  const timer = setTimeout(() => proc.kill(), 15_000);
  const reader = proc.stdout.getReader();
  const decoder = new TextDecoder();
  let preview = '';
  while (!preview.includes('READY')) {
    const chunk = await reader.read();
    if (chunk.done) break;
    preview += decoder.decode(chunk.value, { stream: true });
  }
  async function finish(action: string, document = valid, original = previous) {
    if (preview.includes('READY')) {
      const revision = original === null ? 'new\n' : `existing ${Buffer.byteLength(original)}\n${original}`;
      proc.stdin.write(`${action}\n${revision}${document}`);
      proc.stdin.end();
    }
    const [code, error] = await Promise.all([proc.exited, proc.stderr.text()]);
    clearTimeout(timer);
    return { code, error };
  }
  return { preview, finish };
}

test('outside Git, preview the destination before creating anything and confirm the root', async () => {
  await withHost(async ({ cwd, env, wire }) => {
    const personal = join(cwd, '.pi/context.local.json');
    const first = await prepare(cwd, env);
    expect(first.preview).toContain('context.local.json');
    expect(first.preview).toContain('confirm-root');
    expect(existsSync(join(cwd, '.pi'))).toBe(false);
    expect((await first.finish('save')).code).not.toBe(0);
    expect(existsSync(personal)).toBe(false);
    const second = await prepare(cwd, env);
    expect((await second.finish('confirm-root')).code).toBe(0);
    expect(readFileSync(personal, 'utf8')).toBe(valid);
    const team = await prepare(cwd, env, true);
    expect(team.preview).toContain('/context.json');
    expect((await team.finish('save', changed)).code).toBe(0);
    expect(readFileSync(join(cwd, '.pi/context.json'), 'utf8')).toBe(changed);
    expect(readFileSync(personal, 'utf8')).toBe(valid);
    expect(wire.requests.length).toBe(0);
  });
}, 45_000);

test('Git consent, tracked warnings and two independent writers preserve the winner', async () => {
  await withHost(async ({ cwd, env }) => {
    git(cwd, env, 'init', '-q');
    const file = join(cwd, '.pi/context.local.json');
    const ignore = join(cwd, '.gitignore');
    const [first, late] = await Promise.all([prepare(cwd, env), prepare(cwd, env)]);
    expect(first.preview).toContain('not ignored');
    expect(first.preview).toContain('save-ignore');
    expect((await first.finish('save')).code).toBe(0);
    expect(existsSync(ignore)).toBe(false);
    const stale = await late.finish('save', changed);
    expect(stale.code).toBe(4);
    expect(stale.error).toContain('reload');
    expect(readFileSync(file, 'utf8')).toBe(valid);
    writeFileSync(ignore, 'node_modules/');
    const pending = join(cwd, '.pi/.pi-context.tmp');
    writeFileSync(pending, 'interrupted');
    expect((await (await prepare(cwd, env)).finish('save-ignore', changed)).code).not.toBe(0);
    expect(readFileSync(ignore, 'utf8')).toBe('node_modules/');
    expect(readFileSync(file, 'utf8')).toBe(valid);
    renameSync(pending, join(cwd, 'recovered'));
    expect((await (await prepare(cwd, env)).finish('save-ignore', changed)).code).toBe(0);
    expect(readFileSync(ignore, 'utf8')).toBe('node_modules/\n/.pi/context.local.json\n/.pi/.pi-context.tmp\n');
    git(cwd, env, 'check-ignore', '-q', '.pi/context.local.json');
    git(cwd, env, 'check-ignore', '-q', '.pi/.pi-context.tmp');
    const editor = await prepare(cwd, env);
    const staleBytes = changed.replace('disabled', 'inherit ');
    expect((await editor.finish('save', valid, staleBytes)).code).toBe(4);
    git(cwd, env, 'add', '-f', '.pi/context.local.json');
    const redirected = await prepare(cwd, { ...env, GIT_INDEX_FILE: join(cwd, 'alternate-index') });
    expect((await redirected.finish('save')).code).not.toBe(0);
    const tracked = await prepare(cwd, env);
    expect(tracked.preview).toContain('tracked');
    expect((await tracked.finish('cancel')).code).toBe(0);
    expect(readFileSync(file, 'utf8')).toBe(changed);
  });
}, 60_000);

test('theme saves check the final choices in both files before writing', async () => {
  await withHost(async ({ cwd, agent, env }) => {
    const dir = join(cwd, '.pi');
    const file = join(dir, 'context.local.json');
    const shared = join(dir, 'context.json');
    mkdirSync(dir);
    mkdirSync(join(agent, 'themes'));
    for (const name of ['day', 'night']) {
      writeFileSync(join(agent, 'themes', `${name}.json`), JSON.stringify({ name }));
    }
    const enabled = { state: 'enabled' };
    const day = JSON.stringify({ version: 1, resources: { 'theme:global:day': enabled } });
    const night = JSON.stringify({ version: 1, resources: { 'theme:global:night': enabled } });
    writeFileSync(shared, day);
    writeFileSync(file, valid);
    const pending = await prepare(cwd, env);
    const rejected = await pending.finish('save', night);
    expect(rejected.code).toBe(2);
    expect(rejected.error).toContain('Multiple initial themes');
    expect(readFileSync(file, 'utf8')).toBe(valid);
    const swap = JSON.stringify({ version: 1, resources: {
      'theme:global:night': enabled, 'theme:global:day': { state: 'disabled' }, 'theme:global:missing': enabled,
    } });
    expect((await (await prepare(cwd, env)).finish('save', swap)).code).toBe(0);
    const both = JSON.stringify({ version: 1, resources: { 'theme:global:day': enabled, 'theme:global:night': enabled } });
    expect((await (await prepare(cwd, env, true)).finish('save', both)).code).toBe(2);
    expect(readFileSync(shared, 'utf8')).toBe(day);
    expect(readFileSync(file, 'utf8')).toBe(swap);
    expect(spawnSync([exe, 'doctor'], { cwd, env }).exitCode).toBe(0);
    writeFileSync(join(agent, 'themes/duplicate.json'), '{"name":"day"}');
    const ambiguous = await (await prepare(cwd, env)).finish('save', valid);
    expect(ambiguous.code).toBe(2);
    expect(ambiguous.error).toContain('Ambiguous theme name');
    expect(readFileSync(file, 'utf8')).toBe(swap);
  });
}, 45_000);

test('a redirect after preview cannot write outside the approved project', async () => {
  await withHost(async ({ root, cwd, env }) => {
    git(cwd, env, 'init', '-q');
    const dir = join(cwd, '.pi');
    const other = join(root, 'other');
    mkdirSync(dir);
    mkdirSync(other);
    writeFileSync(join(dir, 'context.local.json'), valid);
    const pending = await prepare(cwd, env);
    renameSync(dir, join(cwd, 'old'));
    symlinkSync(other, dir, process.platform === 'win32' ? 'junction' : 'dir');
    expect((await pending.finish('save', changed)).code).not.toBe(0);
    expect(existsSync(join(other, 'context.local.json'))).toBe(false);
    expect(readFileSync(join(cwd, 'old/context.local.json'), 'utf8')).toBe(valid);
  });
}, 45_000);

test('a no-op during a turn preserves the running prefix and native settings', async () => {
  await withHost(async ({ cwd, agent, root, wire, run, env }) => {
    const dir = join(cwd, '.pi');
    mkdirSync(dir);
    const file = join(dir, 'context.local.json');
    writeFileSync(file, valid);
    const settings = [dir, agent].map(base => join(base, 'settings.json'));
    for (const path of settings) writeFileSync(path, '{}\n');
    const session = join(root, 'active.jsonl');
    const header = { type: 'session', version: 3, id: 'fixed-session', timestamp: '2026-01-01T00:00:00.000Z', cwd };
    writeFileSync(session, `${JSON.stringify(header)}\n`);
    let status = -1;
    wire.onFirstReply(async () => {
      status = (await (await prepare(cwd, env)).finish('save')).code;
    });
    await run([join(import.meta.dir, '../fixtures/session.mjs'), session, 'save']);
    expect(status).toBe(0);
    expect(wire.requests.length).toBe(2);
    expect(comparePrefix(wire.requests[0], wire.requests[1])).toBeNull();
    for (const path of settings) expect(readFileSync(path, 'utf8')).toBe('{}\n');
    expect(readFileSync(file, 'utf8')).toBe(valid);
  });
}, 45_000);
