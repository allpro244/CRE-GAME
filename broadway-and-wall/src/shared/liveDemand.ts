/**
 * A lot's demand now, on the page: engine-rs month/lots.rs live_demand, line for line. The map's demand and land
 * lenses read it for every lot at once (thousands); asked one lot at a time of the desktop's native engine, each is a
 * message, so the lens painted every lot at the empty answer (0). The display only: the month reads Rust's own.
 */
const DRIFT_LOGIT_PER_PT = 0.04; // engine-rs month/tables.rs

export function liveDemand(s: { blockD?: Record<string, number>; blockA?: Record<string, number> } | null | undefined,
  base: number, block: string): number {
  const drift = s?.blockD?.[block] ?? 0;
  const anchor = s?.blockA?.[block] ?? 0;
  const start = Math.max(2, Math.min(100, base + anchor));
  const moved = drift - anchor;
  if (!moved) return start;
  const p = Math.max(0.005, Math.min(0.995, start / 100));
  const x = Math.log(p / (1 - p)) + moved * DRIFT_LOGIT_PER_PT;
  return Math.max(2, Math.min(100, start + 100 * (1 / (1 + Math.exp(-x)) - p)));
}
