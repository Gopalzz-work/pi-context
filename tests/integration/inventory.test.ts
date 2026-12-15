import { spawn } from 'bun';
import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { comparePrefix } from '../fixtures/replay.ts';
import { withHost } from '../fixtures/pi-host.ts';
import { mcpServer } from '../fixtures/mcp-server.ts';

const exe = resolve(import.meta.dir, '../../build/dev', process.platform === 'win32' ? 'pi-context.exe' : 'pi-context');
type Env = Record<string, string | undefined>;

async function list(cwd: string, env: Env, bindings?: Record<string, Record<string, string>>) {
  const proc = spawn([exe, 'list', bindings ? '--bindings' : '--json'], {
    cwd, env, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe',
  });
  if (bindings) proc.stdin.write(JSON.stringify(bindings));
  proc.stdin.end();
  const [code, text, error] = await Promise.all([proc.exited, proc.stdout.text(), proc.stderr.text()]);
  expect(code).toBe(0);
  expect((text + error).includes('private-token')).toBe(false);
  const report: unknown = JSON.parse(text);
  if (!report || typeof report !== 'object' || !('resources' in report) || !Array.isArray(report.resources)) {
    throw Error('No inventory');
  }
  const rows: unknown[] = report.resources;
  return { text, get: (id: string) => rows.find(row => row && typeof row === 'object' && 'id' in row && row.id === id) };
}

test('inventory reads trusted metadata only and isolates saved choices across refresh', async () => {
  const mcp = mcpServer();
  try {
    await withHost(async ({ root, agent, cwd, env, wire }) => {
      const other = join(root, 'other');
      for (const dir of [cwd, other]) mkdirSync(join(dir, '.pi/prompts'), { recursive: true });
      const marker = join(cwd, 'executed');
      const code = "import {writeFileSync} from 'node:fs'; writeFileSync('executed','1'); export default function() {}";
      for (const sub of ['extensions', 'skills/help', 'themes', 'bundle']) mkdirSync(join(agent, sub), { recursive: true });
      writeFileSync(join(agent, 'extensions/probe.ts'), code);
      writeFileSync(join(agent, 'bundle/inside.js'), code);
      writeFileSync(join(agent, 'bundle/package.json'), JSON.stringify({ name: 'extras', pi: { extensions: ['./inside.js'] } }));
      writeFileSync(join(agent, 'settings.json'), JSON.stringify({ packages: ['./bundle', 'npm:not-installed'] }));
      writeFileSync(join(agent, 'trust.json'), JSON.stringify({ [root]: true }));
      writeFileSync(join(agent, 'skills/help/SKILL.md'), '---\nname: help\ndescription: Demo\n---\nprivate-token');
      writeFileSync(join(agent, 'themes/night.json'), '{"name":"night"}');
      writeFileSync(join(agent, 'mcp.json'), JSON.stringify({ mcpServers: { probe: { url: mcp.url, headers: { key: 'private-token' } } } }));
      const id = 'prompt:project:later';
      const local = join(cwd, '.pi/context.local.json');
      const choices = JSON.stringify({ version: 1, resources: {
        [id]: { state: 'enabled' }, 'extension:global:probe': { state: 'disabled' },
      } });
      writeFileSync(local, choices);
      writeFileSync(join(other, '.pi/context.local.json'), JSON.stringify({ version: 1, resources: {
        'extension:global:probe': { state: 'enabled' },
      } }));
      const [first, second] = await Promise.all([list(cwd, env), list(other, env)]);
      expect(first.get('tool:builtin:read')).toMatchObject({ available: true });
      expect(first.get('extension:global:probe')).toMatchObject({ state: 'disabled', tools: 'unknown' });
      expect(second.get('extension:global:probe')).toMatchObject({ state: 'enabled' });
      expect(first.get('package:global:extras')).toMatchObject({ available: true });
      expect(first.get('extension:global/pkg/extras:inside')).toMatchObject({ parent: 'package:global:extras' });
      expect(first.get('server:global:probe')).toMatchObject({ tools: 'unknown' });
      const measured = await list(cwd, env, {
        'server:global:probe': { pulse: 'actual_registered_name' },
        'extension:global:probe': { demo: 'demo' },
      });
      expect(measured.get('tool:global/server/probe:pulse')).toMatchObject({ registered: 'actual_registered_name' });
      expect(measured.get('tool:global/extension/probe:demo')).toMatchObject({ registered: 'demo' });
      const empty = await list(cwd, env, { 'server:global:probe': {} });
      expect(empty.get('server:global:probe')).toMatchObject({ tools: 'empty' });
      expect(first.get('skill:global:help')).toMatchObject({ kind: 'skill', source: 'global' });
      expect(first.get('theme:global:night')).toMatchObject({ available: true });
      expect(first.get(id)).toMatchObject({ available: false, state: 'enabled' });
      expect(second.get(id)).toBeUndefined();
      expect((await list(cwd, { ...env, LC_ALL: 'tr_TR.UTF-8' })).text).toBe(first.text);
      writeFileSync(join(cwd, '.pi/prompts/later.md'), 'private-token');
      expect((await list(cwd, env)).get(id)).toMatchObject({ available: true, state: 'enabled' });
      expect(readFileSync(local, 'utf8')).toBe(choices);
      expect(existsSync(marker)).toBe(false);
      expect(wire.requests.length).toBe(0);
      expect(mcp.counts.requests).toBe(0);
    });
  } finally {
    await mcp.close();
  }
}, 45_000);

