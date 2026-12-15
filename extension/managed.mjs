// One Node process per managed launch. These hooks affect this SDK instance only.
import { exposeSession, sessionGuard, guardDirectory, pathKey } from './session.mjs';
import { selectedTools } from './tools.mjs';
import { managedMcp } from './mcp.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [, , sdkPath, launcher, ...args] = process.argv;
const bridge = fileURLToPath(new URL('./index.ts', import.meta.url));

function stop(message) {
  process.stderr.write(`pi-context: ${message}\n`);
  process.exit(2);
}

function readPlan(...trust) {
  const result = spawnSync(launcher, ['internal-plan', ...trust], { encoding: 'utf8', maxBuffer: 16 << 20, timeout: 30000 });
  if (result.status !== 0 || result.error) stop('Cannot confirm project choices. Run doctor.');
  try {
    return JSON.parse(result.stdout);
  } catch {
    stop('Invalid selection data. Check the launcher build.');
  }
}

function checkArguments(sdk) {
  const parsed = sdk.parseArgs(args);
  const conflict = parsed.extensions || parsed.skills || parsed.themes || parsed.promptTemplates ||
    parsed.noExtensions || parsed.noSkills || parsed.noThemes || parsed.noPromptTemplates ||
    parsed.noMcp || parsed.useTheme || parsed.tools || parsed.excludeTools || parsed.noTools ||
    parsed.noBuiltinTools || parsed.projectTrustOverride === true || parsed.unknownFlags.size;
  if (conflict || args.some(arg => arg === '--agent-dir' || arg.startsWith('--agent-dir='))) {
    stop('Conflicting resource or trust flags. Review the saved selection.');
  }
  if (['install', 'remove', 'update', 'config', 'list', 'auth'].includes(args[0])) {
    stop('Package and account management are not managed launches.');
  }
  return parsed;
}

// Pi resolves native entries in trust order before it imports any of them.
// Filter its existing entries, never promote a project path to a CLI extension.
function enforceFiles(sdk, plan, tools) {
  const allowed = new Map();
  const builtins = new Map();
  function index() {
    allowed.clear();
    builtins.clear();
    for (const item of plan.resources) {
      if (item.kind === 'extension' && item.source === 'builtin') builtins.set(`builtin:${item.name}`, item);
      if (!item.path || item.kind === 'package') continue;
      const path = pathKey(item.path);
      if (allowed.has(path) && allowed.get(path).id !== item.id) stop('Conflicting identities for one resource path.');
      allowed.set(path, item);
    }
  }
  index();
  const loader = sdk.DefaultResourceLoader.prototype;
  const reload = loader.reload;
  let decided = false;
  loader.reload = function (options) {
    if (!options?.resolveProjectTrust) return reload.call(this, options);
    return reload.call(this, { ...options, resolveProjectTrust: async context => {
      const trusted = await options.resolveProjectTrust(context);
      if (!decided && trusted !== plan.trusted) {
        const next = readPlan(trusted ? 'trusted' : 'untrusted');
        Object.assign(plan, next);
        index();
        tools.refresh();
      } else if (decided && trusted !== plan.trusted) {
        stop('Project trust changed. Start a new managed session.');
      }
      decided = true;
      return trusted;
    } });
  };
  const extend = loader.extendResources;
  loader.extendResources = function (paths) {
    const filtered = {};
    for (const kind of ['skill', 'prompt', 'theme']) {
      const field = `${kind}Paths`;
      filtered[field] = (paths[field] ?? []).filter(entry => {
        const item = allowed.get(pathKey(entry.path));
        return item?.kind === kind && item.effective === 'enabled';
      });
    }
    return extend.call(this, filtered);
  };
  const proto = sdk.DefaultPackageManager.prototype;
  const native = proto.resolve;
  if (typeof native !== 'function') stop('Unsupported package resolver.');
  proto.resolve = async function () {
    const files = await native.call(this, async () => 'skip');
    for (const kind of ['extension', 'skill', 'prompt', 'theme']) {
      const list = files[`${kind}s`];
      if (!Array.isArray(list)) stop('Unsupported Pi resource inventory.');
      for (const entry of list) {
        const item = kind === 'extension' && entry.path.startsWith('builtin:')
          ? builtins.get(entry.path) : allowed.get(pathKey(entry.path));
        entry.enabled = item?.kind === kind && item.effective === 'enabled' &&
          (entry.enabled || ['personal', 'personal default', 'shared', 'shared default'].includes(item.layer));
      }
    }
    return files;
  };
}

process.env.PI_OFFLINE = '1';
const sdk = await import(pathToFileURL(sdkPath).href);
if (sdk.VERSION !== '1.10.0') stop('Unsupported Pi version. Use Pi 1.10.0.');
guardDirectory(sdk);
const parsed = checkArguments(sdk);
const plan = parsed.projectTrustOverride === false ? readPlan('untrusted') : readPlan();
// Pi asks for the theme after resolving project trust. Do not capture a
// pre-trust theme or call setTheme(), which writes native settings.
const settings = sdk.SettingsManager.prototype;
const nativeTheme = settings.getThemeSetting;
settings.getThemeSetting = function () {
  const selected = plan.resources.find(item => item.kind === 'theme' && item.effective === 'enabled' &&
    (item.layer === 'personal' || item.layer === 'shared') &&
    (!item.source.startsWith('project') || this.isProjectTrusted()));
  return selected?.name ?? nativeTheme.call(this);
};
const servers = plan.resources.filter(item => item.kind === 'server');
const bindings = Object.create(null);
const tools = selectedTools(sdk, plan, bindings, stop);
enforceFiles(sdk, plan, tools);
const configureMcp = tools.owners.size > 0 || plan.defaults.tool !== 'inherit' || plan.defaults.server !== 'inherit' ||
  servers.some(item => item.layer !== 'Pi default' || item.startup !== 'inherit' || item.exposure !== 'inherit');
const extensionFactories = configureMcp ? [managedMcp(sdk, plan, bindings, tools, stop)] : [];
exposeSession(launcher, plan, bindings);
extensionFactories.push(sessionGuard(stop));
await sdk.main(['--extension', bridge, ...tools.args, ...args], { extensionFactories });
