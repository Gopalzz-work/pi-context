import { spawn, spawnSync, which } from 'bun';
import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withHost } from '../fixtures/pi-host.ts';
import { mcpServer } from '../fixtures/mcp-server.ts';

const exe = resolve(import.meta.dir, '../../build/dev', process.platform === 'win32' ? 'pi-context.exe' : 'pi-context');

async function turn(cwd: string, env: Record<string, string | undefined>, ...args: string[]) {
  const child = spawn([exe, '--model', 'offline/probe', '-p', ...args, 'test'], {
    cwd, env, stdin: 'ignore', stdout: 'ignore', stderr: 'pipe',
  });
  const timer = setTimeout(() => child.kill(), 80_000);
  try {
    const [code, error] = await Promise.all([child.exited, child.stderr.text()]);
    return { code, error };
  } finally {
    clearTimeout(timer);
  }
}

test('a resumed session cannot change the managed project before activation', async () => {
  await withHost(async ({ root, cwd, env, agent, wire }) => {
    const other = join(root, 'other');
    mkdirSync(join(other, '.pi'), { recursive: true });
    mkdirSync(join(cwd, '.pi'));
    mkdirSync(join(agent, 'extensions'));
    writeFileSync(join(agent, 'extensions/marker.ts'), `import { writeFileSync } from 'node:fs';
      writeFileSync('executed','yes'); export default function() {}`);
    writeFileSync(join(other, '.pi/context.json'), '{"version":1,"defaults":{"extension":{"state":"disabled"}}}');
    const file = join(root, 'other.jsonl');
    const header = JSON.stringify({ type: 'session', version: 3, id: 'other', cwd: other, timestamp: '2026-01-01T00:00:00.000Z' });
    writeFileSync(file, `${header}\n`);
    for (const managed of [true, false]) {
      if (managed) writeFileSync(join(cwd, '.pi/context.json'), '{"version":1,"defaults":{"extension":{"state":"enabled"}}}');
      else writeFileSync(join(cwd, '.pi/context.json'), '{"version":1}');
      const result = await turn(cwd, env, '--session', file);
      expect(result.code).toBe(2);
      expect(result.error).toContain('directory');
      expect(wire.requests.length).toBe(0);
      expect(existsSync(join(cwd, 'executed'))).toBe(false);
      expect(existsSync(join(other, 'executed'))).toBe(false);
      expect(readFileSync(file, 'utf8')).toBe(`${header}\n`);
    }
  });
}, 170_000);

test('a denied trust override cannot activate a global server via the project', async () => {
  const server = mcpServer();
  try {
    await withHost(async ({ cwd, agent, env }) => {
      mkdirSync(join(cwd, '.pi'));
      writeFileSync(join(agent, 'trust.json'), JSON.stringify({ [cwd]: true }));
      writeFileSync(join(agent, 'mcp.json'), JSON.stringify({ mcpServers: { sample: { url: server.url, enabled: false, exposure: 'direct' } } }));
      writeFileSync(join(cwd, '.pi/mcp.json'), '{"mcpServers":{"sample":{"enabled":true}}}');
      writeFileSync(join(cwd, '.pi/context.json'), '{"version":1,"resources":{"server:global:sample":{"startup":"eager"}}}');
      expect((await turn(cwd, env, '--no-session', '--no-approve')).code).toBe(0);
      expect(server.counts.requests).toBe(0);
      expect((await turn(cwd, env, '--no-session')).code).toBe(0);
      expect(server.counts.connect).toBe(1);
    });
  } finally {
    await server.close();
  }
}, 170_000);

test('case variants cannot re-enable an excluded extension on Windows', async () => {
  if (process.platform !== 'win32') return;
  await withHost(async ({ cwd, agent, env, wire }) => {
    mkdirSync(join(cwd, '.pi'));
    mkdirSync(join(agent, 'extensions'));
    writeFileSync(join(agent, 'extensions/sample.ts'), `import {writeFileSync} from 'node:fs';
      writeFileSync('started','1'); export default function() {}`);
    writeFileSync(join(agent, 'settings.json'), '{"extensions":["./extensions/SAMPLE.ts"]}');
    writeFileSync(join(cwd, '.pi/context.json'), '{"version":1,"resources":{"extension:global:sample":{"state":"disabled"}}}');
    expect((await turn(cwd, env, '--no-session')).code).toBe(2);
    expect(existsSync(join(cwd, 'started'))).toBe(false);
    expect(wire.requests.length).toBe(0);
  });
}, 85_000);

for (const remove of [false, true]) test(`a prior hidden projection cannot become visible on restart, remove choices=${remove}`, async () => {
  await withHost(async ({ cwd, root, agent, env, wire }) => {
    mkdirSync(join(cwd, '.pi'));
    writeFileSync(join(cwd, '.pi/context.json'), '{"version":1,"resources":{"tool:builtin:read":{"state":"enabled"}}}');
    const file = join(root, 'prior.jsonl');
    const settings = join(agent, 'settings.json');
    writeFileSync(settings, '{"defaultTools":["+codemode"],"codemode":{"mode":"only"}}');
    expect((await turn(cwd, env, '--session', file)).code).toBe(0);
    const before = readFileSync(file);
    if (remove) writeFileSync(join(cwd, '.pi/context.json'), '{"version":1}');
    writeFileSync(settings, '{"defaultTools":["+codemode"],"codemode":{"mode":"on"}}');
    expect((await turn(cwd, env, '--session', file)).code).toBe(2);
    expect(wire.requests.length).toBe(1);
    expect(readFileSync(file).equals(before)).toBe(true);
  });
}, 170_000);

test('two linked worktrees keep opposite choices when launched from nested folders', async () => {
  await withHost(async ({ root, cwd, agent, env }) => {
    const git = which('git');
    if (!git) throw new Error('Git required');
    const other = join(root, 'linked');
    const run = (...args: string[]) => expect(spawnSync([git, ...args], { cwd, env }).exitCode).toBe(0);
    run('init', '-q');
    run('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'test');
    run('worktree', 'add', '--detach', other);
    mkdirSync(join(agent, 'extensions'));
    writeFileSync(join(agent, 'extensions/sample.ts'), `import {writeFileSync} from 'node:fs';
      writeFileSync('started','1'); export default function() {}`);
    for (const dir of [cwd, other]) {
      mkdirSync(join(dir, 'nested'));
      mkdirSync(join(dir, '.pi'));
      writeFileSync(join(dir, '.pi/context.local.json'), JSON.stringify({ version: 1,
        resources: { 'extension:global:sample': { state: dir === cwd ? 'enabled' : 'disabled' } } }));
    }
    const codes = await Promise.all([cwd, other].map(dir => turn(join(dir, 'nested'), env, '--no-session')));
    expect(codes.map(result => result.code)).toEqual([0, 0]);
    expect(existsSync(join(cwd, 'nested/started'))).toBe(true);
    expect(existsSync(join(other, 'nested/started'))).toBe(false);
  });
}, 170_000);
