import { spawn, which } from 'bun';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { provider } from './provider.ts';

const fixture = (file: string) => join(import.meta.dir, file);
const pkg = resolve(process.env.PI_TEST_PACKAGE ?? join(homedir(), '.pi', 'agent', 'install', 'releases',
  '1.10.0', 'node_modules', '@earendil-works', 'pi-coding-agent'));

function createHost(root: string, wire: ReturnType<typeof provider>) {
  const manifest = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'));
  if (manifest.name !== '@earendil-works/pi-coding-agent' || manifest.version !== '1.10.0') {
    throw Error('Set PI_TEST_PACKAGE to the installed Pi 1.10.0 package directory');
  }
  const cwd = join(root, 'project with spaces');
  const agent = join(root, 'agent');
  for (const dir of [agent, cwd]) mkdirSync(dir);
  writeFileSync(join(cwd, 'sample.txt'), 'synthetic reply');
  writeFileSync(join(agent, 'models.json'), JSON.stringify({ providers: { offline: {
    baseUrl: wire.url, api: 'openai-responses', apiKey: 'synthetic-only', models: [{ id: 'probe' }],
  } } }));
  const env = {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec,
    HOME: root, USERPROFILE: root, TEMP: root, TMP: root, TMPDIR: root, APPDATA: root, LOCALAPPDATA: root,
    PI_CODING_AGENT_DIR: agent, PI_OFFLINE: '1', PROBE_SDK: pathToFileURL(join(pkg, manifest.main)).href,
    TZ: 'UTC', NO_COLOR: '1',
  };
  async function run(args: string[], directory = cwd) {
    const node = which('node');
    if (!node) throw Error('Install Node to run the Pi probes');
    const proc = spawn([node, '--import', pathToFileURL(fixture('clock.mjs')).href, ...args], {
      cwd: directory, env, stdin: 'ignore', stdout: 'ignore', stderr: 'ignore',
    });
    let expired = false;
    const timeout = setTimeout(() => {
      expired = true;
      proc.kill();
    }, 40_000);
    try {
      const status = await proc.exited;
      if (expired) throw Error('Pi exceeded the 40-second child process limit');
      if (status !== 0) throw Error(`Pi exited with status ${status} after ${wire.requests.length} requests`);
      wire.check();
    } finally {
      clearTimeout(timeout);
    }
  }
  async function replay(name: string, bridge: boolean) {
    wire.requests.length = 0;
    const session = join(root, `${name}.jsonl`);
    const header = { type: 'session', version: 3, id: 'fixed-session', timestamp: '2026-01-01T00:00:00.000Z', cwd };
    writeFileSync(session, `${JSON.stringify(header)}\n`, { flag: 'wx' });
    wire.replies.push([{ name: 'read', args: { path: 'sample.txt' } }]);
    for (const phase of ['first', 'second', 'branch']) {
      await run([fixture('session.mjs'), session, phase, ...(bridge ? [fixture('noop.mjs')] : [])]);
    }
    const marker = join(cwd, 'loaded');
    if (bridge ? readFileSync(marker, 'utf8') !== '111' : existsSync(marker)) throw Error('Unexpected bridge loads');
    return wire.requests.slice();
  }
  return { root, cwd, agent, env, wire, run, replay, cli: join(pkg, manifest.bin.pi) };
}

export async function withHost(test: (host: ReturnType<typeof createHost>) => Promise<void>) {
  const root = mkdtempSync(join(tmpdir(), 'pi-context-'));
  const wire = provider();
  try {
    await test(createHost(root, wire));
  } finally {
    await wire.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  }
}
