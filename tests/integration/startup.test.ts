import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { key, preferences } from '../../extension/preferences.ts';
import { canSaveStartup, startupPlan } from '../../extension/startup.ts';
import { withHost } from '../fixtures/pi-host.ts';

const rows = [
  { group: 'Packages', id: key('package', './local') },
  { group: 'Packages', id: key('package', 'npm:fixture') },
  { group: 'MCP Servers', id: key('server', 'sample') },
  { group: 'MCP Servers', id: key('server', 'other') },
];
const draft = new Map(rows.map(row => [row.id, false]));

test('native project reset restores existing package and server settings and leaves other entries intact', async () => {
  await withHost(async ({ cwd, agent }) => {
    const folder = join(cwd, '.pi');
    mkdirSync(folder);
    const settings = join(folder, 'settings.json');
    const mcp = join(folder, 'mcp.json');
    const original = { packages: ['./local', { source: 'npm:fixture', autoload: false, prompts: [], skills: ['-skills/test'] }, 'npm:other'] };
    const servers = { autoEnableCodemode: false, mcpServers: {
      sample: { enabled: true, command: 'synthetic', args: ['test'] },
      other: { exposure: 'hidden' }, untouched: { enabled: false },
    } };
    writeFileSync(settings, JSON.stringify(original));
    writeFileSync(mcp, JSON.stringify(servers));
    const store = preferences(agent, cwd);
    store.save(draft, undefined, startupPlan(cwd, agent, rows, draft, []));
    expect(JSON.parse(readFileSync(settings, 'utf8')).packages[1].skills).toEqual(['-skills/test', '!*']);
    expect(JSON.parse(readFileSync(mcp, 'utf8')).mcpServers.sample).toEqual({ ...servers.mcpServers.sample, enabled: false });
    const next = preferences(agent, cwd);
    expect(startupPlan(cwd, agent, rows, draft, next.managed).updates).toEqual([]);
    const empty = new Map();
    next.save(empty, undefined, startupPlan(cwd, agent, [], empty, next.managed));
    expect(JSON.parse(readFileSync(settings, 'utf8'))).toEqual(original);
    expect(JSON.parse(readFileSync(mcp, 'utf8'))).toEqual(servers);
    expect(preferences(agent, cwd).managed).toEqual([]);
  });
});

test('native project writes reject invalid and stale configuration without changing preferences or other files', async () => {
  await withHost(async ({ cwd, agent }) => {
    const folder = join(cwd, '.pi');
    mkdirSync(folder);
    const settings = join(folder, 'settings.json');
    const mcp = join(folder, 'mcp.json');
    const original = JSON.stringify({ packages: ['./local'] });
    writeFileSync(settings, original);
    writeFileSync(mcp, '{');
    expect(() => startupPlan(cwd, agent, rows, draft, [])).toThrow();
    writeFileSync(mcp, JSON.stringify({ mcpServers: { sample: { enabled: true } } }));
    const store = preferences(agent, cwd);
    const plan = startupPlan(cwd, agent, rows, draft, []);
    expect(plan.updates).toHaveLength(2);
    writeFileSync(mcp, '{}');
    expect(() => store.save(draft, undefined, plan)).toThrow();
    expect(readFileSync(mcp, 'utf8')).toBe('{}');
    expect(readFileSync(settings, 'utf8')).toBe(original);
    expect(preferences(agent, cwd).saved.size).toBe(0);
    expect(existsSync(`${settings}.tmp`)).toBe(false);
    expect(existsSync(`${mcp}.tmp`)).toBe(false);
    expect(canSaveStartup(store.root, cwd, false)).toBe(false);
    expect(canSaveStartup(store.root, folder, true)).toBe(false);
  });
});

test('native project save repairs missing overrides and refuses to enable a replacement server', async () => {
  await withHost(async ({ cwd, agent }) => {
    const mcp = join(cwd, '.pi/mcp.json');
    writeFileSync(join(agent, 'mcp.json'), JSON.stringify({ mcpServers: { sample: { command: 'original' } } }));
    const store = preferences(agent, cwd);
    store.save(draft, undefined, startupPlan(cwd, agent, rows, draft, []));
    writeFileSync(mcp, '{}');
    const repair = startupPlan(cwd, agent, rows, draft, store.managed);
    expect(repair.updates).toHaveLength(1);
    store.save(draft, undefined, repair);
    const replacement = JSON.stringify({ mcpServers: { sample: { command: 'replacement', enabled: false } } });
    writeFileSync(mcp, replacement);
    expect(() => startupPlan(cwd, agent, [], new Map(), store.managed)).toThrow();
    expect(readFileSync(mcp, 'utf8')).toBe(replacement);
  });
});

test('native project rollback restores a file already renamed when the next file changes', async () => {
  await withHost(async ({ cwd, agent }) => {
    const store = preferences(agent, cwd);
    const settings = join(cwd, 'settings.json');
    const mcp = join(cwd, 'mcp.json');
    writeFileSync(mcp, 'original');
    let conflict = false;
    const updates = [{ file: settings, after: 'new settings', get before() {
      if (readFileSync(mcp, 'utf8') === 'new server') {
        conflict = true;
        writeFileSync(settings, 'external change');
      }
      return undefined;
    } }, { file: mcp, before: 'original', after: 'new server' }];
    expect(() => store.save(draft, undefined, { managed: [], updates })).toThrow();
    expect(conflict).toBe(true);
    expect(readFileSync(mcp, 'utf8')).toBe('original');
    expect(readFileSync(settings, 'utf8')).toBe('external change');
    expect(preferences(agent, cwd).saved.size).toBe(0);
  });
});

test('native project save ignores runtime-only resources and refuses credentialed package URLs', async () => {
  await withHost(async ({ cwd, agent }) => {
    expect(startupPlan(cwd, agent, rows, draft, []).updates).toEqual([]);
    const source = 'https://user:synthetic@example.invalid/package';
    writeFileSync(join(agent, 'settings.json'), JSON.stringify({ packages: [source] }));
    const id = key('package', source);
    expect(() => startupPlan(cwd, agent, [{ group: 'Packages', id }], new Map([[id, false]]), [])).toThrow();
    expect(existsSync(join(cwd, '.pi'))).toBe(false);
  });
});
