// The Value view's colours, one hue from pale to dark, and what each stands for. A town's few towers are worth hundreds of
// times its median building, so the steps follow the town's own properties, cheapest to dearest.
export const VALUE_RAMP = ["#f4e9f4", "#dcb4da", "#bd7bbf", "#96489f", "#6a2380", "#3c0d55"];
const RANKS = [0.05, 0.25, 0.5, 0.75, 0.9, 0.99];

/** The value at each colour, in dollars; none before the engine has answered. */
export function valueStops(vals: Iterable<number>): number[] {
  const sorted = [...vals].filter((v) => v > 0).sort((a, b) => a - b);
  return sorted.length ? RANKS.map((r) => sorted[Math.min(sorted.length - 1, Math.floor(r * sorted.length))]) : [];
}
