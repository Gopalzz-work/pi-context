import { spawn } from 'bun';
import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { withHost } from '../fixtures/pi-host.ts';
import { mcpServer } from '../fixtures/mcp-server.ts';

const repo = resolve(import.meta.dir, '../..');
const exe = join(repo, 'build/dev', process.platform === 'win32' ? 'pi-context.exe' : 'pi-context');

async function doctor(cwd: string, env: Record<string, string | undefined>) {
  const child = spawn([exe, 'doctor'], { cwd, env, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
  const [code, out, err] = await Promise.all([child.exited, child.stdout.text(), child.stderr.text()]);
  return { code, message: `${out}${err}` };
}

test('version 1 schema and C reader accept the same corpus', async () => {
  await withHost(async ({ cwd, env, cli }) => {
    // Use the pinned Pi installation's TypeBox, not a network validator.
    const schemaModule = createRequire(cli).resolve('typebox/schema');
    const { default: Schema } = await import(pathToFileURL(schemaModule).href);
    const schema = JSON.parse(readFileSync(join(repo, 'schemas/context.schema.json'), 'utf8'));
    const examples = ['context.json', 'context.local.json'].map(file =>
      JSON.parse(readFileSync(join(repo, 'examples', file), 'utf8')));
    const rule = (key: string, value: unknown) => ({ version: 1, resources: { [key]: value } });
    const good = [...examples, { version: 1 }, { version: 1, defaults: { tool: { exposure: 'compact' } } },
      rule('server:global:a-b', { state: 'enabled', exposure: 'deferred', startup: 'lazy' }),
      rule('skill:pkg/@team/sample:foo', { state: 'inherit' }), rule('tool:builtin:ls', { state: 'disabled', exposure: 'inherit' })];
    const bad = [{}, [], { version: 0 }, { version: '1' }, { version: 1, extra: true },
      { version: 1, defaults: { tool: {} } }, { version: 1, defaults: { unknown: { state: 'enabled' } } },
      rule('tool:builtin:ls', { startup: 'lazy' }), rule('skill:global:name', { exposure: 'full' }),
      rule('tool:a:b', { state: 'disabled', exposure: 'compact' }), rule('server:a:b', { state: 'disabled', startup: 'eager' }),
      rule('package:../bad:name', { state: 'enabled' }), rule('tool:builtin:bad\n', { state: 'enabled' }),
      rule('server:source:name', { startup: 'direct' }), rule('tool:a:b', { state: 'foo' })];
    const dir = join(cwd, '.pi');
    mkdirSync(dir);
    for (const value of [...good, ...bad]) {
      const valid = good.some(item => item === value);
      expect(Schema.Check(schema, value)).toBe(valid);
      writeFileSync(join(dir, 'context.json'), JSON.stringify(value));
      const child = spawn([exe, 'explain', 'tool:builtin:read'], { cwd, env, stdout: 'ignore', stderr: 'ignore' });
      expect(await child.exited).toBe(valid ? 0 : 2);
    }
  });
}, 60_000);

test('doctor and launch agree on unsupported and unavailable choices without starting Pi', async () => {
  const mcp = mcpServer();
  try {
    await withHost(async ({ cwd, agent, env, wire }) => {
      const dir = join(cwd, '.pi');
      mkdirSync(dir);
      writeFileSync(join(agent, 'mcp.json'), JSON.stringify({ mcpServers: { probe: { url: mcp.url } } }));
      writeFileSync(join(agent, 'settings.json'), JSON.stringify({ extensions: ['./probe.mjs'] }));
      writeFileSync(join(agent, 'probe.mjs'), `import {writeFileSync} from 'node:fs';writeFileSync('started','1');export default function() {}`);
      const initial = readdirSync(agent);
      const file = join(dir, 'context.local.json');
      async function verify(bytes: string, code: number, expected: string) {
        writeFileSync(file, bytes);
        const report = await doctor(cwd, env);
        expect(report.code).toBe(code);
        expect(report.message.includes('secret-payload')).toBe(false);
        expect(report.message).toContain('context.local.json');
        expect(report.message).toContain(expected);
        expect(readFileSync(file, 'utf8') === bytes).toBe(true);
        const version = spawn([exe, '--version'], { cwd, env, stdout: 'ignore', stderr: 'ignore' });
        expect(await version.exited).toBe(code);
      }
      await verify('{"version":1,"resources":{"tool:builtin:future":{"state":"enabled"}}}', 0, 'unavailable');
      await verify('{"version":1,"defaults":{"server":{"startup":"lazy"}}}', 2, 'lazy');
      await verify('{"version":1,"defaults":{"server":{"startup":"secret-payload"}}}', 2, 'defaults item 1');
      await verify('{"version":1,"version":1}', 2, 'duplicate key');
      await verify('{"version":4}', 2, 'version 1');
      await verify('{"secret-payload":', 2, 'malformed JSON');
      expect(readdirSync(agent)).toEqual(initial);
      expect(existsSync(join(cwd, 'started'))).toBe(false);
      expect(mcp.counts.requests).toBe(0);
      expect(wire.requests.length).toBe(0);
    });
  } finally {
    await mcp.close();
  }
}, 50_000);
