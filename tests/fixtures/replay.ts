export interface RequestSections {
  model?: string;
  instructions?: string;
  tools?: unknown[];
  input: unknown[];
  prompt_cache_key?: string;
}

// Pi's Responses adapter sends system instructions as the first input item.
export function instructions(request: RequestSections) {
  const first = request.input[0];
  if (typeof first === 'object' && first !== null && 'role' in first &&
      (first.role === 'system' || first.role === 'developer')) return first;
  return request.instructions;
}

// Keep wire order, including object members. Never print the actual bytes.
export function comparePrefix(reference: RequestSections, candidate: RequestSections) {
  const boundary = reference.input.length;
  const sections = [
    ['instructions', instructions(reference), instructions(candidate)],
    ['instructions', reference.instructions, candidate.instructions],
    ['tools', reference.tools, candidate.tools],
    ['input', reference.input, candidate.input.slice(0, boundary)],
    ['prompt_cache_key', reference.prompt_cache_key, candidate.prompt_cache_key],
  ] as const;
  for (const [section, original, replay] of sections) {
    const before = Buffer.from(JSON.stringify(original) ?? '');
    const after = Buffer.from(JSON.stringify(replay) ?? '');
    if (before.equals(after)) continue;
    let offset = 0;
    while (before[offset] === after[offset]) offset++;
    return { section, offset };
  }
  return null;
}
