import { expect, test } from 'bun:test';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { withHost } from '../fixtures/pi-host.ts';
import { mcpServer } from '../fixtures/mcp-server.ts';

const probe = join(import.meta.dir, '../fixtures/probe-extension.ts');

test('CLI excludes automatic code and server starts on first use and resume', async () => {
  const server = mcpServer();
  try {
    await withHost(async ({ cwd, agent, cli, run, wire }) => {
      const sub = join(cwd, 'sub');
      const project = join(sub, '.pi');
      mkdirSync(project, { recursive: true });
      copyFileSync(probe, join(agent, 'probe.ts'));
      writeFileSync(join(project, 'untrusted.mjs'), `import {writeFileSync} from 'node:fs';writeFileSync('untrusted','1');export default function() {}`);
      const npm = join(agent, 'npm.mjs');
      const install = join(agent, 'attempted');
      writeFileSync(npm, `import {writeFileSync} from 'node:fs';
        if (process.argv.slice(2).some(arg => ['install', 'add', 'i', 'update'].includes(arg))) {
          writeFileSync(${JSON.stringify(install)}, '1');
        }
        process.exit(1);`);
      const settings = new Map([
        [join(project, 'settings.json'), JSON.stringify({ extensions: ['./untrusted.mjs'] })],
        [join(agent, 'settings.json'), JSON.stringify({ extensions: ['./probe.ts'], packages: ['./absent', 'npm:pi-context-missing-fixture'], npmCommand: ['node', npm] })],
        [join(agent, 'mcp.json'), JSON.stringify({ mcpServers: { sample: { url: server.url, exposure: 'direct' } } })],
      ]);
      for (const [path, bytes] of settings) writeFileSync(path, bytes);
      async function launch(session: string, ...flags: string[]) {
        const before = wire.requests.length;
        await run([cli, '-p', '--no-approve', '--model', 'offline/probe', '--session-id', session, ...flags, 'test'], sub);
        expect(wire.requests.length).toBeGreaterThan(before);
        for (const [path, bytes] of settings) expect(readFileSync(path, 'utf8') === bytes).toBe(true);
        expect(existsSync(join(sub, 'untrusted'))).toBe(false);
        expect(existsSync(join(agent, 'absent'))).toBe(false);
        expect(existsSync(install)).toBe(false);
      }
      await launch('restricted', '--no-extensions', '--no-mcp');
      await launch('restricted', '--no-extensions', '--no-mcp');
      const log = join(sub, 'counts');
      expect(existsSync(log)).toBe(false);
      expect(server.counts.requests).toBe(0);
      wire.replies.push([{ name: 'mcp__sample__pulse', args: {} }]);
      await launch('native');
      expect(readFileSync(log, 'utf8').trim()).toBe('start');
      expect(server.counts.connect).toBe(1);
      expect(server.counts.list).toBe(1);
      expect(server.counts.call).toBe(1);
      // Explicit paths override -ne. A launcher must refuse this combination.
      await launch('conflict', '--no-extensions', '-e', probe);
      expect(readFileSync(log, 'utf8').trim().split('\n').length).toBe(2);
    });
  } finally {
    await server.close();
  }
}, 90_000);

test('exact exclusion survives tool search, direct and nested calls, reload and resume', async () => {
  for (const restricted of [false, true]) {
    await withHost(async ({ cwd, root, wire, run }) => {
      const session = join(root, 'test.jsonl');
      writeFileSync(session, `${JSON.stringify({ type: 'session', version: 3, id: 'isolation', cwd,
        timestamp: '2026-01-01T00:00:00.000Z' })}\n`);
      for (const phase of ['initial', 'reload', 'resume']) {
        const start = wire.requests.length;
        wire.replies.push(
          [{ name: 'blocked', args: {} }, { name: 'allowed', args: {} }],
          [{ name: 'tool_search', args: { query: 'lookup' } }],
          [{ name: 'lookup', args: {} }],
          [{ name: 'codemode', args: { code: 'await tools.allowed({}); return await tools.blocked({})' } }],
        );
        await run([join(import.meta.dir, '../fixtures/restrict.mjs'), probe, session, phase, restricted ? 'deny' : 'allow']);
        expect(wire.requests.length - start).toBe(5);
        const events = readFileSync(join(cwd, 'counts'), 'utf8').trim().split('\n');
        const rounds = ['initial', 'reload', 'resume'].indexOf(phase) + 1;
        const count = (name: string) => events.filter(event => event === name).length;
        expect(count('allowed')).toBe(2 * rounds);
        expect(count('blocked')).toBe(restricted ? 0 : 2 * rounds);
        expect(count('lookup')).toBe(restricted ? 0 : rounds);
        const declarations = JSON.stringify(wire.requests[start + 2].tools);
        expect(declarations.includes('"name":"lookup"')).toBe(!restricted);
      }
    });
  }
}, 120_000);
