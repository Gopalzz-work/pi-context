import { spawn } from 'bun';
import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, realpathSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { withHost } from '../fixtures/pi-host.ts';

const exe = resolve(import.meta.dir, '../../build/dev', process.platform === 'win32' ? 'pi-context.exe' : 'pi-context');

test('native tool defaults and global choices agree with Pi without modifying settings', async () => {
  await withHost(async ({ root, cwd, agent, env, wire, run, cli }) => {
    const settings = join(agent, 'settings.json');
    async function check(layer: string, active: boolean) {
      const report = spawn([exe, 'explain', 'tool:builtin:read'], { cwd, env, stdout: 'pipe', stderr: 'ignore' });
      const out = await report.stdout.text();
      expect(await report.exited).toBe(0);
      expect(out).toContain(`state: ${active ? 'enabled' : 'disabled'} (${layer})`);
      const before = wire.requests.length;
      await run([cli, '--no-session', '-p', '--model', 'offline/probe', 'test']);
      expect(wire.requests.length).toBe(before + 1);
      const request = wire.requests.at(-1);
      if (!request) throw Error('Missing native control');
      expect(JSON.stringify(request.tools).includes('"name":"read"')).toBe(active);
    }
    await check('Pi default', true);
    const global = JSON.stringify({ defaultTools: ['-read'] });
    writeFileSync(settings, global);
    await check('global', false);
    const project = join(cwd, '.pi');
    mkdirSync(project);
    const overrides = JSON.stringify({ defaultTools: ['+read'] });
    writeFileSync(join(project, 'settings.json'), overrides);
    const trust = join(agent, 'trust.json');
    await check('global', false);
    expect(existsSync(trust)).toBe(false);
    const expanded = realpathSync.native(root);
    if (process.platform === 'win32' && expanded.toLowerCase() !== root.toLowerCase()) {
      writeFileSync(trust, JSON.stringify({ [expanded]: true }));
      await check('global', false);
    }
    writeFileSync(trust, JSON.stringify({ [root]: true }));
    await check('native project', true);
    const denied = JSON.stringify({ [root]: true, [cwd]: false });
    writeFileSync(trust, denied);
    await check('global', false);
    expect(readFileSync(trust, 'utf8')).toBe(denied);
    expect(readFileSync(settings, 'utf8')).toBe(global);
    expect(readFileSync(join(project, 'settings.json'), 'utf8')).toBe(overrides);
  });
}, 90_000);

for (const duplicate of [false, true]) {
  test(duplicate ? 'a modifier removes only one duplicate tool' : 'nearest denial wins after path normalization', async () => {
    await withHost(async ({ root, cwd, agent, env, cli, run, wire }) => {
      mkdirSync(join(cwd, '.pi'));
      writeFileSync(join(agent, 'settings.json'), JSON.stringify({ defaultTools: duplicate ? ['read', 'read', 'write'] : ['write'] }));
      writeFileSync(join(cwd, '.pi/settings.json'), JSON.stringify({ defaultTools: [duplicate ? '-read' : '+read'] }));
      writeFileSync(join(agent, 'trust.json'), JSON.stringify({ [root]: true, [`${cwd}${sep}.`]: duplicate }));
      await run([cli, '--no-session', '-p', '--model', 'offline/probe', 'test']);
      expect(JSON.stringify(wire.requests[0].tools).includes('"name":"read"')).toBe(duplicate);
      const command = spawn([exe, 'explain', 'tool:builtin:read'], { cwd, env, stdout: 'pipe', stderr: 'ignore' });
      const out = await command.stdout.text();
      expect(await command.exited).toBe(0);
      expect(out).toContain(duplicate ? 'state: enabled' : 'state: disabled (global)');
    });
  }, 50_000);
}

test('trusted native values remain below every context layer and ambiguous data stops the report', async () => {
  await withHost(async ({ cwd, agent, env, wire }) => {
    const dir = join(cwd, '.pi');
    mkdirSync(dir);
    const native = join(dir, 'settings.json');
    const global = join(agent, 'settings.json');
    const trust = join(agent, 'trust.json');
    const id = 'tool:builtin:read';
    async function report(expected: string) {
      const child = spawn([exe, 'explain', id], { cwd, env, stdout: 'pipe', stderr: 'pipe' });
      const [code, out, error] = await Promise.all([child.exited, child.stdout.text(), child.stderr.text()]);
      expect(code).toBe(expected ? 0 : 2);
      if (expected) expect(out).toContain(`state: ${expected}`);
      expect(error.includes('sensitive')).toBe(false);
    }
    writeFileSync(global, JSON.stringify({ defaultTools: ['bash'], defaultProjectTrust: 'always' }));
    writeFileSync(native, JSON.stringify({ defaultTools: ['+grep'] }));
    await report('disabled (global)');
    writeFileSync(native, JSON.stringify({ defaultTools: ['read', '-read', '+read'] }));
    await report('enabled (native project)');
    expect(existsSync(trust)).toBe(false);
    const enabled = { state: 'enabled' };
    const disabled = { state: 'disabled' };
    const inherit = { state: 'inherit' };
    function save(file: string, tool: typeof enabled, choice: typeof enabled) {
      writeFileSync(join(dir, file), JSON.stringify({ version: 1, defaults: { tool }, resources: { [id]: choice } }));
    }
    save('context.json', disabled, inherit);
    await report('disabled (shared default)');
    save('context.json', disabled, enabled);
    await report('enabled (shared)');
    save('context.local.json', disabled, inherit);
    await report('disabled (personal default)');
    save('context.local.json', disabled, enabled);
    await report('enabled (personal)');
    writeFileSync(native, '{"defaultTools":["sensitive"],"defaultTools":["read"]}');
    await report('');
    writeFileSync(trust, JSON.stringify({ [cwd]: false }));
    await report('enabled (personal)');
    expect(wire.requests.length).toBe(0);
  });
}, 30_000);

test('inspect layered choices without executing them, never launch with unsupported restrictions', async () => {
  await withHost(async ({ cwd, env, wire }) => {
    const dir = join(cwd, '.pi');
    mkdirSync(dir);
    const shared = join(dir, 'context.json');
    const local = join(dir, 'context.local.json');
    const id = 'tool:builtin:read';
    const config = JSON.stringify({ version: 1, resources: { [id]: { state: 'enabled' } } });
    writeFileSync(shared, config);
    writeFileSync(local, JSON.stringify({ version: 1, defaults: { tool: { state: 'disabled' } } }));
    async function run(...args: string[]) {
      const proc = spawn([exe, ...args], { cwd, env, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
      const [code, out, error] = await Promise.all([proc.exited, proc.stdout.text(), proc.stderr.text()]);
      return { code, out, error };
    }
    const report = await run('explain', id);
    expect(report.code).toBe(0);
    expect(report.out).toContain('state: disabled (personal default)');
    const absent = await run('explain', 'skill:project:future');
    expect(absent.code).toBe(0);
    expect(absent.out).toContain('state: inherit (native unresolved)');
    expect((await run('--tools', 'read', '--version')).code).toBe(2);
    writeFileSync(local, '{"version":1,"version":1,"secret":"never-print"}');
    const rejected = await run('explain', id);
    expect(rejected.code).toBe(2);
    expect(rejected.error.includes('never-print')).toBe(false);
    expect(rejected.error).toContain('context.local.json');
    expect(readFileSync(shared, 'utf8')).toBe(config);
    expect(wire.requests.length).toBe(0);
  });
}, 30_000);
