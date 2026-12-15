import { spawn } from 'bun';
import { expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withHost } from '../fixtures/pi-host.ts';
import { mcpServer } from '../fixtures/mcp-server.ts';

const exe = resolve(import.meta.dir, '../../build/dev', process.platform === 'win32' ? 'pi-context.exe' : 'pi-context');

test('reports show winning scopes and estimates for the same known tools without revealing inputs', async () => {
  const server = mcpServer();
  try {
    await withHost(async ({ cwd, agent, env, wire }) => {
      mkdirSync(join(cwd, '.pi'));
      const id = 'tool:global/server/sample:pulse';
      writeFileSync(join(agent, 'mcp.json'), JSON.stringify({ mcpServers: { sample: {
        url: server.url, headers: { auth: 'private-token' },
      } } }));
      writeFileSync(join(cwd, '.pi/context.json'), JSON.stringify({ version: 1,
        resources: { 'server:global:other': { startup: 'lazy' }, [id]: { state: 'enabled', exposure: 'full' } } }));
      writeFileSync(join(cwd, '.pi/context.local.json'), JSON.stringify({ version: 1,
        resources: { [id]: { exposure: 'compact' } } }));
      async function command(args: string[], input = '') {
        const p = spawn([exe, ...args], { cwd, env, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' });
        if (input) p.stdin.write(input);
        p.stdin.end();
        const [code, text, error] = await Promise.all([p.exited, p.stdout.text(), p.stderr.text()]);
        expect(code).toBe(0);
        expect((text + error).includes('private-token')).toBe(false);
        return text;
      }
      const offline = await command(['list', '--json']);
      expect(JSON.parse(offline).estimate).toMatchObject({ complete: false, fullTokens: null, savedTokens: null });
      const bytes = JSON.stringify({ 'server:global:sample': {
        pulse: { registered: 'actual_pulse', fullBytes: 401, compactBytes: 81 },
      } });
      const measured = await command(['list', '--bindings'], bytes);
      expect(await command(['list', '--bindings'], bytes)).toBe(measured);
      const report = JSON.parse(measured);
      expect(report.estimate).toMatchObject({ complete: false, knownTools: 1, fullTokens: 101, selectedTokens: 21, savedTokens: 80 });
      expect(report.resources).toContainEqual(expect.objectContaining({
        id, personal: expect.objectContaining({ exposure: 'compact' }), shared: expect.objectContaining({ exposure: 'full' }),
        layer: 'shared', exposureLayer: 'personal', inherited: 'enabled', state: 'enabled', effective: 'enabled',
      }));
      expect(report.resources).toContainEqual(expect.objectContaining({ id: 'server:global:other', limitation: 'lazy unavailable' }));
      expect(await command(['list'])).toContain('Estimated declaration tokens');
      const explanation = await command(['explain', id]);
      expect(explanation).toContain('personal: inherit/compact/inherit');
      expect(explanation).toContain('shared: enabled/full/inherit');
      writeFileSync(join(cwd, '.pi/context.local.json'), JSON.stringify({ version: 1, defaults: { skill: { state: 'disabled' } },
        resources: { [id]: { exposure: 'compact' }, 'extension:builtin:codemode': { state: 'disabled' },
          'skill:global:example': { state: 'inherit' } } }));
      const unsupported = JSON.parse(await command(['list', '--bindings'], bytes));
      expect(unsupported.resources).toContainEqual(expect.objectContaining({ id, limitation: 'discovery disabled' }));
      expect(unsupported.resources).toContainEqual(expect.objectContaining({ id: 'skill:global:example',
        personalDefault: expect.objectContaining({ state: 'disabled' }), layer: 'personal default' }));
      expect(unsupported.estimate.savedTokens).toBeNull();
      writeFileSync(join(cwd, '.pi/context.local.json'), JSON.stringify({ version: 1, defaults: { tool: { exposure: 'deferred' } } }));
      const invalid = JSON.parse(await command(['list', '--bindings'], bytes));
      expect(invalid.resources).toContainEqual(expect.objectContaining({ id, limitation: 'tool category exposure unavailable' }));
      expect(invalid.estimate.savedTokens).toBeNull();
      expect(server.counts.requests).toBe(0);
      expect(wire.requests.length).toBe(0);
    });
  } finally {
    await server.close();
  }
}, 60_000);
