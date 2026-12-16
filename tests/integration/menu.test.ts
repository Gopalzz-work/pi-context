import { spawn } from 'bun';
import { expect, test } from 'bun:test';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withHost } from '../fixtures/pi-host.ts';
import { comparePrefix } from '../fixtures/replay.ts';
import { mcpServer } from '../fixtures/mcp-server.ts';
import { key, preferences } from '../../extension/preferences.ts';

type Answer = string | boolean;

async function drive(cwd: string, env: Record<string, string | undefined>, answers: Answer[], turns: boolean, cli: string, input?: string, compact = false, trusted = false) {
  const child = spawn(['node', cli, '--mode', 'rpc', '--no-session', '--model', 'offline/probe', trusted ? '--approve' : '--no-approve'], {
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
  let commands: string[] = [];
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
          commands = event.data.commands.map((c: { name: string }) => c.name);
          command = event.data.commands.find((c: { sourceInfo: { path: string } }) =>
            c.sourceInfo.path.replaceAll('\\', '/').endsWith('/extension/index.ts'))?.name;
          if (!command) throw new Error('No manager command');
          phase = turns ? 'first' : 'menu';
          await send({ type: 'prompt', message: turns ? 'first' : input ?? `/${command}` });
        } else if (event.type === 'agent_settled') {
          if (phase === 'first') {
            phase = 'menu';
            await send({ type: 'prompt', message: input ?? `/${command}` });
          } else if (phase === 'second') child.stdin.end();
        } else if (event.type === 'extension_ui_request') {
          events.push([event.title, event.message, ...(event.options ?? [])].join(' '));
          if (!['select', 'confirm', 'input'].includes(event.method)) continue;
          const value = answers.shift();
          if (value === undefined) throw new Error('Unexpected dialog');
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
          if (compact) {
            phase = 'compact';
            await send({ type: 'compact', customInstructions: 'Preserve the checklist' });
          } else if (turns) {
            phase = 'second';
            await send({ type: 'prompt', message: 'second' });
          } else child.stdin.end();
        } else if (event.type === 'response' && event.command === 'compact') {
          events.push(event.success ? 'Compacted' : `Compaction failed: ${event.error}`);
          if (event.data?.firstKeptEntryId) events.push('Kept boundary');
          phase = 'second';
          await send({ type: 'prompt', message: 'second' });
        }
      }
    }
    expect(await child.exited).toBe(0);
    expect(answers.length).toBe(0);
    return { command, commands, text: events.join('\n') };
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null) child.kill();
  }
}

test('plain preferences isolate non-Git folders under home and reject stale saves', async () => {
  await withHost(async ({ cwd, root }) => {
    const agent = join(root, '.pi', 'agent');
    mkdirSync(agent, { recursive: true });
    const other = join(root, 'other');
    mkdirSync(other);
    const first = preferences(agent, cwd);
    const stale = preferences(agent, cwd);
    const id = key('sample');
    first.save(new Map([[id, false]]));
    expect(preferences(agent, other).saved.size).toBe(0);
    expect(() => stale.save(new Map())).toThrow();
    expect(preferences(agent, cwd).saved.get(id)).toBe(false);
    first.save(first.saved, 'offline/family/model with spaces');
    const loaded = preferences(agent, cwd);
    expect(loaded.compactionModel).toBe('offline/family/model with spaces');
    expect(loaded.saved.get(id)).toBe(false);
    expect(() => first.save(first.saved, 'offline/invalid\nmodel')).toThrow();
    mkdirSync(join(cwd, '.pi'));
    writeFileSync(join(cwd, '.pi/settings.json'), '{}');
    const nested = join(cwd, 'nested');
    mkdirSync(nested);
    expect(preferences(agent, nested).saved.get(id)).toBe(false);
  });
});

