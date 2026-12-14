const {
  createAgentSession, ModelRuntime, SessionManager, SettingsManager, DefaultResourceLoader,
  createToolSearchExtension, createCodemodeExtension,
} = await import(process.env.PROBE_SDK);
const [, , probe, file, phase, restriction] = process.argv;
const settingsManager = SettingsManager.create(process.cwd());
const resourceLoader = new DefaultResourceLoader({
  cwd: process.cwd(), agentDir: process.env.PI_CODING_AGENT_DIR, settingsManager,
  additionalExtensionPaths: [probe],
  extensionFactories: [createCodemodeExtension({ mode: 'on' }), createToolSearchExtension()],
});
await resourceLoader.reload();
const modelRuntime = await ModelRuntime.create();
const model = modelRuntime.getModel('offline', 'probe');
if (!model) throw Error('Missing offline model');
const { session } = await createAgentSession({
  modelRuntime, model, resourceLoader, settingsManager, sessionManager: SessionManager.open(file),
  tools: ['+codemode', '+tool_search'],
  excludeTools: restriction === 'deny' ? ['blocked', 'lookup'] : [],
});
try {
  await session.bindExtensions({});
  if (phase === 'reload') await session.reload();
  await session.prompt(phase);
  if (session.getLastAssistantText() !== 'done') throw Error('No final answer');
} finally {
  session.dispose();
}
