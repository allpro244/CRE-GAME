// Moved from src/engine/economy.ts (TS_RETIRE_PLAN.md step 5): the firm and link columns' layout, and the repair of
// an economy whose typed columns went through JSON (reviveEconomy, which the Economy views call). Verbatim; nothing
// here reads a game state beyond the economy it is handed. The engine imports these back and re-exports reviveEconomy.
import type { EconomyState, FirmColumns, Links } from "@/shared/engineTypes";
import { reviveF64, reviveLedger } from "@/shared/sfc";

/** The firms, one column per field; firm n is ledger slot n. */
export const F64 = ["hc", "z", "eq", "rev", "wages", "inputs", "rent", "prodTax", "interest", "incomeTax", "payout", "ebitda",
  // the last twelve months' revenue, a ring by month (REV_RING): the firm page's sparkline. Read by nothing in the world.
  "h0", "h1", "h2", "h3", "h4", "h5", "h6", "h7", "h8", "h9", "h10", "h11",
  // what the firm pays a head (posted, nominal, in the engine's wage-index units), the raises it owes
  // itself from months it could not cut, and its price against the nation's for its industry (§6c-D)
  "pay", "owe", "price",
  // its national orders
  // (`tickExports`: a share of its industry's opening exports) and what they were a year ago
  "xo", "xo12",
  // its quality against its kind's (log; `tickQuality`)
  "q",
  // a named firm's own terms with its bank: the debt it carries over a year's earnings, the rate it pays and its line (0: its trade's terms)
  "lev", "rate", "line"] as const;

export function allocCols(cap: number): FirmColumns {
  const c = { id: new Float64Array(cap), ind: new Uint8Array(cap), sec: new Uint8Array(cap), openM: new Float64Array(cap) } as FirmColumns;
  for (const k of F64) c[k] = new Float64Array(cap);
  return c;
}
export const COLS = (c: FirmColumns) => [c.id, c.ind, c.sec, c.openM, ...F64.map((k) => c[k])] as (Float64Array | Uint8Array)[];

/** Mend a state whose columns went through JSON (the household register's fault, the same repair). */
export function reviveEconomy(E: EconomyState): void {
  reviveLedger(E.L);
  reviveLinks(E);
  const cap = E.L.slot.cash.length;
  const c = E.f as unknown as Record<string, unknown>;
  if (COLS(E.f).every((a) => ArrayBuffer.isView(a))) return;
  const out = allocCols(cap);
  const toU8 = (v: unknown) => { const a = new Uint8Array(cap); a.set(reviveF64(v, cap)); return a; };
  out.id = reviveF64(c.id, cap); out.openM = reviveF64(c.openM, cap);
  out.ind = toU8(c.ind); out.sec = toU8(c.sec);
  for (const k of F64) out[k] = reviveF64(c[k], cap);
  E.f = out;
}

export type LinkRows = { s: number[]; c: number[]; j: number[]; m0: number[]; ren: number[]; f: number[] };
export const LINK_COLS = ["s", "c", "j", "m0", "ren", "f"] as const;
export function linksOf(r: LinkRows): Links {
  return { s: Int32Array.from(r.s), c: Int32Array.from(r.c), j: Uint8Array.from(r.j), m0: Int16Array.from(r.m0), ren: Int16Array.from(r.ren), f: Float32Array.from(r.f) };
}
/** A save's links back to typed columns (a JSON copy turns them into plain objects). */
export function reviveLinks(E: EconomyState): void {
  const lk = E.lk as unknown as Record<string, unknown> | undefined;
  if (!lk || LINK_COLS.every((k) => ArrayBuffer.isView(lk[k]))) return;
  const rows = Object.fromEntries(LINK_COLS.map((k) => {
    const v = lk[k];
    return [k, Array.isArray(v) ? v as number[] : ArrayBuffer.isView(v) ? Array.from(v as unknown as ArrayLike<number>) : Object.values((v ?? {}) as Record<string, number>)];
  })) as LinkRows;
  E.lk = linksOf(rows);
}
