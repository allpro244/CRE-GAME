// What a fund made for its investors, from its own record alone: arithmetic, with nothing asked of the engine, so the
// cards that come with the month can use it.
import type { PlayerFund } from "@/shared/types/engine/fund";

/** The yearly return on dated money, in and out by month; null when no single rate fits it or the record is not whole. */
export function yearlyReturn(flows: [number, number][]): number | null {
  if (!flows.some(([, v]) => v < 0) || !flows.some(([, v]) => v > 0)) return null;
  const m0 = flows[0][0], at = (r: number) => flows.reduce((a, [m, v]) => a + v / Math.pow(1 + r, (m - m0) / 12), 0);
  if (Math.max(...flows.map(([m]) => m)) - m0 < 12) return null;   // (under a year a yearly rate says nothing)
  let lo = -0.99, hi = 10;
  if (at(lo) * at(hi) > 0) return null;
  for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (at(lo) * at(mid) <= 0) hi = mid; else lo = mid; }
  return (lo + hi) / 2;
}

/** A finished fund's multiple to its investors, on the money they put in (reputation.rs investor_result, which scores it). */
export const investorMultiple = (x: { called: number; distributed: number; lpDistributed?: number; gpCommit: number }): number | undefined => {
  const [paid, called] = x.lpDistributed !== undefined ? [x.lpDistributed, x.called - x.gpCommit] : [x.distributed, x.called];
  return called > 0 ? paid / called : undefined;
};
/** A fund's yearly return to its investors on its record of calls and payouts, and on what is left of it for them now; null where the record is not whole. */
export function fundIrr(f: PlayerFund, left?: { m: number; amt: number }): number | null {
  const moves = f.moves ?? [], recorded = moves.reduce((a, x) => a + Math.max(0, x.amt), 0);
  if (Math.abs(recorded - f.called) >= 2) return null;
  return yearlyReturn([...moves.map((x): [number, number] => [x.m, -(x.amt - (x.you ?? 0))]), ...(left ? [[left.m, left.amt] as [number, number]] : [])]);
}
