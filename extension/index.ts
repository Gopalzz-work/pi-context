import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

export default function context(pi: ExtensionAPI) {
  pi.registerCommand('context', {
    description: 'Inspect project resource choices',
    async handler(_args, ctx) {
      if (ctx.hasUI) {
        ctx.ui.notify('No project choices. This session uses native Pi settings.', 'info');
      }
    },
  });
}
