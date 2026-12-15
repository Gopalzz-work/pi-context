import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { exposure, presentation } from './exposure.mjs';
import { recordMcp } from './bindings.mjs';

// Only Pi's child reads transport/auth settings. They never enter the C plan.
function nativeEntries(dir, scope, entries, policy) {
  const source = join(dir, 'mcp.json');
  if (!existsSync(source)) return;
  const native = JSON.parse(readFileSync(source, 'utf8').replace(/^\uFEFF/, ''));
  if (typeof native.autoEnableCodemode === 'boolean') policy.autoEnableCodemode = native.autoEnableCodemode;
  for (const [name, config] of Object.entries(native.mcpServers ?? {})) {
    if (scope === 'project' && !('command' in config || 'url' in config)) {
      const base = entries.get(name);
      if (!base || Object.keys(config).some(key => !['enabled', 'exposure', 'toolExposure'].includes(key))) {
        throw new Error('Invalid project MCP override.');
      }
      base.config = { ...base.config, ...config };
    } else {
      if (scope === 'project' && config.auth) throw new Error('Project authentication is not supported.');
      if ((typeof config.url === 'string') === (typeof config.command === 'string')) throw new Error('Invalid MCP transport.');
      entries.set(name, { name, scope, source, config });
    }
  }
}

// Use Pi's public registration API in an isolated loader. No sessions or
// transports are created. The live registry never receives validation entries.
async function validate(sdk, entries) {
  let registry;
  const loader = new sdk.DefaultResourceLoader({
    cwd: process.cwd(), agentDir: sdk.getAgentDir(),
    settingsManager: sdk.SettingsManager.inMemory({}, { projectTrusted: false }),
    noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
    extensionFactories: [pi => {
      registry = pi;
      for (const { name, config } of entries.values()) pi.registerMcpServer(name, config);
    }],
  });
  await loader.reload();
  if (!registry || loader.getExtensions().errors.length) throw new Error('Invalid server.');
  const values = registry.getMcpServers();
  if (values.length !== entries.size) throw new Error('Incomplete server registry.');
  for (const { name, config } of values) entries.get(name).config = config;
}

function selectServer(entry, plan, tools) {
  const id = `server:${entry.scope}:${entry.name}`;
  const row = plan.resources.find(item => item.id === id);
  if (!row || row.effective !== 'enabled') return;
  const mode = exposure(row.exposure, entry.config.exposure);
  const toolExposure = Object.assign(Object.create(null), entry.config.toolExposure);
  if (row.exposure !== 'inherit') {
    for (const key of Object.keys(toolExposure)) {
      if (toolExposure[key] !== 'hidden') toolExposure[key] = mode;
    }
  }
  if (plan.defaults.tool === 'disabled') {
    for (const key of Object.keys(toolExposure)) toolExposure[key] = 'hidden';
    toolExposure['*'] = 'hidden';
  }
  for (const [original, item] of tools.owners.get(id) ?? []) {
    if (item.state === 'disabled') toolExposure[original] = 'hidden';
    else if (item.exposure !== 'inherit' && (plan.defaults.tool !== 'disabled' || item.state === 'enabled')) {
      toolExposure[original] = exposure(item.exposure, mode);
    } else if (item.state === 'enabled' && plan.defaults.tool === 'disabled') {
      toolExposure[original] = entry.config.toolExposure?.[original] ?? mode ?? 'codemode';
    }
  }
  return { ...entry, config: { ...entry.config, enabled: true, exposure: mode, toolExposure } };
}

async function prepare(sdk, plan, tools, ctx, policy) {
  const entries = new Map();
  try {
    nativeEntries(sdk.getAgentDir(), 'global', entries, policy);
    if (plan.trusted && ctx.isProjectTrusted()) nativeEntries(join(ctx.cwd, '.pi'), 'project', entries, policy);
    if (entries.size) await validate(sdk, entries);
    return [...entries.values()].map(entry => selectServer(entry, plan, tools)).filter(Boolean);
  } catch {
    process.stderr.write('Cannot validate native MCP settings. Check mcp.json.\n');
    process.exit(2);
  }
}

export function managedMcp(sdk, plan, bindings, tools, stop) {
  const display = presentation(plan, tools, stop);
  return {
    name: 'mcp', builtin: true,
    factory(pi) {
      const servers = [];
      const policy = {};
      const loadConfig = () => ({ servers: servers.slice(), errors: [], ...policy });
      // Extension registrations are not trusted substitutes for configured servers.
      const api = new Proxy(pi, {
        get(target, key) {
          if (key === 'registerPendingNamespace') return (namespace, ready) => {
            display.pending(ready);
            return target.registerPendingNamespace(namespace, ready);
          };
          if (key === 'on') return (event, handler) => {
            if (event === 'before_agent_start') return target.on(event, async (input, ctx) => {
              const result = await handler(input, ctx);
              display.append(input, target, servers);
              return result;
            });
            if (event !== 'session_start') return target.on(event, handler);
            return target.on(event, async (start, ctx) => {
              const selected = await prepare(sdk, plan, tools, ctx, policy);
              display.check(target, policy);
              servers.splice(0, servers.length, ...selected);
              const result = await handler(start, ctx);
              await display.settle();
              return result;
            });
          };
          if (key === 'getMcpServers') return () => [];
          if (key === 'registerCommand') return () => {};
          return Reflect.get(target, key);
        },
      });
      return sdk.createMcpExtension({ loadConfig, updateConfig() { throw new Error('Use /context.'); } })(
        recordMcp(api, servers, bindings, display.register),
      );
    },
  };
}
