// Node loads the installed SDK, not Bun's implementation of Node internals.
const { createAgentSession, ModelRuntime, SessionManager, DefaultResourceLoader } =
  await import(process.env.PROBE_SDK);
const [, , file, phase, bridge] = process.argv;
const sessionManager = SessionManager.open(file);
if (phase === 'branch') {
  const answer = sessionManager.getEntries().find(entry =>
    entry.type === 'message' && entry.message.role === 'assistant' && entry.message.stopReason === 'stop');
  if (!answer) throw Error('Missing branch point');
  sessionManager.branch(answer.id);
}
const modelRuntime = await ModelRuntime.create();
const model = modelRuntime.getModel('offline', 'probe');
if (!model) throw Error('Synthetic provider not configured');
const resourceLoader = new DefaultResourceLoader({
  cwd: process.cwd(), agentDir: process.env.PI_CODING_AGENT_DIR,
  additionalExtensionPaths: bridge ? [bridge] : [],
});
await resourceLoader.reload();
const { session } = await createAgentSession({
  modelRuntime, model, resourceLoader, sessionManager, thinkingLevel: 'off',
});
try {
  await session.bindExtensions({});
  await session.prompt(`${phase} turn`);
  if (phase === 'save' || phase === 'refresh') await session.prompt('next turn');
  if (session.getLastAssistantText() !== 'done') throw Error('No final answer');
} finally {
  session.dispose();
}
