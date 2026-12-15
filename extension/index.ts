import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { menu } from './menu.ts';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

declare global {
  var piContextSession: Readonly<{
    launcher: string;
    status: () => string;
    active: (id: string) => string;
    bindings: () => Record<string, Record<string, string>>;
  }> | undefined;
}

export default function context(pi: ExtensionAPI) {
  const description = 'Inspect project resource choices';
  pi.on('session_start', (_event, ctx) => {
    const source = resolve(fileURLToPath(import.meta.url));
    const resolved = pi.getCommands().find(command => command.source === 'extension' &&
      resolve(command.sourceInfo.path) === source && /^context(?::[0-9]+)?$/.test(command.name));
    if (ctx.hasUI && resolved && resolved.name !== 'context') ctx.ui.notify(`Project choices: /${resolved.name}`, 'info');
  });
  pi.registerCommand('context', {
    description,
    async handler(args, ctx) {
      if (!ctx.hasUI) return;
      const runtime = globalThis.piContextSession;
      if (!runtime) return ctx.ui.notify('Start pi-context to use the project manager.', 'warning');
      if (args.trim() === 'status') return ctx.ui.notify(runtime.status(), 'info');
      try {
        await menu(pi, ctx.ui, runtime);
      } catch {
        ctx.ui.notify('Cannot read project choices. Run pi-context doctor and check the destination.', 'error');
      }
    },
  });
}
