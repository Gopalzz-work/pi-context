import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mcpServer } from '../fixtures/mcp-server.ts';
import { withHost } from '../fixtures/pi-host.ts';
import { instructions } from '../fixtures/replay.ts';

const tool = 'mcp__sample__pulse';
const summary = 'pulse: Count one pulse. For details call api("sample").';
const direct = { name: tool, args: {} };
const nested = { name: 'codemode', args: { code: 'return await tools.mcp__sample__pulse({})' } };
const search = { name: 'tool_search', args: { query: 'pulse' } };

for (const mode of ['disabled', 'direct', 'deferred', 'codemode', 'compact']) {
  test(`in-memory MCP selection: ${mode}`, async () => {
    const server = mcpServer();
    try {
      await withHost(async ({ agent, cwd, wire, run }) => {
        const dir = join(agent, 'skills', 'synthetic');
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'SKILL.md'), '---\nname: synthetic\ndescription: Synthetic hint\n---\nPrivate skill body\n');
        const driver = join(import.meta.dir, '../fixtures/modes.mjs');
        // No model interaction at all. If Pi connects here, exposure is not lazy startup.
        await run([driver, mode, server.url, 'inventory']);
        const enabled = mode !== 'disabled';
        expect(wire.requests.length).toBe(0);
        expect(server.counts.connect).toBe(enabled ? 1 : 0);
        expect(server.counts.list).toBe(enabled ? 1 : 0);
        expect(server.counts.call).toBe(0);
        if (mode === 'disabled') wire.replies.push([direct], [search], [nested]);
        if (mode === 'direct') wire.replies.push([direct]);
        if (mode === 'deferred') wire.replies.push([search], [direct]);
        if (mode === 'codemode' || mode === 'compact') {
          wire.replies.push([{ name: 'codemode', args: { code: 'return await api("sample")' } }], [nested]);
        }
        await run([driver, mode, server.url, 'call']);
        const [initial, discovered] = wire.requests;
        const system = JSON.stringify(instructions(initial));
        expect(system.includes('Synthetic hint')).toBe(true);
        expect(system.includes('Private skill body')).toBe(false);
        expect(system.includes('pulse: Count one pulse.')).toBe(mode === 'compact');
        if (mode === 'compact') expect(system.includes(JSON.stringify(summary).slice(1, -1))).toBe(true);
        expect(JSON.stringify(initial.tools).includes('amplitude')).toBe(mode === 'direct');
        expect(system.includes('amplitude')).toBe(false);
        if (mode === 'deferred' || !enabled) {
          expect(JSON.stringify(initial.tools).includes(tool)).toBe(false);
          expect(JSON.stringify(discovered.tools).includes('amplitude')).toBe(enabled);
        }
        if (mode === 'compact' || mode === 'codemode') {
          expect(JSON.stringify(discovered.input).includes('amplitude')).toBe(true);
        }
        expect(server.counts.call).toBe(enabled ? 1 : 0);
        expect(server.counts.connect).toBe(enabled ? 2 : 0);
        if (!enabled) expect(server.counts.requests).toBe(0);
        expect(existsSync(join(agent, 'mcp.json'))).toBe(false);
        expect(existsSync(join(cwd, '.pi', 'mcp.json'))).toBe(false);
      });
    } finally {
      await server.close();
    }
  }, 45_000);
}
