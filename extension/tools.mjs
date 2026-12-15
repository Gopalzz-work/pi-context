import { pathKey } from './session.mjs';

export function selectedTools(sdk, plan, bindings, stop) {
  const files = new Map();
  const owners = new Map();
  function refresh() {
    files.clear();
    owners.clear();
    for (const item of plan.resources) {
      if (item.kind === 'extension' && item.path) files.set(pathKey(item.path), item);
      if (item.kind === 'extension' && item.source === 'builtin') {
        files.set(`builtin:${item.name}`, item);
      }
      if (item.kind !== 'tool' || !item.parent) continue;
      if (!owners.has(item.parent)) owners.set(item.parent, new Map());
      owners.get(item.parent).set(item.name, item);
    }
  }
  refresh();
  const blocked = [];
  const activate = [];
  for (const item of plan.resources.filter(r => r.kind === 'tool')) {
    if (item.source === 'builtin') {
      if (!item.registered || !['personal', 'personal default', 'shared', 'shared default'].includes(item.layer)) continue;
      if (item.state === 'disabled') blocked.push(item.registered);
      if (item.state === 'enabled') activate.push(`+${item.registered}`);
    }
  }
  const loader = sdk.DefaultResourceLoader.prototype;
  const extensions = loader.getExtensions;
  loader.getExtensions = function () {
    const result = extensions.call(this);
    const names = new Set(plan.resources.filter(item => item.kind === 'tool' && item.source === 'builtin')
      .map(item => item.registered).filter(Boolean));
    for (const extension of result.extensions) {
      for (const name of extension.tools.keys()) {
        if (names.has(name)) stop('Ambiguous tool registration. Remove duplicate providers.');
        names.add(name);
      }
      // A dynamic registration bypasses the loader. Check before Pi's Map
      // is changed and before refreshTools can choose a first match.
      const registry = extension.tools;
      registry.set = function (name, value) {
        if (names.has(name) && !this.has(name)) stop('Ambiguous tool registration. Remove duplicate providers.');
        names.add(name);
        return Map.prototype.set.call(this, name, value);
      };
    }
    return result;
  };
  const proto = sdk.ExtensionRunner.prototype;
  const native = proto.getAllRegisteredTools;
  if (typeof native !== 'function') stop('Unsupported tool registry.');
  // Pi rebuilds the callable registry on reload and on every dynamic registration.
  // Remove the definition here, before Pi builds wrappers for nested callers.
  proto.getAllRegisteredTools = function () {
    return native.call(this).filter(({ definition, sourceInfo }) => {
      const owner = files.get(sourceInfo.path) ?? files.get(pathKey(sourceInfo.path));
      if (!owner) return plan.defaults.tool !== 'disabled';
      if (owner.id === 'extension:builtin:mcp') {
        for (const [parent, registrations] of Object.entries(bindings)) {
          if (!parent.startsWith('server:')) continue;
          for (const [name, registered] of Object.entries(registrations)) {
            if (registered === definition.name) {
              const state = owners.get(parent)?.get(name)?.state ?? plan.defaults.tool;
              return state !== 'disabled';
            }
          }
        }
      }
      bindings[owner.id] ??= Object.create(null);
      bindings[owner.id][definition.name] = definition.name;
      const choice = owners.get(owner.id)?.get(definition.name);
      return (choice?.state ?? plan.defaults.tool) !== 'disabled';
    });
  };
  const args = [];
  if (blocked.length) args.push('--exclude-tools', blocked.join(','));
  if (activate.length) args.push('--tools', activate.join(','));
  return { args, owners, refresh };
}
