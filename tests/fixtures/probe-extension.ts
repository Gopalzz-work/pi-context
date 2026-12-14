import { appendFileSync } from 'node:fs';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

appendFileSync('counts', 'start\n');

export default function probe(pi: ExtensionAPI) {
  for (const name of ['blocked', 'allowed', 'lookup']) {
    pi.registerTool({
      name, label: name, exposure: name === 'lookup' ? 'deferred' : 'direct', description: `Record ${name}`,
      parameters: { type: 'object', properties: {} },
      async execute() {
        appendFileSync('counts', `${name}\n`);
        return { content: [{ type: 'text', text: 'recorded' }], details: {} };
      },
    });
  }
}
