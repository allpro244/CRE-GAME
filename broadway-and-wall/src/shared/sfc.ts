// Moved from src/engine/sfc.ts (TS_RETIRE_PLAN.md step 5): a typed column or a ledger mended after a JSON round
// trip. Verbatim; the engine re-exports both.
import type { Ledger } from "@/shared/engineTypes";

/**
 * A TYPED COLUMN THAT WENT THROUGH JSON (a harness's deep copy, an old save
 * path) comes back as a plain {"0": v, ...} object. Put it back in a typed
 * column of `cap` entries (households.ts reviveColumns, the same repair).
 */
export function reviveF64(v: unknown, cap: number): Float64Array {
  if (v instanceof Float64Array) return v.length >= cap ? v : (() => { const a = new Float64Array(cap); a.set(v); return a; })();
  const a = new Float64Array(cap);
  if (ArrayBuffer.isView(v)) { a.set((v as unknown as Float64Array).subarray(0, cap)); return a; }
  if (v && typeof v === "object") for (const [i, x] of Object.entries(v as Record<string, number>)) { const j = +i; if (j >= 0 && j < cap) a[j] = x; }
  return a;
}
/** A ledger back to typed slot columns after a JSON round trip. */
export function reviveLedger(L: Ledger): void {
  const cap = Math.max(L.slot.n, (L.slot.cash as unknown as { length?: number }).length ?? 0, Object.keys(L.slot.cash ?? {}).length);
  if (L.slot.cash instanceof Float64Array && L.slot.debt instanceof Float64Array) return;
  L.slot.cash = reviveF64(L.slot.cash, Math.max(cap, L.slot.n));
  L.slot.debt = reviveF64(L.slot.debt, L.slot.cash.length);
}
