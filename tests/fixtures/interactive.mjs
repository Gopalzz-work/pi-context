// Pi selects print mode for pipes. Give its startup benchmark a synthetic
// terminal instead. This exercises TUI initialization, not physical input.
for (const stream of [process.stdin, process.stdout]) {
  Object.defineProperty(stream, 'isTTY', { value: true });
}
