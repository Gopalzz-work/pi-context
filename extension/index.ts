import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { menu } from './menu.ts';
import { plainContext } from './plain.ts';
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
  const source = resolve(fileURLToPath(import.meta.url));
  const runtime = globalThis.piContextSession;
  const plain = runtime ? undefined : plainContext(pi, source);
  pi.on('session_start', (_event, ctx) => {
    const resolved = pi.getCommands().find(command => command.source === 'extension' &&
      resolve(command.sourceInfo.path) === source && /^context(?::[0-9]+)?$/.test(command.name));
    if (ctx.hasUI && resolved && resolved.name !== 'context') ctx.ui.notify(`Project choices: /${resolved.name}`, 'info');
  });
  pi.registerCommand('context', {
    description: runtime ? 'Inspect project resource choices' : 'Manage grouped resources and project preferences',
    async handler(args, ctx) {
      if (!ctx.hasUI) return;
      const status = args.trim() === 'status';
      try {
        if (plain) await plain(ctx, status);
        else if (runtime && status) ctx.ui.notify(runtime.status(), 'info');
        else if (runtime) await menu(pi, ctx.ui, runtime);
      } catch {
        ctx.ui.notify(runtime ? 'Cannot read project choices. Run pi-context doctor and check the destination.' :
          'Cannot apply project preferences. Check the agent folder and /reload before retrying.', 'error');
      }
    },
  });
}
