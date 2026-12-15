import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

declare global {
  var piContextSession: Readonly<{
    launcher: string;
    status: () => string;
    bindings: () => Record<string, Record<string, string>>;
  }> | undefined;
}

export default function context(pi: ExtensionAPI) {
  pi.registerCommand('context', {
    description: 'Inspect project resource choices',
    async handler(_args, ctx) {
      if (ctx.hasUI) {
        ctx.ui.notify(globalThis.piContextSession?.status() ?? 'This session started with native Pi settings.', 'info');
      }
    },
  });
}
