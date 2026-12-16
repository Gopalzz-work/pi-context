import { expect, test } from 'bun:test';
import { withHost } from '../fixtures/pi-host.ts';
import { comparePrefix, instructions, type RequestSections } from '../fixtures/replay.ts';

const declaration = { type: 'function', name: 'read', description: 'Écho', parameters: { type: 'object' } };
const call = { type: 'function_call', namespace: 'sample', status: 'completed', call_id: 'c1' };
const reference = {
  instructions: 'test',
  tools: [declaration, { ...declaration, name: 'write' }],
  input: [{ type: 'tool_search_output', tools: [declaration] }, call],
  prompt_cache_key: 'fixed',
};

test('prefix boundary comes from the earlier request, not from a truncated candidate', () => {
  const check = (change: Partial<RequestSections>) => comparePrefix(reference, { ...reference, ...change });
  expect(check({ input: [...reference.input, { role: 'user' }] })).toBeNull();
  expect(check({ instructions: 'test!' })).toEqual({ section: 'instructions', offset: 5 });
  expect(check({ tools: [...reference.tools].reverse() })?.section).toBe('tools');
  const edited = { ...declaration, description: 'Écho!' };
  expect(check({ tools: [edited, reference.tools[1]] })).toEqual({
    section: 'tools', offset: Buffer.byteLength('[{"type":"function","name":"read","description":"Écho'),
  });
  expect(check({ tools: [{ ...declaration, parameters: {} }, reference.tools[1]] })?.section).toBe('tools');
  expect(check({ input: [call] })?.section).toBe('input');
  expect(check({ input: [reference.input[0], { ...call, namespace: 'other' }] })?.section).toBe('input');
  expect(check({ input: [reference.input[0], { ...call, status: undefined }] })?.section).toBe('input');
  expect(check({ prompt_cache_key: 'different' })?.section).toBe('prompt_cache_key');
});

test('native Pi and the extension replay the same history after reconnect, resume and branch', async () => {
  await withHost(async host => {
    const run = async (name: string, extension: boolean) => {
      const requests = await host.replay(name, extension);
      expect(requests.length).toBe(4);
      const [first, result, resumed, branch] = requests;
      expect(Boolean(instructions(first))).toBe(true);
      expect(first.tools?.length).toBeGreaterThan(1);
      expect(Boolean(first.prompt_cache_key)).toBe(true);
      expect(JSON.stringify(result.input).includes('synthetic reply')).toBe(true);
      expect(comparePrefix(first, result)).toBeNull();
      expect(comparePrefix(result, resumed)).toBeNull();
      expect(comparePrefix(result, branch)).toBeNull();
      expect(JSON.stringify(branch.input).includes('branch turn')).toBe(true);
      expect(JSON.stringify(branch.input).includes('second turn')).toBe(false);
      return requests;
    };
    const native = await run('native', false);
    for (const candidate of [await run('repeat', false), await run('extension', true)]) {
      native.forEach((request, i) => {
        expect(comparePrefix(request, candidate[i])).toBeNull();
        expect(candidate[i].input.length).toBe(request.input.length);
      });
    }
  });
}, 120_000);
