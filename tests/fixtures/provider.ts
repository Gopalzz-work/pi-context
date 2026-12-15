import { serve } from 'bun';
import type { RequestSections } from './replay.ts';

export interface Invocation {
  name: string;
  args: Record<string, unknown>;
}

function isRequest(value: unknown): value is RequestSections {
  return typeof value === 'object' && value !== null &&
    'tools' in value && Array.isArray(value.tools) && 'input' in value && Array.isArray(value.input) &&
    (!('instructions' in value) || typeof value.instructions === 'string') &&
    (!('prompt_cache_key' in value) || typeof value.prompt_cache_key === 'string');
}

function events(turn: number, calls: Invocation[]) {
  const output = calls.length ? calls.map(({ name, args }, index) => ({
    type: 'function_call', id: `fc_${turn}_${index}`, call_id: `call_${turn}_${index}`,
    status: 'completed', name, arguments: JSON.stringify(args),
  })) : [{
    type: 'message', id: `msg_${turn}`, role: 'assistant', status: 'completed',
    content: [{ type: 'output_text', text: 'done', annotations: [] }],
  }];
  const response = { id: `resp_${turn}`, model: 'probe', object: 'response' };
  return [
    { type: 'response.created', response: { ...response, status: 'in_progress', output: [] } },
    ...output.map((item, output_index) => ({ type: 'response.output_item.done', output_index, item })),
    { type: 'response.completed', response: { ...response, status: 'completed', output,
      usage: { input_tokens: 10, input_tokens_details: { cached_tokens: 0 }, output_tokens: 2, total_tokens: 12 } } },
  ].map((event, sequence_number) => `event: ${event.type}\ndata: ${JSON.stringify({ ...event, sequence_number })}\n\n`).join('');
}

export function provider() {
  const requests: RequestSections[] = [];
  const replies: Invocation[][] = [];
  let invalid = false;
  let beforeReply: (() => Promise<void>) | undefined;
  const server = serve({
    hostname: '127.0.0.1', port: 0,
    async fetch(request) {
      const raw = await request.text();
      const value: unknown = JSON.parse(raw);
      // Refuse to compare re-encoded sections if encoding would change even one byte.
      if (!isRequest(value) || JSON.stringify(value) !== raw) {
        invalid = true;
        return new Response(null, { status: 400 });
      }
      const turn = requests.push(value);
      if (beforeReply) await beforeReply();
      return new Response(events(turn, replies.shift() ?? []), {
        headers: { 'Content-Type': 'text/event-stream', Connection: 'close' },
      });
    },
  });
  return {
    url: `http://127.0.0.1:${server.port}/v1`, requests, replies,
    onFirstReply(callback: () => Promise<void>) {
      beforeReply = async () => {
        beforeReply = undefined;
        await callback();
      };
    },
    check() { if (invalid || replies.length) throw Error('Invalid wire encoding or missing requests'); },
    close: () => server.stop(true),
  };
}
