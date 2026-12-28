// THE MONTH, ATTRIBUTED.
//
// Net worth is one number and it moves for a dozen reasons at once — rent
// collected, a mortgage amortising, a building repricing under a new cap
// rate, a deed arriving or leaving. The top bar says WHICH WAY it moved;
// this card says WHY, in two ledgers: the cash that actually crossed the
// account (the same BooksMonth buckets the income statement reads) and the
// marks (the same ownedHoldingValue every balance sheet and lender reads).
// Nothing here is re-derived — one quantity, one function, everywhere.
import { nwOf } from "@/ui/derive";
import { monthLabel } from "@/shared/types";
import type { BooksMonth, GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { ownedHoldingValue, resolveRec } from "@/iface/gen/value";
import { depositsHeld } from "@/iface/gen/leasing";
import { withReadStatus } from "@/iface/runtime";

/** `prev` when the engine still answers on it (state/store.ts keepLastMonth), or null: an unanswered read is a zero. */
function answeredPrev(prev: GameState | null, parcels: ParcelTable | null): GameState | null {
  if (!prev || !parcels) return prev;
  const { pending, placeholder } = withReadStatus(() => {
    nwOf(prev, parcels); depositsHeld(prev);
    for (const h of Object.values(prev.holdings)) ownedHoldingValue(prev, parcels, h);
  });
  return pending || placeholder ? null : prev;
}

/**
 * The pre-advance snapshot is UI-only and is NOT cleared when a save is
 * loaded mid-session, so it can belong to a different campaign or to a
 * later month of this one. A diff against the wrong world would read as
 * every deed being new. Same town, strictly earlier, and no further back
 * than the longest skip (36 months) — otherwise the card falls back to the
 * ledger alone.
 */
export function usablePrev(game: GameState, prev: GameState | null): GameState | null {
  if (!prev) return null;
  if (prev.citySeed !== game.citySeed) return null;
  if (!(prev.month < game.month) || game.month - prev.month > 36) return null;
  return prev;
}

// The ledger's own buckets, in the statement's own order. `sign` is the
// direction of the cash: the ledger stores magnitudes.
const CASH_SPECS: {
  key: keyof Omit<BooksMonth, "m">; label: string; sign: 1 | -1;
}[] = [
  { key: "noi", label: "NOI", sign: 1 },
  { key: "interest", label: "Interest income", sign: 1 },
  { key: "sold", label: "Sale proceeds, net of debt", sign: 1 },
  { key: "borrowed", label: "New loans, net of payoffs", sign: 1 },
  { key: "debtSvc", label: "Debt service", sign: -1 },
  { key: "leasing", label: "TI and LC", sign: -1 },
  { key: "capex", label: "Capex", sign: -1 },
  { key: "dev", label: "Construction", sign: -1 },
  { key: "taxes", label: "Taxes", sign: -1 },
  { key: "bought", label: "Acquisitions", sign: -1 },
  { key: "ga", label: "G&A", sign: -1 },
  { key: "deposits", label: "Lost deposits", sign: -1 },
];
// The fund's calls and payouts (lpCalled, lpDistributed) are its investors' money and never touch the firm's
// account; what the player puts in or gets back is in the "other" line, taken from the account itself.

export interface WfCashRow { key: string; label: string; amount: number }
export interface WfValueLine { key: string; label: string; amount: number }

export interface WfModel {
  windowLabel: string;
  months: number;
  hasPrev: boolean;
  cashRows: WfCashRow[];
  cashNet: number;
  exits: WfValueLine[];    // buildings that left, their values taken off
  entries: WfValueLine[];  // buildings that arrived, their values added
  revals: WfValueLine[];   // surviving deeds, sorted by |Δ| descending
  valueNet: number;
  dNw: number | null;
  /** the part of the net worth change no line above names; null when there is no net worth change to split */
  rest: number | null;
  empty: boolean;
}

export function buildModel(game: GameState, prevRaw: GameState | null, parcels: ParcelTable | null): WfModel {
  const prev = answeredPrev(usablePrev(game, prevRaw), parcels);
  const hasPrev = prev !== null;
  const booksAll = game.booksMonthly ?? [];

  // The window: everything since the pre-advance snapshot — one month after
  // Advance, several after Yr / Skip. With no snapshot (a fresh session) the
  // ledger is all that survived the reload, so the cash side falls back to
  // the newest recorded month and the value side waits for the next advance.
  let span: BooksMonth[];
  let windowLabel: string;
  let months = 1;
  if (prev) {
    months = game.month - prev.month;
    span = booksAll.filter((b) => b.m > prev.month && b.m <= game.month);
    windowLabel = months > 1 ? `since ${monthLabel(prev.month)}` : monthLabel(game.month);
  } else {
    span = booksAll.filter((b) => b.m === game.month);
    if (!span.length && booksAll.length) span = [booksAll[booksAll.length - 1]];
    windowLabel = monthLabel(span.length ? span[span.length - 1].m : game.month);
  }

  const cashRows: WfCashRow[] = [];
  let cashNet = 0;
  for (const spec of CASH_SPECS) {
    let v = 0;
    // (a lost deposit is in the ledger's G&A, and has its own line here as in the books)
    for (const b of span) v += (b[spec.key] ?? 0) - (spec.key === "ga" ? b.deposits ?? 0 : 0);
    if (!v) continue;
    const amount = spec.sign * v;
    cashNet += amount;
    cashRows.push({ key: spec.key, label: spec.label, amount });
  }
  // the game's first month has no month before it: it opened with its starting cash, no line drawn and no deposits
  const was = prev ? { cash: prev.cash, line: prev.loc?.balance ?? 0, deposits: depositsHeld(prev) }
    : span.length > 0 && game.month === 0 && game.setup?.cash0 !== undefined ? { cash: game.setup.cash0, line: 0, deposits: 0 } : null;
  if (was) {
    // Two movements that are cash without being income or expense — the same
    // two the conservation identity carries outside the buckets. Labelled as
    // balance-sheet moves because a drawn line looks exactly like earnings
    // until the day it is due back.
    const dLoc = (game.loc?.balance ?? 0) - was.line;
    if (dLoc !== 0) {
      cashNet += dLoc;
      cashRows.push({ key: "loc", label: "Line of credit", amount: dLoc });
    }
    const dDep = depositsHeld(game) - was.deposits;
    if (dDep !== 0) {
      cashNet += dDep;
      cashRows.push({ key: "tenantDeposits", label: "Tenant deposits", amount: dDep });
    }
    // what the account did that no line above names (the player's own money into or out of the fund, one-off fees)
    const other = game.cash - was.cash - cashNet;
    if (Math.abs(other) >= 1) {
      cashNet += other;
      cashRows.push({ key: "other", label: game.fund || prev?.fund ? "Your fund and other" : "Other", amount: other });
    }
  }

  // The value side: every surviving deed appraised in both worlds, each with
  // its own econ and its own ground-lease facts. This is the expensive walk —
  // two full appraisals of the book — which is why the component only exists
  // while somebody is looking at it.
  const exits: WfValueLine[] = [];
  const entries: WfValueLine[] = [];
  const revals: WfValueLine[] = [];
  let valueNet = 0;
  if (prev && parcels) {
    // Exits scanned first: a deed sold and bought BACK inside one window is
    // two events, not a revaluation — the exit row removes the old mark, so
    // the deed on the book now must enter as a new one or its old value is
    // subtracted twice.
    const exitedInWindow = new Set<string>();
    for (const e of game.exits ?? []) {
      if (e.soldM > prev.month && e.soldM <= game.month) exitedInWindow.add(e.bbl);
    }
    for (const h of Object.values(game.holdings)) {
      const ph = prev.holdings[h.bbl];
      const nv = ownedHoldingValue(game, parcels, h);
      const label = resolveRec(parcels, game, h.bbl)?.address ?? h.bbl;
      if (ph && !exitedInWindow.has(h.bbl)) {
        const d = nv - ownedHoldingValue(prev, parcels, ph);
        if (d) { valueNet += d; revals.push({ key: h.bbl, label, amount: d }); }
      } else if (nv) {
        valueNet += nv;
        entries.push({ key: h.bbl, label: `${label}, bought`, amount: nv });
      }
    }
    // Deeds that left. `exits` carries the sales; keys handed back, seizures
    // and merges leave the book the same way without a sale record, and the
    // section is only honest if their departed marks are counted too.
    const gone = new Set<string>();
    for (const e of game.exits ?? []) {
      if (e.soldM <= (prev.month) || e.soldM > game.month) continue;
      gone.add(e.bbl);
      const ph = prev.holdings[e.bbl];
      const pv = ph ? ownedHoldingValue(prev, parcels, ph) : 0;
      if (pv) { valueNet -= pv; exits.push({ key: `x:${e.bbl}:${e.soldM}`, label: `${e.address}, sold`, amount: -pv }); }
    }
    for (const ph of Object.values(prev.holdings)) {
      if (game.holdings[ph.bbl] || gone.has(ph.bbl)) continue;
      const pv = ownedHoldingValue(prev, parcels, ph);
      if (!pv) continue;
      valueNet -= pv;
      const label = resolveRec(parcels, prev, ph.bbl)?.address ?? ph.bbl;
      exits.push({ key: `left:${ph.bbl}`, label: `${label}, disposed`, amount: -pv });
    }
    revals.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  }

  // ΔNW live, from the same appraisal everything else reads. nwHistory is
  // only written on the tick, so a sale accepted mid-month would move the
  // cash and value rows while a taped headline sat still — the same quantity
  // with two answers. With no snapshot the tape is all there is.
  let dNw: number | null = null;
  if (prev && parcels) {
    dNw = nwOf(game, parcels) - nwOf(prev, parcels);
  } else {
    const nh = game.nwHistory ?? [];
    const endM = span.length ? span[span.length - 1].m : game.month;
    const nwNow = nh[endM];
    const nwThen = endM - 1 >= 0 ? nh[endM - 1] : undefined;
    dNw = nwNow !== undefined && nwThen !== undefined ? nwNow - nwThen : null;
  }
  const rest = dNw !== null ? dNw - (cashNet + valueNet) : null;

  return {
    windowLabel, months, hasPrev, cashRows, cashNet, exits, entries, revals, valueNet, dNw, rest,
    empty: !cashRows.length && !exits.length && !entries.length && !revals.length,
  };
}
