import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { recordMcp } from '../../extension/bindings.mjs';
const { createMcpExtension, createAgentSession, DefaultResourceLoader, SessionManager } =
  await import(process.env.PROBE_SDK);
const entry = { scope: 'global', name: 'one-two', source: 'fixture', config: { url: process.argv[2], exposure: 'direct' } };
const mcp = createMcpExtension({ loadConfig: () => ({ errors: [], servers: [entry] }) });
const measured = Object.create(null);
let active;
function observe(pi) {
  active = () => new Set(pi.getAllTools().map(t => t.name));
  return mcp(recordMcp(pi, [entry], measured));
}
const resourceLoader = new DefaultResourceLoader({
  cwd: process.cwd(), agentDir: process.env.PI_CODING_AGENT_DIR, extensionFactories: [observe],
});
await resourceLoader.reload();
const { session } = await createAgentSession({ resourceLoader, sessionManager: SessionManager.inMemory() });
try {
  await session.bindExtensions({});
  for (let i = 0; i < 200; i++) {
    const names = Object.values(measured['server:global:one-two'] ?? {});
    if (names.length === 4 && names.every(name => active().has(name))) {
      writeFileSync('bindings.json', JSON.stringify(measured));
      break;
    }
    await delay(10);
  }
} finally {
  session.dispose();
}
