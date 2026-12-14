import { spawn } from 'bun';
import { expect, test } from 'bun:test';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withHost } from '../fixtures/pi-host.ts';

const exe = resolve(import.meta.dir, '../../build/dev', process.platform === 'win32' ? 'pi-context.exe' : 'pi-context');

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
    expect((await run('--version')).code).toBe(2);
    writeFileSync(local, '{"version":1,"version":1,"secret":"never-print"}');
    const rejected = await run('explain', id);
    expect(rejected.code).toBe(2);
    expect(rejected.error.includes('never-print')).toBe(false);
    expect(rejected.error).toContain('context.local.json');
    expect(readFileSync(shared, 'utf8')).toBe(config);
    expect(wire.requests.length).toBe(0);
  });
}, 30_000);
