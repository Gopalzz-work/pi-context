import { spawn, which } from 'bun';
import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withHost } from '../fixtures/pi-host.ts';
import { comparePrefix } from '../fixtures/replay.ts';

const launcher = resolve(import.meta.dir, '../../build/dev', process.platform === 'win32' ? 'pi-context.exe' : 'pi-context');

test('Git outranks a closer non-Git file, and nested trees stop the search', async () => {
  await withHost(async ({ cwd, env, wire }) => {
    const sub = join(cwd, 'sub');
    const leaf = join(sub, 'leaf');
    mkdirSync(join(sub, '.pi'), { recursive: true });
    mkdirSync(leaf);
    writeFileSync(join(sub, '.pi', 'context.local.json'), '{broken');
    async function check(status: number) {
      const proc = spawn([launcher, '--version'], { cwd: leaf, env, stdout: 'ignore', stderr: 'ignore' });
      expect(await proc.exited).toBe(status);
    }
    await check(2);
    async function init(path: string) {
      const git = which('git');
      if (!git) throw Error('Git is required');
      expect(await spawn([git, 'init', '-q'], { cwd: path, env }).exited).toBe(0);
    }
    await init(cwd);
    await check(0);
    mkdirSync(join(cwd, '.pi'));
    writeFileSync(join(cwd, '.pi', 'context.json'), '{"version":42}');
    await check(2);
    mkdirSync(join(leaf, '.git'));
    await check(2);
    await init(leaf);
    await check(0);
    expect(wire.requests.length).toBe(0);
    expect(existsSync(join(leaf, '.pi'))).toBe(false);
  });
}, 45_000);

test('managed launches retain native arguments, trust and resume in separate projects', async () => {
  await Promise.all(['one', 'two'].map(label => withHost(async ({ cwd, agent, env, cli, wire }) => {
    const project = join(cwd, '.pi');
    mkdirSync(join(project, 'extensions'), { recursive: true });
    writeFileSync(join(project, 'extensions', 'bad.ts'), `import {writeFileSync} from 'node:fs';writeFileSync('executed','1');export default function() {}`);
    const message = `${label} & spaces "quotes" \\`;
    const args = ['--no-approve', '-p', '--model', 'offline/probe', '--session-id', 'same'];
    async function launch(command: string[], dir: string, prompt: string) {
      const proc = spawn([...command, ...args, '--session-dir', join(agent, dir), '--', prompt], {
        cwd, env, stdin: 'ignore', stdout: 'ignore', stderr: 'ignore',
      });
      expect(await proc.exited).toBe(0);
    }
    const node = which('node');
    if (!node) throw Error('Node is required');
    await launch([node, cli], 'native', message);
    await launch([launcher], 'managed', message);
    await launch([launcher], 'managed', 'next');
    expect(wire.requests.length).toBe(3);
    const [control, first, resumed] = wire.requests;
    expect(comparePrefix(control, first)).toBeNull();
    expect(comparePrefix(first, resumed)).toBeNull();
    expect(JSON.stringify(resumed.input).includes(JSON.stringify(message).slice(1, -1))).toBe(true);
    expect(existsSync(join(cwd, 'executed'))).toBe(false);
    for (const name of ['context.json', 'context.local.json']) expect(existsSync(join(project, name))).toBe(false);
  })));
}, 100_000);

test('only the managed CLI registers the management command', async () => {
  await withHost(async ({ cwd, cli, env }) => {
    const node = which('node');
    if (!node) throw Error('Node is required');
    for (const command of [[node, cli], [launcher]]) {
      const rpc = spawn([...command, '--mode', 'rpc', '--no-session', '--no-approve', '--model', 'offline/probe'], {
        cwd, env, stdin: 'pipe', stdout: 'pipe', stderr: 'ignore',
      });
      rpc.stdin.write('{"type":"get_commands"}\n');
      rpc.stdin.end();
      const output = await rpc.stdout.text();
      expect(await rpc.exited).toBe(0);
      expect(output.includes('get_commands')).toBe(true);
      expect(output.includes('Inspect project resource choices')).toBe(command[0] === launcher);
    }
  });
}, 45_000);