test('exact parents block descendants without erasing their preferences', async () => {
  await withHost(async ({ agent, cwd, env, root }) => {
    const config = join(cwd, '.pi/context.local.json');
    mkdirSync(join(cwd, '.pi'));
    mkdirSync(join(agent, 'extras/extensions'), { recursive: true });
    writeFileSync(join(agent, 'settings.json'), '{"packages":["./extras"]}');
    writeFileSync(join(agent, 'extras/extensions/probe.ts'), 'throw Error("not for discovery")');
    writeFileSync(join(agent, 'mcp.json'), '{"mcpServers":{"probe":{"command":"not-for-discovery"}}}');
    const ext = 'extension:global/pkg/extras:probe';
    const tool = 'tool:global/pkg/extras/extension/probe:scan';
    const other = 'tool:global/server/probe:scan';
    const bindings = { [ext]: { scan: 'Scan' }, 'server:global:probe': { scan: 'Scan_a21cc003' } };
    const save = (pkg: string, extension: string) => writeFileSync(config, JSON.stringify({
      version: 1, defaults: { tool: { state: 'disabled' } }, resources: {
        'package:global:extras': { state: pkg }, [ext]: { state: extension },
        [tool]: { state: 'enabled' }, [other]: { state: 'enabled' }, 'server:global:probe': { state: 'disabled' },
      },
    }));
    save('disabled', 'enabled');
    expect((await list(cwd, env)).get(other)).toMatchObject({ effective: 'blocked', blockedBy: 'server:global:probe' });
    const initial = await list(cwd, env, bindings);
    expect(initial.get(tool)).toMatchObject({ state: 'enabled', effective: 'blocked', blockedBy: 'package:global:extras' });
    expect(initial.get(other)).toMatchObject({ effective: 'blocked', blockedBy: 'server:global:probe' });
    expect((await list(cwd, env, Object.fromEntries(Object.entries(bindings).reverse()))).text).toBe(initial.text);
    save('enabled', 'disabled');
    expect((await list(cwd, env, bindings)).get(tool)).toMatchObject({ blockedBy: ext });
    save('enabled', 'enabled');
    const restored = await list(cwd, env, bindings);
    expect(restored.get(tool)).toMatchObject({ effective: 'enabled', registered: 'Scan' });
    const collision = await list(cwd, env, { ...bindings, [ext]: { scan: 'read' } });
    expect(collision.get(tool)).toMatchObject({ effective: 'ambiguous' });
    expect(collision.get('tool:builtin:read')).toMatchObject({ effective: 'ambiguous' });
    const ambiguous = spawn([exe, 'explain', 'probe'], { cwd, env, stdout: 'pipe', stderr: 'pipe' });
    const [code, message] = await Promise.all([ambiguous.exited, ambiguous.stderr.text()]);
    expect(code).toBe(2);
    expect(message).toContain(ext);
    expect(message).toContain('server:global:probe');
    const moved = join(root, 'moved', '.pi');
    mkdirSync(moved, { recursive: true });
    writeFileSync(join(moved, 'context.local.json'), readFileSync(config));
    expect((await list(join(root, 'moved'), env, bindings)).text).toBe(restored.text);
  });
}, 30_000);

test('separate declared sources with the same basename remain selectable', async () => {
  await withHost(async ({ agent, cwd, env }) => {
    for (const folder of ['a', 'b']) {
      mkdirSync(join(agent, folder));
      writeFileSync(join(agent, folder, 'probe.ts'), 'throw Error("never load")');
    }
    writeFileSync(join(agent, 'settings.json'), JSON.stringify({ extensions: ['./b/probe.ts', './a/probe.ts'] }));
    const rows = await list(cwd, env);
    const proc = spawn([exe, 'explain', 'probe'], { cwd, env, stderr: 'pipe', stdout: 'pipe' });
    const candidates = await proc.stderr.text();
    expect(await proc.exited).toBe(2);
    for (const id of ['extension:global/dir/a:probe', 'extension:global/dir/b:probe']) {
      expect(candidates).toContain(id);
      expect(rows.get(id)).toMatchObject({ available: true, ambiguous: false });
      expect(await spawn([exe, 'explain', id], { cwd, env, stdout: 'ignore' }).exited).toBe(0);
    }
  });
});

