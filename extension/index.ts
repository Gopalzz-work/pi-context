import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { plainContext } from './plain.ts';
import { StartupConflict } from './startup.ts';

export default function context(pi: ExtensionAPI) {
  const source = resolve(fileURLToPath(import.meta.url));
  const manage = plainContext(pi, source);
  pi.on('session_start', (_event, ctx) => {
    const resolved = pi.getCommands().find(command => command.source === 'extension' &&
      resolve(command.sourceInfo.path) === source && /^context(?::[0-9]+)?$/.test(command.name));
    if (ctx.hasUI && resolved && resolved.name !== 'context') {
      ctx.ui.notify(`Project choices: /${resolved.name}`, 'info');
    }
  });
  pi.registerCommand('context', {
    description: 'Manage project resources and the compaction model, review a trim draft or show status',
    async handler(args, ctx) {
      if (!ctx.hasUI) return;
      try {
        await manage(ctx, args.trim());
      } catch (error) {
        if (error instanceof StartupConflict) ctx.ui.notify(error.message, 'error');
        else if (error instanceof AggregateError) ctx.ui.notify('Cannot restore all files. Check the project .pi files before restarting Pi.', 'error');
        else ctx.ui.notify('Cannot apply preferences. Check the agent folder and project .pi files. Run /reload and try again.', 'error');
      }
    },
  });
}
