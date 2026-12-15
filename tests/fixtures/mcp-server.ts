import { serve } from 'bun';

export function mcpServer(names = ['pulse']) {
  const calls: string[] = [];
  const counts = { requests: 0, connect: 0, list: 0, call: 0 };
  const server = serve({
    hostname: '127.0.0.1', port: 0,
    async fetch(request) {
      counts.requests++;
      if (request.method !== 'POST') return new Response(null, { status: 405 });
      const { method, id, params } = await request.json();
      if (id === undefined) return new Response(null, { status: 202 });
      function reply(result: unknown) { return Response.json({ jsonrpc: '2.0', id, result }); }
      switch (method) {
        case 'initialize':
          counts.connect++;
          return reply({
            protocolVersion: params.protocolVersion, capabilities: { tools: {} },
            serverInfo: { name: 'fixture', version: '1' },
          });
        case 'tools/list':
          counts.list++;
          return reply({ tools: names.map(name => ({
            name, description: 'Count one pulse',
            inputSchema: { type: 'object', properties: { amplitude: { type: 'number' } } },
          })) });
        case 'tools/call':
          counts.call++;
          calls.push(params.name);
          return reply({ content: [{ type: 'text', text: 'counted' }] });
        default:
          return Response.json({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Unknown method' } });
      }
    },
  });
  return { counts, calls, url: `http://127.0.0.1:${server.port}/mcp`, close: () => server.stop(true) };
}
