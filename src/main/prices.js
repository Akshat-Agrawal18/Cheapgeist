// Anthropic list prices, US dollars per million tokens (checked December 2026). Other providers come from the price list.
const p = (i, o, cached = i * 0.1) => ({ in: i, out: o, cached });
export const ANTHROPIC_PRICES = {
  'claude-fable-5-2': p(8, 40, 0.2), 'claude-fable-5-1': p(10, 50, 0.25), 'claude-fable-5': p(10, 50),
  'claude-opus-5-6': p(4, 20, 0.2), 'claude-opus-5-5': p(4, 20, 0.2), 'claude-opus-5': p(5, 25), 'claude-opus-4-8': p(5, 25), 'claude-opus-4-7': p(5, 25), 'claude-opus-4-6': p(5, 25),
  'claude-sonnet-5-6': p(2, 10, 0.1), 'claude-sonnet-5-5': p(2, 10, 0.1), 'claude-sonnet-5': p(2, 10), 'claude-sonnet-4-6': p(3, 15),
  'claude-haiku-5-5': p(0.1, 0.5), 'claude-haiku-4-5': p(1, 5),
};
