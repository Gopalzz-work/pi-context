import { spawn } from 'bun';
import { expect, test } from 'bun:test';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withHost } from '../fixtures/pi-host.ts';
import { comparePrefix } from '../fixtures/replay.ts';

const exe = resolve(import.meta.dir, '../../build/dev', process.platform === 'win32' ? 'pi-context.exe' : 'pi-context');
const print = ['--model', 'offline/probe', '--no-approve', '-p'];

async function launch(env: Record<string, string | undefined>, cwd: string, args: string[]) {
  const proc = spawn([exe, ...args], { cwd, env, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
  const timer = setTimeout(() => proc.kill(), 60_000);
  try {
    const [code, error] = await Promise.all([proc.exited, proc.stderr.text(), proc.stdout.text()]);
    return { code, error };
  } finally {
    clearTimeout(timer);
  }
}

test('conflicting resume stops before a request and preserves the previous branch bytes', async () => {
  await withHost(async ({ env, cwd, root, wire }) => {
    mkdirSync(join(cwd, '.pi'));
    const file = join(cwd, '.pi/context.json');
    const session = join(root, 'session.jsonl');
    writeFileSync(session, JSON.stringify({ type: 'session', version: 3, id: 'fixed', cwd,
      timestamp: '2026-01-01T00:00:00.000Z' }) + '\n');
    const args = [...print, '--session', session, 'turn'];
    wire.replies.push([{ name: 'read', args: { path: 'sample.txt' } }]);
    expect((await launch(env, cwd, args)).code).toBe(0);
    expect(wire.requests.length).toBe(2);
    const old = readFileSync(session);
    writeFileSync(file, '{"version":1,"resources":{"tool:builtin:read":{"state":"disabled"}}}');
    const refused = await launch(env, cwd, args);
    expect(refused.code).toBe(2);
    expect(refused.error).toContain('fresh session');
    expect(readFileSync(session).equals(old)).toBe(true);
    expect(wire.requests.length).toBe(2);
    expect((await launch(env, cwd, [...print, '--no-session', 'fresh'])).code).toBe(0);
    expect(JSON.stringify(wire.requests[2].tools).includes('"name":"read"')).toBe(false);
    expect(readFileSync(session).equals(old)).toBe(true);
  });
}, 185_000);

for (const configured of [true, false]) test(`running session reports a saved disable, configured=${configured}`, async () => {
  await withHost(async ({ env, cwd, wire }) => {
    mkdirSync(join(cwd, '.pi'));
    const file = join(cwd, '.pi/context.json');
    if (configured) writeFileSync(file, '{"version":1,"resources":{"tool:builtin:read":{"state":"enabled"}}}');
    const proc = spawn([exe, '--mode', 'rpc', '--model', 'offline/probe', '--no-session', '--no-approve'], {
      cwd, env, stdin: 'pipe', stdout: 'pipe', stderr: 'ignore',
    });
    const timer = setTimeout(() => proc.kill(), 55_000);
    try {
      proc.stdin.write('{"type":"get_commands"}\n');
      await proc.stdin.flush();
      const decoder = new TextDecoder();
      const reader = proc.stdout.getReader();
      let text = '';
      while (!text.includes('get_commands')) {
        const chunk = await reader.read();
        if (chunk.done) throw new Error('Session closed before command registration');
        text += decoder.decode(chunk.value);
      }
      writeFileSync(file, '{"version":1,"resources":{"tool:builtin:read":{"state":"disabled"},"tool:builtin:find":{"state":"disabled"}}}');
      proc.stdin.write('{"type":"prompt","message":"/context status"}\n');
      proc.stdin.end();
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        text += decoder.decode(chunk.value);
      }
      expect(await proc.exited).toBe(0);
      expect(text).toContain('tool:builtin:read: active enabled, saved disabled');
      expect(text).toContain('tool:builtin:find: active disabled, saved disabled');
      expect(text).toContain('Pi default → shared');
      expect(text).toContain('not enforced');
      expect(wire.requests.length).toBe(0);
    } finally {
      clearTimeout(timer);
      if (proc.exitCode === null) proc.kill();
    }
  });
}, 65_000);

test('codemode only remains stable for a second turn of the same managed session', async () => {
  await withHost(async ({ agent, cwd, env, wire }) => {
    mkdirSync(join(cwd, '.pi'));
    writeFileSync(join(cwd, '.pi/context.json'), '{"version":1,"resources":{"tool:builtin:read":{"state":"enabled"}}}');
    writeFileSync(join(agent, 'settings.json'), '{"defaultTools":["+codemode"],"codemode":{"mode":"only"}}');
    const two = await launch(env, cwd, [...print, '--no-session', 'first', 'second']);
    expect(two.code).toBe(0);
    expect(wire.requests.length).toBe(2);
    expect(comparePrefix(wire.requests[0], wire.requests[1])).toBeNull();
  });
}, 75_000);

test('restoring hidden declarations cannot change historical requests', async () => {
  await withHost(async ({ cwd, env, agent, root, wire }) => {
    mkdirSync(join(cwd, '.pi'));
    writeFileSync(join(cwd, '.pi/context.json'), '{"version":1,"resources":{"tool:builtin:read":{"state":"enabled"}}}');
    const session = join(root, 'history.jsonl');
    const settings = join(agent, 'settings.json');
    const args = [...print, '--session', session, 'test'];
    writeFileSync(settings, '{"defaultTools":["+codemode"],"codemode":{"mode":"on"}}');
    expect((await launch(env, cwd, args)).code).toBe(0);
    const history = readFileSync(session);
    writeFileSync(settings, '{"defaultTools":["+codemode"],"codemode":{"mode":"only"}}');
    expect((await launch(env, cwd, args)).code).toBe(2);
    expect(readFileSync(session).equals(history)).toBe(true);
    expect(wire.requests.length).toBe(1);
  });
}, 130_000);

test('native append-only deferred activation and managed replay send the same sections', async () => {
  await withHost(async ({ cwd, wire, cli, run, agent, env }) => {
    mkdirSync(join(cwd, '.pi'));
    mkdirSync(join(agent, 'extensions'));
    copyFileSync(join(import.meta.dir, '../fixtures/probe-extension.ts'), join(agent, 'extensions/probe.ts'));
    writeFileSync(join(agent, 'settings.json'), '{"defaultTools":["+tool_search"]}');
    writeFileSync(join(cwd, '.pi/context.json'), '{"version":1,"resources":{"tool:builtin:find":{"state":"disabled"}}}');
    const rounds = [];
    for (const name of ['native', 'managed']) {
      // The synthetic provider numbers call IDs from the request array length.
      wire.requests.length = 0;
      const args = [...print, '--session-id', 'append', '--session-dir', join(agent, name), 'discover'];
      wire.replies.push([{ name: 'tool_search', args: { query: 'lookup' } }], [{ name: 'lookup', args: {} }]);
      if (name === 'native') await run([cli, '--exclude-tools', 'find', ...args]);
      else expect((await launch(env, cwd, args)).code).toBe(0);
      expect(wire.requests.length).toBe(3);
      rounds.push(wire.requests.slice());
    }
    const [native, managed] = rounds;
    for (let i = 0; i < 3; ++i) {
      expect(comparePrefix(native[i], managed[i])).toBeNull();
      expect(native[i].input.length).toBe(managed[i].input.length);
    }
    expect(readFileSync(join(cwd, 'counts'), 'utf8').trim().split('\n')).toEqual(['start', 'lookup', 'start', 'lookup']);
  });
}, 125_000);

test('external save does not mutate a running selection or reconnect prefix', async () => {
  await withHost(async ({ env, cwd, wire }) => {
    mkdirSync(join(cwd, '.pi'));
    const file = join(cwd, '.pi/context.json');
    writeFileSync(file, '{"version":1,"resources":{"tool:builtin:read":{"state":"enabled"}}}');
    wire.onFirstReply(async () => {
      writeFileSync(file, '{"version":1,"resources":{"tool:builtin:read":{"state":"disabled"}}}');
      expect((await launch(env, cwd, ['list', '--json'])).code).toBe(0);
    });
    wire.replies.push([{ name: 'read', args: { path: 'sample.txt' } }]);
    expect((await launch(env, cwd, [...print, '--no-session', 'turn'])).code).toBe(0);
    expect(wire.requests.length).toBe(2);
    expect(comparePrefix(wire.requests[0], wire.requests[1])).toBeNull();
    expect(JSON.stringify(wire.requests[1].input).includes('synthetic reply')).toBe(true);
    expect((await launch(env, cwd, [...print, '--no-session', 'fresh'])).code).toBe(0);
    expect(JSON.stringify(wire.requests[2].tools).includes('"name":"read"')).toBe(false);
  });
}, 125_000);