test('actual Pi registration preserves aliases, punctuation, hash suffixes and case', async () => {
  const long = 'long-'.repeat(20);
  const names = ['a-b', 'a_b', 'A_b', long];
  const server = mcpServer(names);
  try {
    await withHost(async ({ cwd, agent, run, env }) => {
      writeFileSync(join(agent, 'mcp.json'), JSON.stringify({ mcpServers: { 'one-two': { url: server.url } } }));
      await run([join(import.meta.dir, '../fixtures/registrations.mjs'), server.url]);
      const measured = JSON.parse(readFileSync(join(cwd, 'bindings.json'), 'utf8'));
      const registered = measured['server:global:one-two'];
      expect(new Set(Object.values(registered)).size).toBe(4);
      expect(registered['a-b']).toMatch(/_[0-9a-f]{8}$/);
      expect(registered.a_b).toMatch(/_[0-9a-f]{8}$/);
      expect(registered[long].length).toBeLessThanOrEqual(64);
      const report = await list(cwd, env, measured);
      for (const name of names) {
        expect(report.get(`tool:global/server/one-two:${name}`)).toMatchObject({ registered: registered[name] });
      }
      expect(server.counts.call).toBe(0);
    });
  } finally {
    await server.close();
  }
}, 50_000);

test('native overrides, installed package pins, and skill metadata are read without execution', async () => {
  await withHost(async ({ root, cwd, agent, env }) => {
    const native = join(cwd, '.pi');
    mkdirSync(native);
    writeFileSync(join(agent, 'trust.json'), JSON.stringify({ [cwd]: true }));
    writeFileSync(join(agent, 'mcp.json'), '{"mcpServers":{"local":{"command":"never-run"}}}');
    writeFileSync(join(native, 'mcp.json'), '{"mcpServers":{"local":{"enabled":false}}}');
    writeFileSync(join(native, 'context.json'), '{"version":1,"resources":{"extension:global:missing":{"state":"disabled"}}}');
    for (const [dir, name] of [[root, 'home'], [cwd, 'current']]) {
      const folder = join(dir, '.agents/skills/example');
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, 'SKILL.md'), `---\nname: ${name}\ndescription: test\n---\n`);
    }
    mkdirSync(join(agent, 'skills/invalid'), { recursive: true });
    writeFileSync(join(agent, 'skills/invalid/SKILL.md'), '---\nname: invalid\n---\nbody');
    writeFileSync(join(agent, 'settings.json'), JSON.stringify({ packages: ['npm:@test/core@1.0.0', 'git:example.org/acme/tools@main'] }));
    for (const [dir, name] of [['npm/node_modules/@test/core', '@test/core'], ['git/example.org/acme/tools', 'tools']]) {
      mkdirSync(join(agent, dir), { recursive: true });
      writeFileSync(join(agent, dir, 'package.json'), JSON.stringify({ name }));
    }
    const report = await list(cwd, env);
    expect(report.get('server:global:local')).toMatchObject({ state: 'disabled' });
    expect(report.get('server:project:local')).toBeUndefined();
    expect(report.get('skill:global/agents:home')).toMatchObject({ available: true });
    expect(report.get('skill:project/agents:current')).toMatchObject({ available: true });
    expect(report.get('skill:global:invalid')).toBeUndefined();
    expect(report.get('package:global:@test/core')).toMatchObject({ available: true });
    expect(report.get('package:global:tools')).toMatchObject({ available: true });
    expect(report.get('extension:global:missing')).toMatchObject({ available: false, tools: 'unknown' });
  });
});

test('reordered refresh during a turn does not change the running prefix', async () => {
  await withHost(async ({ agent, cwd, env, run, wire, root }) => {
    const session = join(root, 'active.jsonl');
    const header = { type: 'session', version: 3, id: 'fixed-session', timestamp: '2026-01-01T00:00:00.000Z', cwd };
    writeFileSync(session, `${JSON.stringify(header)}\n`);
    const settings = join(agent, 'settings.json');
    const prompts = ['one.md', 'two.md'];
    for (const name of prompts) writeFileSync(join(agent, name), 'test');
    writeFileSync(settings, JSON.stringify({ prompts }));
    const before = await list(cwd, env);
    let after = '';
    wire.onFirstReply(async () => {
      writeFileSync(settings, JSON.stringify({ prompts: prompts.toReversed() }));
      after = (await list(cwd, { ...env, LC_ALL: 'de_DE.UTF-8' })).text;
    });
    await run([join(import.meta.dir, '../fixtures/session.mjs'), session, 'refresh']);
    expect(after).toBe(before.text);
    expect(wire.requests.length).toBe(2);
    expect(comparePrefix(wire.requests[0], wire.requests[1])).toBeNull();
  });
}, 50_000);
