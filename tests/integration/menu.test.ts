import { spawn, spawnSync, which } from 'bun';
import { expect, test } from 'bun:test';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withHost } from '../fixtures/pi-host.ts';
import { comparePrefix } from '../fixtures/replay.ts';
import { mcpServer } from '../fixtures/mcp-server.ts';

const exe = resolve(import.meta.dir, '../../build/dev', process.platform === 'win32' ? 'pi-context.exe' : 'pi-context');
type Answer = string | boolean | (() => boolean);

async function drive(cwd: string, env: Record<string, string | undefined>, answers: Answer[], turns = false, cli?: string) {
  const start = cli ? ['node', cli] : [exe];
  const child = spawn([...start, '--mode', 'rpc', '--no-session', '--model', 'offline/probe', '--no-approve'], {
    cwd, env, stdin: 'pipe', stdout: 'pipe', stderr: 'ignore',
  });
  const timer = setTimeout(() => child.kill(), 75_000);
  const events: string[] = [];
  const send = async (payload: object) => {
    child.stdin.write(`${JSON.stringify(payload)}\n`);
    await child.stdin.flush();
  };
  const decoder = new TextDecoder();
  let buffer = '';
  let command = '';
  let phase = 'start';
  try {
    await send({ type: 'get_commands' });
    for await (const chunk of child.stdout) {
      buffer += decoder.decode(chunk, { stream: true });
      while (buffer.includes('\n')) {
        const end = buffer.indexOf('\n');
        const event = JSON.parse(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
        if (event.type === 'response' && event.command === 'get_commands') {
          command = event.data.commands.find((c: { sourceInfo: { path: string } }) =>
            c.sourceInfo.path.replaceAll('\\', '/').endsWith('/extension/index.ts'))?.name;
          if (!command) throw new Error('No manager command');
          phase = turns ? 'first' : 'menu';
          await send({ type: 'prompt', message: turns ? 'first' : `/${command}` });
        } else if (event.type === 'agent_end') {
          if (phase === 'first') {
            phase = 'menu';
            await send({ type: 'prompt', message: `/${command}` });
          } else if (phase === 'second') child.stdin.end();
        } else if (event.type === 'extension_ui_request') {
          events.push([event.title, event.message, ...(event.options ?? [])].join(' '));
          if (!['select', 'confirm', 'input'].includes(event.method)) continue;
          const answer = answers.shift();
          if (answer === undefined) throw new Error('Unexpected dialog');
          const value = typeof answer === 'function' ? answer() : answer;
          const response = { type: 'extension_ui_response', id: event.id };
          if (event.method === 'select') {
            if (typeof value !== 'string') throw new Error('Expected a menu selection');
            const option = event.options.find((o: string) => o.startsWith(value));
            if (!option) throw new Error(`Missing test option: ${value}`);
            await send({ ...response, value: option });
          } else if (event.method === 'input') await send({ ...response, value });
          else await send({ ...response, confirmed: value });
        } else if (event.type === 'response' && event.command === 'prompt' && phase === 'menu') {
          if (!event.success) throw new Error('Manager command failed');
          if (turns) {
            phase = 'second';
            await send({ type: 'prompt', message: 'second' });
          } else child.stdin.end();
        }
      }
    }
    expect(await child.exited).toBe(0);
    expect(answers.length).toBe(0);
    return { command, text: events.join('\n') };
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null) child.kill();
  }
}

test('ordinary Pi loads the extension without a launcher and applies multiple toggles only on Apply', async () => {
  await withHost(async ({ cwd, agent, env, wire, cli }) => {
    const folder = join(agent, 'extensions/extension');
    mkdirSync(folder, { recursive: true });
    for (const file of ['index.ts', 'menu.ts']) copyFileSync(resolve(import.meta.dir, '../../extension', file), join(folder, file));
    const changes = ['read · active', 'Search', 'write', 'write · active'];
    await drive(cwd, env, [...changes, 'Cancel'], true, cli);
    expect(comparePrefix(wire.requests[0], wire.requests[1])).toBeNull();
    const result = await drive(cwd, env, [...changes, 'Apply (2)'], true, cli);
    expect(result.text).toContain('Active tools');
    const before = JSON.stringify(wire.requests[2].tools);
    const after = JSON.stringify(wire.requests[3].tools);
    for (const name of ['read', 'write']) {
      expect(before).toContain(`"name":"${name}"`);
      expect(after).not.toContain(`"name":"${name}"`);
    }
    expect(after).toContain('"name":"bash"');
    expect(existsSync(join(cwd, '.pi'))).toBe(false);
  });
}, 160_000);

