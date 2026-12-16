import { compact, type ExtensionAPI, type ExtensionContext } from '@earendil-works/pi-coding-agent';

import { validModelId } from './preferences.ts';

// Undefined follows Pi. Null means that reading the saved selection failed.
export type Selection = string | undefined | null;
const followChat = 'Follow chat model';

export function describeModel(id: Selection) {
  return id === null ? 'Unavailable · choose a model' : id ?? followChat;
}

function models(ctx: ExtensionContext) {
  const available = ctx.scopedModels.length
    ? ctx.scopedModels.map(entry => entry.model)
    : ctx.modelRegistry.getAvailable();
  const options = new Map<string, typeof available[number]>();
  for (const model of available) {
    // A virtual router can choose a different provider at request time.
    if (model.api === 'pi-virtual') continue;
    const id = `${encodeURIComponent(model.provider)}/${model.id}`;
    if (validModelId(id)) options.set(id, model);
  }
  return options;
}

export async function pickModel(ctx: ExtensionContext, current: Selection) {
  const options = models(ctx);
  const selected = await ctx.ui.select(
    `Compaction: ${describeModel(current)}\nThe selected provider receives conversation history for manual and automatic summaries.`,
    ['Back', followChat, ...Array.from(options.keys()).sort()]);
  if (selected === followChat) return undefined;
  return selected && options.has(selected) ? selected : current;
}

export function registerCompaction(pi: ExtensionAPI, selection: () => Selection) {
  pi.on('session_before_compact', async (event, ctx) => {
    const id = selection();
    if (id === undefined) return;
    if (id === null) {
      ctx.ui.notify('Cannot read preferences. Choose a compaction model in /context.', 'warning');
      return { cancel: true };
    }
    if (event.signal.aborted) return { cancel: true };
    try {
      const model = models(ctx).get(id);
      if (!model) {
        ctx.ui.notify(`Compaction model unavailable: ${id}. Choose another model in /context.`, 'warning');
        return { cancel: true };
      }
      // Pi prepares the cut and validates the summary. The registry resolves this provider's credentials.
      const compaction = await compact(event.preparation, model, undefined, undefined,
        event.customInstructions, event.signal, undefined,
        (target, context, options) => ctx.modelRegistry.streamSimple(target, context, options));
      if (event.signal.aborted) return { cancel: true };
      return { compaction };
    } catch {
      if (!event.signal.aborted) {
        ctx.ui.notify(`Compaction failed with ${id}. Check provider access and context size or choose another model.`, 'error');
      }
      return { cancel: true };
    }
  });
}
