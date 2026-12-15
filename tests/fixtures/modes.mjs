import { setTimeout as delay } from 'node:timers/promises';

const {
  createAgentSession, ModelRuntime, SessionManager, DefaultResourceLoader,
  createToolSearchExtension, createCodemodeExtension, createMcpExtension,
} = await import(process.env.PROBE_SDK);
const [, , mode, url, action] = process.argv;
const enabled = mode !== 'disabled';
const exposure = mode === 'compact' ? 'codemode' : enabled ? mode : 'direct';
const mcp = createMcpExtension({
  loadConfig: () => ({
    errors: [], servers: [{ name: 'sample', source: 'fixture', scope: 'extension', config: { enabled, exposure, url } }],
  }),
});
let inventory;
function observer(pi) {
  inventory = () => pi.getAllTools();
  if (mode === 'compact') {
    pi.on('before_agent_start', event => {
      event.systemPromptOptions.sections.summary = 'pulse: Count one pulse. For details call api("sample").';
    });
  }
}
const resourceLoader = new DefaultResourceLoader({
  cwd: process.cwd(), agentDir: process.env.PI_CODING_AGENT_DIR,
  extensionFactories: [createCodemodeExtension(), createToolSearchExtension(), mcp, observer],
});
await resourceLoader.reload();
const modelRuntime = await ModelRuntime.create();
const model = modelRuntime.getModel('offline', 'probe');
if (!model) throw Error('Missing offline model');
const { session } = await createAgentSession({
  modelRuntime, model, resourceLoader, sessionManager: SessionManager.inMemory(),
  tools: ['+codemode', '+tool_search'],
});
try {
  await session.bindExtensions({});
  if (action === 'inventory') {
    // Only inspect registered metadata. Do not send a prompt or request activation.
    for (let n = 0; n < 200; n++) {
      if (inventory().some(tool => tool.name === 'mcp__sample__pulse')) break;
      await delay(10);
    }
  } else {
    await session.prompt('exercise selection');
    if (session.getLastAssistantText() !== 'done') throw Error('No final answer');
  }
} finally {
  session.dispose();
}