const read = ['Search', 'builtin:read', 'tool:builtin:read'];

test('resolved manager command supports search, refresh, cancellation and first personal save', async () => {
  await withHost(async ({ cwd, agent, env, wire }) => {
    mkdirSync(join(agent, 'extensions'));
    writeFileSync(join(agent, 'extensions/collision.ts'), `export default function(pi) {
      pi.registerCommand('context', { description: 'Inspect project resource choices', async handler() {} });
    }`);
    const cancelled = await drive(cwd, env, ['Refresh', ...read, 'Disable', 'Save (1)', false, 'Back', 'Cancel'], true);
    expect(wire.requests.length).toBe(2);
    expect(comparePrefix(wire.requests[0], wire.requests[1])).toBeNull();
    expect(cancelled.command).toMatch(/^context:\d+$/);
    expect(cancelled.text).toContain(`/${cancelled.command}`);
    expect(cancelled.text).toContain('Estimated declaration tokens');
    expect(cancelled.text).toContain('context.local.json');
    expect(existsSync(join(cwd, '.pi'))).toBe(false);
    const saved = await drive(cwd, env, [...read, 'Disable', 'Save (1)', true]);
    expect(saved.text).toContain('not enforced');
    const doc = JSON.parse(readFileSync(join(cwd, '.pi/context.local.json'), 'utf8'));
    expect(doc.resources['tool:builtin:read'].state).toBe('disabled');
    expect(existsSync(join(cwd, '.pi/context.json'))).toBe(false);
    expect(wire.requests.length).toBe(2);
  });
}, 160_000);

test('one menu retains search results, supports undo and saves a mixed batch once', async () => {
  await withHost(async ({ cwd, env }) => {
    const changes = ['Search', 'builtin:', 'tool:builtin:read', 'Disable', 'tool:builtin:write', 'Disable',
      'Undo last', 'tool:builtin:write', 'Cancel', 'Back', 'Category defaults', 'skill', 'Disable',
      'server', 'Enable', 'server', 'Compact'];
    const file = join(cwd, '.pi/context.local.json');
    await drive(cwd, env, [...changes, 'Back', 'Cancel']);
    expect(existsSync(file)).toBe(false);
    const result = await drive(cwd, env, [...changes, 'Save (4)', () => {
      expect(existsSync(file)).toBe(false);
      return true;
    }]);
    expect(result.text.match(/Save personal choices\?/g)).toHaveLength(1);
    expect(result.text).toContain('tool:builtin:read: disabled');
    expect(result.text).toContain('server: compact');
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      version: 1, resources: { 'tool:builtin:read': { state: 'disabled' } },
      defaults: { skill: { state: 'disabled' }, server: { state: 'enabled', exposure: 'compact' } },
    });
  });
}, 160_000);

test('a conflicting theme batch leaves the original file intact and a theme swap succeeds', async () => {
  await withHost(async ({ cwd, agent, env, cli }) => {
    mkdirSync(join(cwd, '.pi'));
    mkdirSync(join(agent, 'themes'));
    const source = readFileSync(resolve(cli, '../../modes/interactive/theme/dark.json'), 'utf8');
    for (const name of ['day', 'night']) {
      writeFileSync(join(agent, 'themes', `${name}.json`), JSON.stringify({ ...JSON.parse(source), name }));
    }
    const file = join(cwd, '.pi/context.local.json');
    const original = '{"version":1,"resources":{"theme:global:day":{"state":"enabled"}}}';
    writeFileSync(file, original);
    const start = ['Themes', 'theme:global:night', 'Enable'];
    const result = await drive(cwd, env, [...start, 'Back', 'Category defaults', 'skill', 'Disable', 'Save (2)', true]);
    expect(readFileSync(file, 'utf8')).toBe(original);
    expect(result.text).toContain('Multiple initial themes');
    await drive(cwd, env, [...start, 'theme:global:day', 'Disable', 'Save (2)', true]);
    expect(JSON.parse(readFileSync(file, 'utf8')).resources).toEqual({
      'theme:global:day': { state: 'disabled' }, 'theme:global:night': { state: 'enabled' },
    });
  });
}, 160_000);