function installPlain(agent: string) {
  const folder = join(agent, 'extensions/extension');
  mkdirSync(folder, { recursive: true });
  for (const file of ['index.ts', 'plain.ts', 'preferences.ts', 'compaction.ts', 'startup.ts']) {
    copyFileSync(resolve(import.meta.dir, '../../extension', file), join(folder, file));
  }
}

test('interactive toggles keep focus on the same skill as Apply and Save appear and disappear', async () => {
  await withHost(async ({ agent, run }) => {
    installPlain(agent);
    for (let i = 10; i < 30; i++) {
      const name = `sample-${i}`;
      const dir = join(agent, 'skills', name);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: test skill\n---\nbody`);
    }
    await run([join(import.meta.dir, '../fixtures/menu-focus.mjs')]);
  });
}, 60_000);

test('ordinary Pi loads the extension without a launcher and applies multiple toggles only on Apply', async () => {
  await withHost(async ({ cwd, agent, env, wire, cli }) => {
    installPlain(agent);
    const changes = ['Tools', 'read · active', 'Search', 'write', 'write · active'];
    await drive(cwd, env, [...changes, 'Cancel'], true, cli);
    expect(comparePrefix(wire.requests[0], wire.requests[1])).toBeNull();
    const result = await drive(cwd, env, [...changes, 'Apply (2)'], true, cli);
    for (const label of ['Packages', 'Extensions', 'Skills', 'MCP Servers', 'Tools', 'Prompts', 'Themes',
      'Search', 'Settings', 'Estimated', 'Active tools']) expect(result.text).toContain(label);
    const before = JSON.stringify(wire.requests[2].tools);
    const after = JSON.stringify(wire.requests[3].tools);
    for (const name of ['read', 'write']) {
      expect(before.includes(`"name":"${name}"`), name).toBe(true);
      expect(after.includes(`"name":"${name}"`), name).toBe(false);
    }
    expect(after.includes('"name":"bash"')).toBe(true);
    expect(existsSync(join(cwd, '.pi'))).toBe(false);
  });
}, 160_000);

test('native project save removes package commands and stops MCP connections on the next start', async () => {
  const server = mcpServer();
  try {
    await withHost(async ({ cwd, agent, env, cli }) => {
      installPlain(agent);
      const project = join(cwd, '.pi');
      mkdirSync(project);
      const settings = join(project, 'settings.json');
      const mcp = join(project, 'mcp.json');
      const original = { quietStartup: true, extensions: ['-builtin:llama.cpp'] };
      writeFileSync(settings, JSON.stringify(original));
      const global = JSON.stringify({ packages: ['./cad-kit'] });
      writeFileSync(join(agent, 'settings.json'), global);
      const globalMcp = JSON.stringify({ mcpServers: { sample: { url: server.url, exposure: 'direct', headers: { Test: 'private' } } } });
      writeFileSync(join(agent, 'mcp.json'), globalMcp);
      mkdirSync(join(agent, 'cad-kit/pi/skills/part'), { recursive: true });
      writeFileSync(join(agent, 'cad-kit/package.json'), JSON.stringify({ pi: { skills: ['./pi/skills'] } }));
      writeFileSync(join(agent, 'cad-kit/pi/skills/part/SKILL.md'), '---\nname: part\ndescription: make a part\n---\nbody');
      const menu = (answers: Answer[]) => drive(cwd, env, answers, true, cli, undefined, false, true);
      const toggle = ['Packages', 'cad-kit', 'Back', 'MCP Servers', 'sample'];
      const before = await menu([...toggle, 'Save for project', false, 'Cancel']);
      expect(before.commands).toContain('skill:part');
      expect(existsSync(mcp)).toBe(false);
      expect(readFileSync(settings, 'utf8')).toBe(JSON.stringify(original));
      await menu([...toggle, 'Apply (2)']);
      expect(existsSync(mcp)).toBe(false);
      expect(readFileSync(settings, 'utf8')).toBe(JSON.stringify(original));
      const saved = await menu([...toggle, 'Save for project', true]);
      expect(saved.text).toContain('Saved');
      expect(saved.text).toContain('.pi/settings.json');
      expect(saved.text).toContain('.pi/mcp.json');
      expect(JSON.parse(readFileSync(mcp, 'utf8'))).toEqual({ mcpServers: { sample: { enabled: false } } });
      expect(JSON.parse(readFileSync(settings, 'utf8')).packages).toHaveLength(1);
      const connections = server.counts.connect;
      expect(connections).toBeGreaterThan(0);
      const after = await menu([...toggle, 'Save for project', true]);
      expect(after.commands).not.toContain('skill:part');
      expect(server.counts.connect).toBe(connections);
      expect(JSON.parse(readFileSync(settings, 'utf8'))).toEqual(original);
      const restored = await menu(['Cancel']);
      expect(restored.commands).toContain('skill:part');
      expect(server.counts.connect).toBeGreaterThan(connections);
      expect(readFileSync(join(agent, 'settings.json'), 'utf8')).toBe(global);
      expect(readFileSync(join(agent, 'mcp.json'), 'utf8')).toBe(globalMcp);
    });
  } finally {
    await server.close();
  }
}, 120_000);

test('ordinary Pi saves grouped choices privately and restores them only in the same worktree', async () => {
  const server = mcpServer();
  try {
    await withHost(async ({ cwd, root, agent, env, wire, cli }) => {
      installPlain(agent);
      mkdirSync(join(cwd, '.git'));
      const nested = join(cwd, 'nested');
      mkdirSync(nested);
      const other = join(root, 'other');
      mkdirSync(other);
      const settings = JSON.stringify({ packages: ['./extra'] });
      writeFileSync(join(agent, 'settings.json'), settings);
      writeFileSync(join(agent, 'mcp.json'), JSON.stringify({ mcpServers: {
        sample: { url: server.url, exposure: 'direct' },
      } }));
      for (const [base, name] of [[agent, 'alpha'], [join(agent, 'extra'), 'bravo']]) {
        mkdirSync(join(base, 'skills', name), { recursive: true });
        mkdirSync(join(base, 'prompts'), { recursive: true });
        writeFileSync(join(base, 'skills', name, 'SKILL.md'), `---\nname: ${name}\ndescription: select ${name}\n---\nbody`);
        writeFileSync(join(base, 'prompts', `${name}.md`), `template ${name}`);
      }
      const result = await drive(nested, env, ['Skills', 'alpha', 'Back', 'Packages', 'extra', 'Back',
        'MCP Servers', 'sample', 'Back', 'Tools', 'write · active', 'Back', 'Prompts', 'Disable all',
        'Save for project', true], true, cli);
      expect(result.text).toContain('Saved');
      expect(result.text).toContain('Prompts (2)');
      const check = (index: number, enabled: boolean) => {
        const request = JSON.stringify(wire.requests[index]);
        for (const needle of ['select alpha', 'select bravo', '"name":"write"', 'mcp__sample__pulse']) {
          expect(request.includes(needle), needle).toBe(enabled);
        }
      };
      check(0, true);
      await drive(cwd, env, ['Prompts', 'Cancel'], true, cli);
      check(2, false);
      check(3, false);
      for (const input of ['/alpha details', '/skill:bravo']) {
        const blocked = await drive(cwd, env, [], false, cli, input);
        expect(blocked.text).toContain('disabled in /context');
      }
      expect(wire.requests.length).toBe(4);
      await drive(other, env, ['Refresh', 'Cancel'], true, cli);
      check(4, true);
      expect(readFileSync(join(agent, 'settings.json'), 'utf8')).toBe(settings);
      expect(existsSync(join(cwd, '.pi'))).toBe(false);
      expect(server.counts.call).toBe(0);
    });
  } finally {
    await server.close();
  }
}, 160_000);

test('ordinary Pi filters extension tools and nested MCP calls without changing startup', async () => {
  const server = mcpServer();
  try {
    await withHost(async ({ cwd, agent, env, wire, cli, run }) => {
      installPlain(agent);
      copyFileSync(join(import.meta.dir, '../fixtures/probe-extension.ts'), join(agent, 'extensions/probe.ts'));
      writeFileSync(join(agent, 'mcp.json'), JSON.stringify({ mcpServers: {
        sample: { url: server.url, exposure: 'codemode' },
      } }));
      const invokeAndCheckAllowed = async () => {
        wire.replies.push([{ name: 'codemode', args: { code: 'return await tools.mcp__sample__pulse({})' } }]);
        await run([cli, '--no-session', '--no-approve', '--model', 'offline/probe', '-p', 'test']);
        return JSON.stringify(wire.requests.at(-1)?.tools)?.includes('"name":"allowed"');
      };
      expect(await invokeAndCheckAllowed()).toBe(true);
      expect(server.counts.call).toBe(1);
      await drive(cwd, env, ['Extensions', 'probe.ts', 'Back', 'MCP Servers', 'Disable all', 'Save for project', true], false, cli);
      expect(await invokeAndCheckAllowed()).toBe(false);
      expect(server.counts.call).toBe(1);
      expect(server.counts.connect).toBeGreaterThan(1);
      await drive(cwd, env, ['Settings', 'Reset to Pi defaults', 'Save for project', true], false, cli);
      expect(await invokeAndCheckAllowed()).toBe(true);
      expect(server.counts.call).toBe(2);
    });
  } finally {
    await server.close();
  }
}, 120_000);

test('trim drafts list exact targets and never apply invalid or cancelled proposals', async () => {
  await withHost(async ({ cwd, agent, env, wire, cli }) => {
    installPlain(agent);
    mkdirSync(join(agent, 'skills/sample'), { recursive: true });
    writeFileSync(join(agent, 'skills/sample/SKILL.md'), '---\nname: sample\ndescription: inspect sample data\n---\ntest');
    const input = '/context trim tool:write skill:sample';
    const cancelled = await drive(cwd, env, ['Cancel'], true, cli, input);
    expect(cancelled.text).toContain('tool:write');
    expect(cancelled.text).toContain('skill:sample');
    expect(comparePrefix(wire.requests[0], wire.requests[1])).toBeNull();
    const invalid = await drive(cwd, env, [], false, cli, `${input} tool:missing`);
    expect(invalid.text).toContain('Nothing changed');
    await drive(cwd, env, ['Continue', 'Apply (2)'], true, cli, input);
    expect(JSON.stringify(wire.requests[3]).includes('inspect sample data')).toBe(false);
    expect(JSON.stringify(wire.requests[3].tools).includes('"name":"write"')).toBe(false);
    expect(preferences(agent, cwd).saved.size).toBe(0);
  });
}, 90_000);

test('compaction model is independent of chat and respects cancel, apply, save and reset', async () => {
  await withHost(async ({ cwd, agent, env, wire, cli }) => {
    installPlain(agent);
    writeFileSync(join(agent, 'settings.json'), JSON.stringify({ compaction: { keepRecentTokens: 0 } }));
    const picker = ['Compaction model', 'offline/summary'];
    const check = async (answers: Answer[], model: string) => {
      wire.requests.length = 0;
      const result = await drive(cwd, env, answers, true, cli, undefined, true);
      expect(result.text).toContain('Compacted');
      expect(result.text).toContain('Kept boundary');
      expect(wire.requests.map(r => r.model)).toEqual(['probe', model, 'probe']);
      expect(JSON.stringify(wire.requests[1].input).includes('Preserve the checklist')).toBe(true);
    };
    await check([...picker, 'Cancel'], 'probe');
    await check([...picker, 'Apply (1)'], 'summary');
    await check(['Cancel'], 'probe');
    await check([...picker, 'Save for project', true], 'summary');
    await check(['Cancel'], 'summary');
    await check(['Compaction model', 'Follow chat', 'Save for project', true], 'probe');
    wire.check();
  });
}, 120_000);

test('automatic compaction follows the saved choice without changing chat', async () => {
  await withHost(async ({ cwd, agent, env, wire, cli }) => {
    installPlain(agent);
    writeFileSync(join(agent, 'settings.json'), JSON.stringify({
      compaction: { enabled: true, keepRecentTokens: 0, reserveTokens: 999999 },
    }));
    await drive(cwd, env, ['Compaction model', 'offline/summary', 'Save for project', true], false, cli);
    await drive(cwd, env, ['Cancel'], true, cli);
    // A split turn can require separate history and turn-prefix summaries.
    expect(wire.requests.filter(r => r.tools).map(r => r.model)).toEqual(['probe', 'probe']);
    const summaries = wire.requests.filter(r => !r.tools);
    expect(summaries.length).toBeGreaterThan(0);
    expect(summaries.every(r => r.model === 'summary')).toBe(true);
    wire.check();
  });
}, 60_000);

test('missing or failing compaction models do not trigger a second provider request', async () => {
  await withHost(async ({ cwd, agent, env, wire, cli }) => {
    installPlain(agent);
    writeFileSync(join(agent, 'settings.json'), JSON.stringify({ compaction: { keepRecentTokens: 0 } }));
    const store = preferences(agent, cwd);
    store.save(store.saved, 'offline/missing');
    const missing = await drive(cwd, env, ['Cancel'], true, cli, undefined, true);
    expect(missing.text).toContain('Compaction model unavailable');
    expect(missing.text).toContain('Compaction failed');
    expect(wire.requests.map(r => r.model)).toEqual(['probe', 'probe']);
    wire.requests.length = 0;
    wire.rejectModel('summary');
    const failed = await drive(cwd, env, ['Compaction model', 'offline/summary', 'Apply (1)'], true, cli, undefined, true);
    expect(failed.text).toContain('Compaction failed with offline/summary');
    expect(wire.requests.map(r => r.model)).toEqual(['probe', 'summary', 'probe']);
    wire.check();
  });
}, 60_000);

test('unreadable preferences require a model choice before compaction', async () => {
  await withHost(async ({ cwd, agent, env, wire, cli }) => {
    installPlain(agent);
    writeFileSync(join(agent, 'settings.json'), JSON.stringify({ compaction: { keepRecentTokens: 0 } }));
    const store = preferences(agent, cwd);
    store.save(store.saved);
    writeFileSync(join(agent, 'pi-context', `${key(store.root)}.json`), '{');
    const result = await drive(cwd, env, ['Cancel'], true, cli, undefined, true);
    expect(result.text).toContain('Compaction failed');
    expect(wire.requests.map(r => r.model)).toEqual(['probe', 'probe']);
    wire.check();
  });
}, 60_000);

test('Pi advertises the trim skill and expands it only on request', async () => {
  await withHost(async ({ agent, cli, run, wire }) => {
    const dir = join(agent, 'skills/trim-context');
    mkdirSync(dir, { recursive: true });
    copyFileSync(resolve(import.meta.dir, '../../.pi/skills/trim-context/SKILL.md'), join(dir, 'SKILL.md'));
    const args = [cli, '--no-session', '--model', 'offline/probe', '--no-approve', '-p'];
    await run([...args, 'hello']);
    await run([...args, '/skill:trim-context review only']);
    const [baseline, expanded] = wire.requests.map(r => JSON.stringify(r.input));
    expect(baseline.includes('trim-context')).toBe(true);
    expect(baseline.includes('/context trim')).toBe(false);
    expect(expanded.includes('/context trim')).toBe(true);
    expect(expanded.includes('review only')).toBe(true);
  });
}, 60_000);
