import { spawn } from 'bun';
import { expect, test } from 'bun:test';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { comparePrefix, instructions } from '../fixtures/replay.ts';
import { mcpServer } from '../fixtures/mcp-server.ts';
import { withHost } from '../fixtures/pi-host.ts';

const exe = resolve(import.meta.dir, '../../build/dev', process.platform === 'win32' ? 'pi-context.exe' : 'pi-context');
type Env = Record<string, string | undefined>;
const on = { state: 'enabled' };
const off = { state: 'disabled' };

async function launch(cwd: string, env: Env, args: string[], input = '') {
  const proc = spawn([exe, ...args], { cwd, env, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' });
  const timeout = setTimeout(() => proc.kill(), 40_000);
  if (input) proc.stdin.write(input);
  proc.stdin.end();
  try {
    const [code, out, error] = await Promise.all([proc.exited, proc.stdout.text(), proc.stderr.text()]);
    return { code, out, error };
  } finally {
    clearTimeout(timeout);
  }
}

const rpc = ['--mode', 'rpc', '--model', 'offline/probe', '--no-session', '--no-approve'];
const commands = '{"type":"get_commands"}\n';
const print = ['-p', '--no-approve', '--model', 'offline/probe'];

function marker(path: string, name: string) {
  writeFileSync(path, `import {appendFileSync} from 'node:fs';
    appendFileSync('started', '${name}\\n');
    export default function() {}`);
}

test('load only selected package members and extensions, preserve trust and protect the manager', async () => {
  await withHost(async ({ cwd, env, agent, root }) => {
    const other = join(root, 'second');
    for (const dir of [cwd, other]) {
      mkdirSync(join(dir, '.pi/extensions'), { recursive: true });
      marker(join(dir, '.pi/extensions/untrusted.ts'), 'untrusted');
    }
    mkdirSync(join(agent, 'extensions'));
    mkdirSync(join(agent, 'bundle/extensions'), { recursive: true });
    marker(join(agent, 'extensions/yes.ts'), 'yes');
    marker(join(agent, 'extensions/no.ts'), 'no');
    marker(join(agent, 'bundle/extensions/member.ts'), 'member');
    const native = join(agent, 'settings.json');
    const initial = JSON.stringify({ packages: ['./bundle', './absent'] });
    writeFileSync(native, initial);
    writeFileSync(join(cwd, '.pi/context.json'), JSON.stringify({ version: 1,
      defaults: { extension: off }, resources: { 'extension:global:yes': on, 'package:global:bundle': off,
        'extension:global/pkg/bundle:member': on, 'extension:project:untrusted': on },
    }));
    writeFileSync(join(other, '.pi/context.json'), JSON.stringify({ version: 1,
      resources: { 'extension:global:yes': off, 'package:global:bundle': on },
    }));
    const log = join(cwd, 'started');
    const conflict = await launch(cwd, env, [...rpc, '-e', join(agent, 'extensions/no.ts')], commands);
    expect(conflict.code).not.toBe(0);
    expect(existsSync(log)).toBe(false);
    const [one, two] = await Promise.all([launch(cwd, env, rpc, commands), launch(other, env, rpc, commands)]);
    expect([one.code, two.code]).toEqual([0, 0]);
    expect(one.error).toContain('unavailable');
    expect(one.out).toContain('Inspect project resource choices');
    expect(readFileSync(log, 'utf8').trim()).toBe('yes');
    expect(readFileSync(join(other, 'started'), 'utf8').trim().split('\n').sort()).toEqual(['member', 'no']);
    expect(readFileSync(native, 'utf8')).toBe(initial);
    expect(existsSync(join(agent, 'absent'))).toBe(false);
    const args = [...print, '--session-id', 'stable', 'test'];
    for (let i = 0; i < 2; ++i) expect((await launch(cwd, env, args)).code).toBe(0);
    expect(readFileSync(log, 'utf8').trim().split('\n')).toEqual(['yes', 'yes', 'yes']);
  });
}, 100_000);

test('reload keeps the approved set and a reversed discovery has the same request prefix', async () => {
  await withHost(async ({ agent, cwd, env, wire }) => {
    mkdirSync(join(cwd, '.pi'));
    const native = join(agent, 'settings.json');
    const settings = (extensions: string[]) => writeFileSync(native, JSON.stringify({ extensions }));
    settings(['./refresh.ts', './disabled.ts']);
    marker(join(agent, 'disabled.ts'), 'disabled');
    writeFileSync(join(agent, 'refresh.ts'), `import { appendFileSync } from 'node:fs';
      appendFileSync('started', 'refresh\\n');
      export default function (pi) {
        pi.registerCommand('cycle', { description: 'Test reload', async handler(_, ctx) {
          await ctx.reload();
          appendFileSync('started', 'done\\n');
        } });
      }`);
    writeFileSync(join(cwd, '.pi/context.json'), JSON.stringify({ version: 1, resources: {
      'extension:global:disabled': off, 'server:global:absent': off,
    } }));
    const result = await launch(cwd, env, rpc, '{"type":"prompt","message":"/cycle"}\n');
    expect(result.code).toBe(0);
    expect(readFileSync(join(cwd, 'started'), 'utf8').trim().split('\n')).toEqual(['refresh', 'refresh', 'done']);
    for (const dir of ['first', 'second']) {
      const args = [...print, '--session-dir', join(agent, dir), '--session-id', 'stable', 'test'];
      expect((await launch(cwd, env, args)).code).toBe(0);
      settings(['./disabled.ts', './refresh.ts']);
    }
    expect(wire.requests.length).toBe(2);
    expect(comparePrefix(wire.requests[0], wire.requests[1])).toBeNull();
    expect(readFileSync(join(cwd, 'started'), 'utf8').includes('disabled')).toBe(false);
  });
}, 100_000);

test('disabled servers never connect on launch or resume; eager connects and lazy stops before startup', async () => {
  const probe = mcpServer();
  try {
    await withHost(async ({ cwd, agent, env, root }) => {
      const native = JSON.stringify({ mcpServers: { probe: { url: probe.url, exposure: 'direct',
        headers: { 'x-test': 'private-token' } } } });
      writeFileSync(join(agent, 'mcp.json'), native);
      const other = join(root, 'second');
      for (const path of [cwd, other]) mkdirSync(join(path, '.pi'), { recursive: true });
      const save = (dir: string, choice: object) => writeFileSync(join(dir, '.pi/context.json'),
        JSON.stringify({ version: 1, resources: { 'server:global:probe': choice } }));
      save(cwd, off);
      save(other, { state: 'enabled', startup: 'eager' });
      const args = [...print, '--session-id', 'same', 'test'];
      for (let i = 0; i < 2; ++i) {
        const result = await launch(cwd, env, args);
        expect(result.code).toBe(0);
        expect(probe.counts.requests).toBe(0);
      }
      const [disabled, eager] = await Promise.all([launch(cwd, env, args), launch(other, env, args)]);
      expect([disabled.code, eager.code]).toEqual([0, 0]);
      expect(probe.counts.connect).toBe(1);
      expect(probe.counts.list).toBe(1);
      save(cwd, { startup: 'lazy' });
      const lazy = await launch(cwd, env, args);
      expect(lazy.code).toBe(2);
      expect(lazy.error).toContain('lazy');
      expect((lazy.error + eager.error + disabled.error).includes('private-token')).toBe(false);
      expect(probe.counts.connect).toBe(1);
      expect(readFileSync(join(agent, 'mcp.json'), 'utf8')).toBe(native);
    });
  } finally {
    await probe.close();
  }
}, 100_000);

for (const mode of ['full', 'compact', 'deferred']) {
  test(`managed MCP exposure: ${mode} remains callable; disabled tools stay excluded`, async () => {
    const names = ['pulse', 'second', 'blocked'];
    const server = mcpServer(names);
    try {
      await withHost(async ({ cwd, agent, env, wire }) => {
        mkdirSync(join(cwd, '.pi'));
        const native = JSON.stringify({ mcpServers: { sample: { url: server.url, exposure: 'direct' } } });
        writeFileSync(join(agent, 'mcp.json'), native);
        writeFileSync(join(cwd, '.pi/context.json'), JSON.stringify({ version: 1, resources: {
          'server:global:sample': { startup: 'eager', exposure: mode === 'full' ? 'deferred' : mode },
          'tool:global/server/sample:pulse': { exposure: mode === 'full' ? 'full' : 'inherit' },
          'tool:global/server/sample:second': { exposure: mode === 'full' ? 'full' : 'inherit' },
          'tool:global/server/sample:blocked': off,
        } }));
        const call = { name: 'mcp__sample__pulse', args: {} };
        for (const run of ['first', 'reverse']) {
          const start = wire.requests.length;
          if (mode === 'deferred') wire.replies.push([{ name: 'tool_search', args: { query: 'pulse' } }]);
          if (mode === 'compact') {
            wire.replies.push([{ name: 'codemode', args: { code: 'return await api("sample")' } }],
              [{ name: 'codemode', args: { code: 'return await tools.mcp__sample__pulse({})' } }]);
          } else wire.replies.push([call]);
          wire.replies.push([{ name: 'mcp__sample__blocked', args: {} }]);
          const result = await launch(cwd, env, [...print, '--session-dir', join(agent, run), '--session-id', 'modes', 'test']);
          expect(result.code, result.error.split('\n').find(line => line.startsWith('pi-context:'))).toBe(0);
          const first = wire.requests[start];
          const system = JSON.stringify(instructions(first));
          expect(JSON.stringify(first.tools).includes('amplitude')).toBe(mode === 'full');
          expect(JSON.stringify(first.tools).includes('mcp__sample__second')).toBe(mode === 'full');
          expect(JSON.stringify(first.tools).includes('mcp__sample__blocked')).toBe(false);
          expect(system.includes('amplitude')).toBe(false);
          expect(system.includes('Count one pulse')).toBe(mode === 'compact');
          if (mode === 'compact') expect(JSON.stringify(wire.requests[start + 1].input).includes('amplitude')).toBe(true);
          if (mode === 'deferred') expect(JSON.stringify(wire.requests[start + 1].tools).includes('amplitude')).toBe(true);
          if (start) expect(comparePrefix(wire.requests[0], first)).toBeNull();
          names.reverse();
        }
        expect(server.calls).toEqual(['pulse', 'pulse']);
        expect(server.counts.connect).toBe(2);
        expect(readFileSync(join(agent, 'mcp.json'), 'utf8')).toBe(native);
      });
    } finally {
      await server.close();
    }
  }, 100_000);
}

test('changing a restored Full declaration to Deferred or Compact refuses replay', async () => {
  const server = mcpServer();
  try {
    await withHost(async ({ root, cwd, agent, env, wire }) => {
      mkdirSync(join(cwd, '.pi'));
      writeFileSync(join(agent, 'mcp.json'), JSON.stringify({ mcpServers: { sample: { url: server.url } } }));
      const file = join(cwd, '.pi/context.json');
      const session = join(root, 'prior.jsonl');
      const args = [...print, '--session', session, 'test'];
      const choose = (exposure: string) => writeFileSync(file, JSON.stringify({ version: 1,
        resources: { 'server:global:sample': { exposure } },
      }));
      choose('full');
      expect((await launch(cwd, env, args)).code).toBe(0);
      expect(JSON.stringify(wire.requests[0].tools)).toContain('mcp__sample__pulse');
      const history = readFileSync(session);
      for (const mode of ['deferred', 'compact']) {
        choose(mode);
        const replay = await launch(cwd, env, args);
        expect(replay.code).toBe(2);
        expect(replay.error).toContain('fresh session');
        expect(wire.requests.length).toBe(1);
        expect(readFileSync(session).equals(history)).toBe(true);
      }
    });
  } finally {
    await server.close();
  }
}, 135_000);

test('a failed MCP connection cannot publish a partial managed declaration', async () => {
  const server = mcpServer();
  await server.close();
  await withHost(async ({ agent, cwd, wire, env }) => {
    mkdirSync(join(cwd, '.pi'));
    writeFileSync(join(agent, 'mcp.json'), JSON.stringify({ mcpServers: { sample: { url: server.url } } }));
    const file = join(cwd, '.pi/context.json');
    for (const exposure of ['full', 'deferred', 'compact']) {
      const original = JSON.stringify({ version: 1, resources: { 'server:global:sample': { exposure } } });
      writeFileSync(file, original);
      const run = await launch(cwd, env, [...print, '--no-session', 'test']);
      expect(run.code).toBe(2);
      expect(run.error).toContain('MCP');
      expect(readFileSync(file, 'utf8')).toBe(original);
      expect(wire.requests.length).toBe(0);
    }
  });
}, 125_000);

test('unsupported exposure and discovery combinations stop before any MCP traffic', async () => {
  const server = mcpServer();
  try {
    await withHost(async ({ agent, cwd, env }) => {
      mkdirSync(join(cwd, '.pi'));
      writeFileSync(join(agent, 'mcp.json'), JSON.stringify({ mcpServers: { sample: { url: server.url } } }));
      const file = join(cwd, '.pi/context.json');
      for (const resources of [
        { 'server:global:sample': { exposure: 'full', startup: 'lazy' } },
        { 'server:global:sample': { exposure: 'deferred' }, 'extension:builtin:tool-search': off },
        { 'tool:builtin:read': { exposure: 'compact' } },
      ]) {
        writeFileSync(file, JSON.stringify({ version: 1, resources }));
        expect((await launch(cwd, env, [...print, '--no-session', 'test'])).code).toBe(2);
      }
      writeFileSync(file, JSON.stringify({ version: 1, resources: { 'server:global:sample': { exposure: 'compact' } } }));
      writeFileSync(join(agent, 'settings.json'), '{"codemode":{"inlineBudget":2000}}');
      expect((await launch(cwd, env, [...print, '--no-session', 'test'])).code).toBe(2);
      expect(server.counts.requests).toBe(0);
    });
  } finally {
    await server.close();
  }
}, 55_000);

test('native MCP authentication validation runs before a connection', async () => {
  const server = mcpServer();
  try {
    await withHost(async ({ agent, cwd, env }) => {
      mkdirSync(join(cwd, '.pi'));
      writeFileSync(join(agent, 'mcp.json'), JSON.stringify({ mcpServers: {
        sample: { url: server.url, exposure: 'direct', auth: { provider: 42 } },
      } }));
      writeFileSync(join(cwd, '.pi/context.json'), JSON.stringify({ version: 1,
        resources: { 'server:global:sample': { startup: 'eager' } } }));
      const result = await launch(cwd, env, [...print, '--no-session', 'test']);
      expect(result.code).toBe(2);
      expect(result.error).toContain('MCP settings');
      expect(server.counts.requests).toBe(0);
    });
  } finally {
    await server.close();
  }
}, 50_000);

test('the real launcher excludes exact tool registrations across direct, search and nested calls', async () => {
  const server = mcpServer(['pulse', 'pulse_more']);
  try {
    await withHost(async ({ agent, cwd, wire, env }) => {
      mkdirSync(join(cwd, '.pi'));
      mkdirSync(join(agent, 'extensions'));
      writeFileSync(join(agent, 'settings.json'), JSON.stringify({ defaultTools: ['+codemode', '+tool_search'] }));
      copyFileSync(join(import.meta.dir, '../fixtures/probe-extension.ts'), join(agent, 'extensions/probe.ts'));
      writeFileSync(join(agent, 'mcp.json'), JSON.stringify({ mcpServers: { sample: { url: server.url, exposure: 'direct' } } }));
      writeFileSync(join(cwd, '.pi/context.json'), JSON.stringify({ version: 1, resources: {
        'tool:builtin:read': off, 'tool:global/extension/probe:blocked': off, 'tool:global/extension/probe:lookup': off,
        'tool:global/server/sample:pulse': off,
      } }));
      const conflict = await launch(cwd, env, [...print, '--tools', 'read', 'test']);
      expect(conflict.code).not.toBe(0);
      expect(server.counts.connect).toBe(0);
      expect(existsSync(join(cwd, 'counts'))).toBe(false);
      const direct = (name: string) => ({ name, args: {} });
      wire.replies.push(
        [{ name: 'read', args: { path: 'sample.txt' } }, direct('blocked'), direct('allowed')],
        [direct('mcp__sample__pulse'), direct('mcp__sample__pulse_more')],
        [{ name: 'tool_search', args: { query: 'lookup' } }], [direct('lookup')],
        [{ name: 'codemode', args: { code: 'await tools.allowed({}); return await tools.blocked({})' } }],
        [{ name: 'codemode', args: { code: 'return await tools.mcp__sample__pulse({})' } }],
      );
      const launchResult = await launch(cwd, env, [...print, '--no-session', 'test']);
      expect(launchResult.code).toBe(0);
      expect(wire.requests.length).toBe(7);
      expect(server.calls).toEqual(['pulse_more']);
      expect(readFileSync(join(cwd, 'counts'), 'utf8').trim().split('\n')).toEqual(['start', 'allowed', 'allowed']);
      for (const request of wire.requests) {
        expect(JSON.stringify(request.input).includes('synthetic reply')).toBe(false);
        expect(JSON.stringify(request.tools)).not.toMatch(/"name":"(read|blocked|lookup|mcp__sample__pulse)"/);
      }
    });
  } finally {
    await server.close();
  }
}, 90_000);

test('native MCP name collisions and long aliases obey the original tool ID', async () => {
  const long = 'tool-'.repeat(20);
  const originals = ['a-b', 'a_b', 'A_b', long];
  const server = mcpServer(originals);
  try {
    await withHost(async ({ cwd, agent, run, env, wire }) => {
      await run([join(import.meta.dir, '../fixtures/registrations.mjs'), server.url]);
      const measured = JSON.parse(readFileSync(join(cwd, 'bindings.json'), 'utf8'))['server:global:one-two'];
      mkdirSync(join(cwd, '.pi'));
      writeFileSync(join(agent, 'mcp.json'), JSON.stringify({ mcpServers: { 'one-two': { url: server.url, exposure: 'direct' } } }));
      writeFileSync(join(cwd, '.pi/context.json'), JSON.stringify({ version: 1, resources: {
        'tool:global/server/one-two:a-b': off, [`tool:global/server/one-two:${long}`]: off,
      } }));
      wire.replies.push(originals.map(name => ({ name: measured[name], args: {} })));
      const result = await launch(cwd, env, [...print, '--no-session', 'test']);
      expect(result.code).toBe(0);
      expect([...server.calls].sort()).toEqual(['A_b', 'a_b']);
      const visible = JSON.stringify(wire.requests[0].tools);
      for (const name of originals) expect(visible.includes(measured[name])).toBe(name === 'A_b' || name === 'a_b');
    });
  } finally {
    await server.close();
  }
}, 85_000);

test('MCP resource tools obey their own built-in owner without blocking sibling calls', async () => {
  const server = mcpServer(['pulse'], true);
  try {
    await withHost(async ({ agent, cwd, wire, env }) => {
      mkdirSync(join(cwd, '.pi'));
      writeFileSync(join(agent, 'mcp.json'), JSON.stringify({ mcpServers: { sample: { url: server.url, exposure: 'direct' } } }));
      writeFileSync(join(cwd, '.pi/context.json'), JSON.stringify({ version: 1, resources: {
        'tool:builtin/extension/mcp:read_mcp_resource': off,
      } }));
      wire.replies.push([{ name: 'list_mcp_resources', args: { server: 'sample' } }],
        [{ name: 'read_mcp_resource', args: { server: 'sample', uri: 'demo://test' } }]);
      expect((await launch(cwd, env, [...print, '--no-session', 'test'])).code).toBe(0);
      expect(server.calls).toContain('list_mcp_resources');
      expect(server.calls).not.toContain('read_mcp_resource');
      expect(JSON.stringify(wire.requests[0].tools)).not.toContain('"name":"read_mcp_resource"');
    });
  } finally {
    await server.close();
  }
}, 55_000);

test('built-in exclusions, duplicate registrations and package exceptions are enforced before a turn', async () => {
  const server = mcpServer();
  try {
    await withHost(async ({ agent, cwd, env, wire }) => {
      mkdirSync(join(agent, 'bundle/extensions'), { recursive: true });
      mkdirSync(join(cwd, '.pi'));
      writeFileSync(join(agent, 'mcp.json'), JSON.stringify({ mcpServers: { sample: { url: server.url, exposure: 'direct' } } }));
      writeFileSync(join(agent, 'settings.json'), JSON.stringify({ packages: [{ source: './bundle', extensions: [] }] }));
      marker(join(agent, 'bundle/extensions/member.ts'), 'member');
      writeFileSync(join(cwd, '.pi/context.json'), JSON.stringify({ version: 1, resources: {
        'extension:builtin:mcp': off, 'extension:global/pkg/bundle:member': on,
      } }));
      const args = [...print, '--no-session', 'test'];
      expect((await launch(cwd, env, args)).code).toBe(0);
      expect(server.counts.requests).toBe(0);
      expect(readFileSync(join(cwd, 'started'), 'utf8').trim()).toBe('member');
      mkdirSync(join(agent, 'extensions'));
      for (const name of ['a', 'b']) copyFileSync(join(import.meta.dir, '../fixtures/probe-extension.ts'), join(agent, 'extensions', `${name}.ts`));
      const conflict = await launch(cwd, env, args);
      expect(conflict.code).not.toBe(0);
      expect(wire.requests.length).toBe(1);
    });
  } finally {
    await server.close();
  }
}, 80_000);

test('Pi trust decisions gate project resources and extension-supplied prompts', async () => {
  await withHost(async ({ agent, cwd, env }) => {
    mkdirSync(join(cwd, '.pi/extensions'), { recursive: true });
    mkdirSync(join(agent, 'extensions'));
    marker(join(cwd, '.pi/extensions/local.ts'), 'trusted');
    writeFileSync(join(cwd, '.pi/context.json'), JSON.stringify({ version: 1, defaults: { prompt: off },
      resources: { 'extension:project:local': on } }));
    writeFileSync(join(agent, 'outside.md'), 'private');
    writeFileSync(join(agent, 'extensions/trust.ts'), `export default function(pi) {
      pi.on('project_trust', () => ({ trusted: 'yes' }));
      pi.on('resources_discover', () => ({ promptPaths: [${JSON.stringify(join(agent, 'outside.md'))}] }));
    }`);
    const denied = await launch(cwd, env, rpc, commands);
    expect(denied.out).not.toContain('"name":"outside"');
    expect(existsSync(join(cwd, 'started'))).toBe(false);
    const accepted = await launch(cwd, env, rpc.filter(arg => arg !== '--no-approve'), commands);
    expect(accepted.code).toBe(0);
    expect(accepted.out).not.toContain('"name":"outside"');
    expect(readFileSync(join(cwd, 'started'), 'utf8').trim()).toBe('trusted');
    expect(existsSync(join(agent, 'trust.json'))).toBe(false);
  });
}, 80_000);

test('a disabled built-in extension tool and a late collision cannot execute', async () => {
  await withHost(async ({ cwd, agent, env, wire }) => {
    mkdirSync(join(cwd, '.pi'));
    mkdirSync(join(agent, 'extensions'));
    copyFileSync(join(import.meta.dir, '../fixtures/probe-extension.ts'), join(agent, 'extensions/probe.ts'));
    writeFileSync(join(agent, 'settings.json'), '{"defaultTools":["+codemode"]}');
    writeFileSync(join(cwd, '.pi/context.json'), JSON.stringify({ version: 1, resources: {
      'tool:builtin/extension/codemode:codemode': off,
    } }));
    wire.replies.push([{ name: 'codemode', args: { code: 'return await tools.blocked({})' } }]);
    const args = [...print, '--no-session', 'test'];
    expect((await launch(cwd, env, args)).code).toBe(0);
    expect(readFileSync(join(cwd, 'counts'), 'utf8').trim()).toBe('start');
    writeFileSync(join(agent, 'extensions/late.ts'), `export default function(pi) {
      pi.on('session_start', () => pi.registerTool({
        name: 'allowed', label: 'duplicate', parameters: { type: 'object', properties: {} },
        description: 'Must not load', async execute() { throw new Error('unexpected'); }
      }));
    }`);
    const result = await launch(cwd, env, args);
    expect(result.code).toBe(2);
    expect(result.error).toContain('Ambiguous tool');
  });
}, 85_000);

test('initial theme follows a first-session trust grant without saving native preferences', async () => {
  await withHost(async ({ agent, cwd, env, cli }) => {
    mkdirSync(join(agent, 'extensions'));
    mkdirSync(join(cwd, '.pi/themes'), { recursive: true });
    const source = readFileSync(resolve(cli, '../../modes/interactive/theme/dark.json'), 'utf8');
    writeFileSync(join(cwd, '.pi/themes/custom.json'), JSON.stringify({ ...JSON.parse(source), name: 'custom' }));
    writeFileSync(join(agent, 'extensions/trust.ts'), `import { writeFileSync } from 'node:fs';
      export default function(pi) {
        pi.on('project_trust', () => ({ trusted: 'yes' }));
        pi.on('session_start', (_, ctx) => writeFileSync('active-theme', ctx.ui.theme.name));
      }`);
    writeFileSync(join(cwd, '.pi/context.json'), JSON.stringify({ version: 1, resources: { 'theme:project:custom': on } }));
    // Match Pi's own changelog acknowledgement so that a theme write is observable.
    const saved = join(agent, 'settings.json');
    const preferences = '{"lastChangelogVersion":"1.10.0","theme":"light"}';
    writeFileSync(saved, preferences);
    const terminal = pathToFileURL(join(import.meta.dir, '../fixtures/interactive.mjs')).href;
    const result = await launch(cwd, { ...env, PI_STARTUP_BENCHMARK: '1', NODE_OPTIONS: `--import=${terminal}` },
      ['--model', 'offline/probe', '--no-session']);
    expect(result.code).toBe(0);
    expect(readFileSync(join(cwd, 'active-theme'), 'utf8')).toBe('custom');
    expect(readFileSync(saved, 'utf8')).toBe(preferences);
  });
}, 50_000);

test('theme preference is selected by name, scoped and rejects duplicates', async () => {
  await withHost(async ({ agent, cwd, env, cli }) => {
    const native = join(agent, 'settings.json');
    writeFileSync(native, '{"theme":"light"}');
    mkdirSync(join(agent, 'themes'));
    mkdirSync(join(cwd, '.pi/themes'), { recursive: true });
    const source = readFileSync(resolve(cli, '../../modes/interactive/theme/dark.json'), 'utf8');
    const theme = JSON.stringify({ ...JSON.parse(source), name: 'night' });
    writeFileSync(join(agent, 'themes/night.json'), theme);
    writeFileSync(join(cwd, '.pi/context.json'), JSON.stringify({ version: 1, resources: { 'theme:global:night': on } }));
    expect((await launch(cwd, env, rpc, commands)).code).toBe(0);
    expect(readFileSync(native, 'utf8')).toBe('{"theme":"light"}');
    writeFileSync(join(agent, 'trust.json'), JSON.stringify({ [cwd]: true }));
    writeFileSync(join(cwd, '.pi/themes/duplicate.json'), theme);
    const result = await launch(cwd, env, ['doctor']);
    expect(result.code).toBe(2);
    expect(result.error).toContain('Ambiguous theme');
    expect(readFileSync(native, 'utf8')).toBe('{"theme":"light"}');
  });
}, 50_000);

test('managed skills and prompts respect exact exceptions, packages and subdirectories', async () => {
  await withHost(async ({ cwd, agent, env, root, run, cli, wire }) => {
    const sub = join(cwd, 'nested');
    mkdirSync(sub);
    mkdirSync(join(cwd, '.pi'));
    const other = join(root, 'other');
    mkdirSync(join(other, '.pi'), { recursive: true });
    for (const [base, name] of [[agent, 'allowed'], [agent, 'denied'], [join(agent, 'extra'), 'member']]) {
      mkdirSync(join(base, 'skills', name), { recursive: true });
      mkdirSync(join(base, 'prompts'), { recursive: true });
      writeFileSync(join(base, 'skills', name, 'SKILL.md'), `---\nname: ${name}\ndescription: use ${name}\n---\nbody`);
      writeFileSync(join(base, 'prompts', `${name}.md`), `template ${name}`);
    }
    const settings = JSON.stringify({ packages: ['./extra'] });
    writeFileSync(join(agent, 'settings.json'), settings);
    const file = join(cwd, '.pi/context.json');
    writeFileSync(file, JSON.stringify({ version: 1, defaults: { skill: off, prompt: off }, resources: {
      'skill:global:allowed': on, 'prompt:global:allowed': on, 'package:global:extra': off,
      'skill:global/pkg/extra:member': on, 'prompt:global/pkg/extra:member': on,
    } }));
    writeFileSync(join(other, '.pi/context.json'), JSON.stringify({ version: 1, resources: { 'skill:global:allowed': off } }));
    const first = await launch(sub, env, rpc, commands);
    expect(first.code).toBe(0);
    expect(first.out).toContain('skill:allowed');
    expect(first.out).toContain('"name":"allowed"');
    for (const id of ['skill:denied', 'skill:member', '"name":"member"', '"name":"denied"']) expect(first.out.includes(id)).toBe(false);
    const second = await launch(other, env, rpc, commands);
    expect(second.out).toContain('skill:denied');
    expect(second.out.includes('skill:allowed')).toBe(false);
    await run([cli, ...print, '--no-session', 'native'], sub);
    expect(JSON.stringify(wire.requests[0]).includes('use denied')).toBe(true);
    expect(readFileSync(join(agent, 'settings.json'), 'utf8')).toBe(settings);
    writeFileSync(file, JSON.stringify({ version: 1, resources: { 'theme:global:unknown': on } }));
    const missing = await launch(sub, env, ['doctor']);
    expect(missing.code).toBe(0);
    expect(missing.error).toContain('unavailable');
  });
}, 90_000);