test('shared selection is explicit and conflicting writers require review', async () => {
  await withHost(async ({ cwd, env }) => {
    mkdirSync(join(cwd, '.pi'));
    const file = join(cwd, '.pi/context.json');
    writeFileSync(file, '{"version":1}');
    const update = '{"version":1,"defaults":{"skill":{"state":"disabled"}}}';
    const conflict = await drive(cwd, env, ['Switch to shared', ...read, 'Disable', 'Back', 'Category defaults', 'prompt', 'Disable', 'Save (2)', () => {
      writeFileSync(file, update);
      return true;
    }, 'Review later']);
    expect(conflict.text).toContain('reload');
    expect(readFileSync(file, 'utf8')).toBe(update);
    await drive(cwd, env, ['Switch to shared', ...read, 'Disable', 'Save (1)', true]);
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    expect(saved.defaults.skill.state).toBe('disabled');
    expect(saved.resources['tool:builtin:read'].state).toBe('disabled');
    expect(existsSync(join(cwd, '.pi/context.local.json'))).toBe(false);
  });
}, 160_000);

test('an absent no-op still checks concurrent creation and shows the edited scope', async () => {
  await withHost(async ({ cwd, env }) => {
    const file = join(cwd, '.pi/context.local.json');
    const competing = '{"version":1,"resources":{"tool:builtin:read":{"state":"disabled"}}}';
    mkdirSync(join(cwd, '.pi'));
    writeFileSync(join(cwd, '.pi/context.json'), '{"version":1,"defaults":{"tool":{"state":"disabled"}}}');
    const conflict = await drive(cwd, env, [...read, 'Inherit state', 'Save (1)', () => {
      writeFileSync(file, competing);
      return true;
    }, 'Review later']);
    expect(conflict.text).toContain('reload');
    expect(conflict.text).toContain('personal: inherit');
    expect(conflict.text).toContain('shared default: disabled');
    expect(readFileSync(file, 'utf8')).toBe(competing);
  });
}, 80_000);

test('empty categories still display and edit the saved default in the selected scope', async () => {
  await withHost(async ({ cwd, env }) => {
    mkdirSync(join(cwd, '.pi'));
    const file = join(cwd, '.pi/context.json');
    writeFileSync(file, '{"version":1,"defaults":{"server":{"state":"disabled"}}}');
    const response = await drive(cwd, env, ['Switch to shared', 'Category defaults', 'server', 'Enable', 'Save (1)', true]);
    expect(response.text).toContain('shared: disabled/inherit/inherit');
    expect(response.text).toContain('not enforced');
    expect(JSON.parse(readFileSync(file, 'utf8')).defaults.server.state).toBe('enabled');
  });
}, 80_000);

test('Git consent and a no-op menu save leave the active prefix and disabled resources alone', async () => {
  const server = mcpServer();
  try {
    await withHost(async ({ cwd, agent, env, wire }) => {
      const git = which('git');
      if (!git) throw new Error('Git is required');
      expect(spawnSync([git, 'init', '-q'], { cwd, env }).exitCode).toBe(0);
      mkdirSync(join(agent, 'extensions'));
      writeFileSync(join(agent, 'extensions/never.ts'), "import { writeFileSync } from 'node:fs';writeFileSync('started','yes');export default function() {}");
      writeFileSync(join(agent, 'mcp.json'), JSON.stringify({ mcpServers: { sample: { url: server.url } } }));
      mkdirSync(join(cwd, '.pi'));
      const file = join(cwd, '.pi/context.local.json');
      const original = JSON.stringify({ version: 1, resources: { 'tool:builtin:read': { state: 'enabled' },
        'extension:global:never': { state: 'disabled' }, 'server:global:sample': { state: 'disabled' } } });
      writeFileSync(file, original);
      const result = await drive(cwd, env, ['Refresh', ...read, 'Enable', 'Save (1)', true, false], true);
      expect(result.text).toContain('.gitignore');
      expect(existsSync(join(cwd, '.gitignore'))).toBe(false);
      expect(readFileSync(file, 'utf8')).toBe(original);
      expect(wire.requests.length).toBe(2);
      expect(comparePrefix(wire.requests[0], wire.requests[1])).toBeNull();
      await drive(cwd, env, [...read, 'Enable', 'Save (1)', true, true]);
      expect(readFileSync(join(cwd, '.gitignore'), 'utf8')).toContain('/.pi/context.local.json');
      expect(existsSync(join(cwd, 'started'))).toBe(false);
      expect(server.counts.requests).toBe(0);
    });
  } finally {
    await server.close();
  }
}, 170_000);
