// THE MONTH, ATTRIBUTED.
//
// Net worth is one number and it moves for a dozen reasons at once — rent
// collected, a mortgage amortising, a building repricing under a new cap
// rate, a deed arriving or leaving. The top bar says WHICH WAY it moved;
// this card says WHY, in two ledgers: the cash that actually crossed the
// account (the same BooksMonth buckets the income statement reads) and the
// marks (the same ownedHoldingValue every balance sheet and lender reads).
// Nothing here is re-derived — one quantity, one function, everywhere.
import { useDeferredValue } from "react";
import { derive, nwOf } from "@/ui/derive";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import type { BooksMonth, GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { ownedHoldingValue, resolveRec } from "@/iface/gen/value";
import { depositsHeld } from "@/iface/gen/leasing";
import { withReadStatus } from "@/iface/runtime";
import { usd } from "@/ui/format";
import "./vitals.css";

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
  key: keyof Omit<BooksMonth, "m">; label: string; sign: 1 | -1; note?: string;
}[] = [
  { key: "noi", label: "Building income (NOI)", sign: 1, note: "rent collected less running costs and property tax" },
  { key: "interest", label: "Interest on cash", sign: 1 },
  { key: "sold", label: "Buildings sold", sign: 1, note: "cash from sales after their loans were repaid" },
  { key: "borrowed", label: "New loans less early payoffs", sign: 1, note: "borrowed cash, owed back: it does not change net worth" },
  { key: "debtSvc", label: "Loan payments", sign: -1, note: "interest, scheduled principal and loan fees" },
  { key: "leasing", label: "Leasing costs", sign: -1, note: "tenant fit-out and broker commissions" },
  { key: "capex", label: "Building work", sign: -1, note: "repairs and improvements to buildings you own" },
  { key: "dev", label: "New construction", sign: -1, note: "your cash into jobs on site" },
  { key: "taxes", label: "Taxes", sign: -1, note: "income tax and tax on sale profits" },
  { key: "bought", label: "Buildings bought", sign: -1, note: "your cash at closing" },
  { key: "ga", label: "Firm overhead", sign: -1, note: "the cost of running your firm" },
];
// The fund's calls and payouts (lpCalled, lpDistributed) are its investors' money and never touch the firm's
// account; what the player puts in or gets back is in the "other" line, taken from the account itself.

export interface WfCashRow { key: string; label: string; amount: number; note?: string }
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
    for (const b of span) v += b[spec.key] ?? 0;
    if (!v) continue;
    const amount = spec.sign * v;
    cashNet += amount;
    cashRows.push({ key: spec.key, label: spec.label, amount, note: spec.note });
  }
  if (prev) {
    // Two movements that are cash without being income or expense — the same
    // two the conservation identity carries outside the buckets. Labelled as
    // balance-sheet moves because a drawn line looks exactly like earnings
    // until the day it is due back.
    const dLoc = (game.loc?.balance ?? 0) - (prev.loc?.balance ?? 0);
    if (dLoc !== 0) {
      cashNet += dLoc;
      cashRows.push({ key: "loc", label: "Line of credit", amount: dLoc, note: "drawn or repaid: borrowed cash, owed back" });
    }
    const dDep = depositsHeld(game) - depositsHeld(prev);
    if (dDep !== 0) {
      cashNet += dDep;
      cashRows.push({ key: "deposits", label: "Tenant deposits", amount: dDep, note: "held for tenants and owed back to them" });
    }
    // what the account did that no line above names (the player's own money into or out of the fund, one-off fees)
    const other = game.cash - prev.cash - cashNet;
    if (Math.abs(other) >= 1) {
      cashNet += other;
      cashRows.push({ key: "other", label: game.fund || prev.fund ? "Your fund and other" : "Other", amount: other, note: "the rest of what moved in your account" });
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
      exits.push({ key: `left:${ph.bbl}`, label: `${label}, no longer yours`, amount: -pv });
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

/** Explicit sign always — the fill colour repeats it, never replaces it. */
const signed = (n: number) => (n < 0 ? usd(n) : "+" + usd(n));

function WfRow({ label, note, amount, max }: {
  label: string; note?: string; amount: number; max: number;
}) {
  const w = max > 0 ? Math.max(2, Math.round((Math.abs(amount) / max) * 100)) : 0;
  return (
    <div className="wf-row">
      <span className={"wf-row-label" + (note ? " has-gloss" : "")} title={note ? `${label} · ${note}` : label}>
        {label}
      </span>
      <span className="wf-track" aria-hidden="true">
        <span
          className={"wf-fill " + (amount >= 0 ? "wf-fill-in" : "wf-fill-out")}
          style={{ width: `${w}%` }}
        />
      </span>
      <span className={"wf-amt mono" + (amount < 0 ? " wf-amt-neg" : "")}>{signed(amount)}</span>
    </div>
  );
}

function WfTotal({ label, amount, note }: { label: string; amount: number; note?: string }) {
  return (
    <div className="wf-row wf-total">
      <span className={"wf-row-label" + (note ? " has-gloss" : "")} title={note}>{label}</span>
      <span aria-hidden="true" />
      <span className={"wf-amt mono" + (amount < 0 ? " wf-amt-neg" : "")}>{signed(amount)}</span>
    </div>
  );
}

/**
 * The waterfall between the last decision point and now. Full form opens the
 * Books page; `compact` is the same card sized for the top-bar popover. Reads
 * GameState only — every number comes from the ledger or from the one
 * valuation function the rest of the game already trusts.
 */
export default function Waterfall({ compact }: { compact?: boolean }) {
  // Deferred like the top bar's own vitals: an advance with this card
  // mounted repaints the clock first and re-walks the book a paint later,
  // instead of putting two full appraisals on the keypress.
  const gameLive = useStore((s) => s.game);
  const prevLive = useStore((s) => s.prevForDigest);
  const game = useDeferredValue(gameLive);
  const prev = useDeferredValue(prevLive);
  const parcels = useStore((s) => s.parcels);

  // Two appraisals of the whole book. Keyed on the state references — an
  // advance always replaces them — and paid only while this card is mounted,
  // which is only while the popover is open or the Books page is up —
  // Kept per state (ui/derive), so reopening the popover or the Books page in
  // the same month reads the model back instead of appraising again.
  const model = game ? derive(game, "waterfall", () => buildModel(game, prev, parcels), [prev, parcels]) : null;
  if (!game || !model) return null;

  // Compact keeps the loudest lines and folds the remainder into one honest
  // aggregate, so the popover never grows a scrollbar after a long skip.
  const topRevals = compact ? 3 : 6;
  const capEvents = compact ? 2 : Number.POSITIVE_INFINITY;
  const shownExits = model.exits.slice(0, capEvents);
  const shownEntries = model.entries.slice(0, capEvents);
  const shownRevals = model.revals.slice(0, topRevals);
  const shownValue = [...shownExits, ...shownEntries, ...shownRevals];
  const shownValueSum = shownValue.reduce((a, r) => a + r.amount, 0);
  const valueRestN = (model.exits.length - shownExits.length)
    + (model.entries.length - shownEntries.length)
    + (model.revals.length - shownRevals.length);
  const valueRest = model.valueNet - shownValueSum;

  let cashShown = model.cashRows;
  let cashRestAmt = 0, cashRestN = 0;
  if (compact && model.cashRows.length > 6) {
    const keep = new Set(
      [...model.cashRows].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).slice(0, 6).map((r) => r.key),
    );
    cashShown = model.cashRows.filter((r) => keep.has(r.key));
    const rest = model.cashRows.filter((r) => !keep.has(r.key));
    cashRestAmt = rest.reduce((a, r) => a + r.amount, 0);
    cashRestN = rest.length;
  }

  const cashMax = Math.max(0, ...cashShown.map((r) => Math.abs(r.amount)), Math.abs(cashRestAmt));
  const valueMax = Math.max(0, ...shownValue.map((r) => Math.abs(r.amount)), Math.abs(valueRest));

  const body = (
    <>
      {model.empty && model.dNw === null ? (
        <div className="hint">Nothing yet. Press Advance to play a month and see what changed.</div>
      ) : (
        <>
          <div className="wf-kicker">Cash in and out</div>
          {cashShown.length ? (
            <div className="wf-rows">
              {cashShown.map((r) => (
                <WfRow key={r.key} label={r.label} note={compact ? undefined : r.note} amount={r.amount} max={cashMax} />
              ))}
              {cashRestN > 0 && (
                <WfRow label={`Everything else · ${cashRestN} line${cashRestN === 1 ? "" : "s"}`} amount={cashRestAmt} max={cashMax} />
              )}
              <WfTotal label="Total cash" amount={model.cashNet} />
            </div>
          ) : (
            <div className="hint">No cash moved {model.windowLabel === monthLabel(game.month) ? "this month" : model.windowLabel}.</div>
          )}

          <div className="wf-kicker">Building values</div>
          {!model.hasPrev ? (
            <div className="dim">Shown after the next month you play.</div>
          ) : shownValue.length || valueRestN > 0 ? (
            <div className="wf-rows">
              {shownValue.map((r) => (
                <WfRow key={r.key} label={r.label} amount={r.amount} max={valueMax} />
              ))}
              {valueRestN > 0 && (
                <WfRow label={`Everything else · ${valueRestN} building${valueRestN === 1 ? "" : "s"}`} amount={valueRest} max={valueMax} />
              )}
              <WfTotal label="Total value" amount={model.valueNet} />
            </div>
          ) : (
            <div className="dim">No change.</div>
          )}
        </>
      )}

      {model.rest !== null && Math.abs(model.rest) >= 500 && (
        <div className="wf-rows"><WfTotal label={model.hasPrev ? "Loans and other balances" : "Building values, loans and other"} amount={model.rest}
          note={"Changes that are not cash or a building's value: loan principal paid down or added, money already in a job on site, loans you hold, deposits owed back to tenants."} /></div>
      )}
      {model.dNw !== null && (
        <div className="wf-foot">
          <div className="wf-dnw">
            <span>Net worth · {model.windowLabel}</span>
            <span className={"mono" + (model.dNw < 0 ? " wf-amt-neg" : "")}>{signed(model.dNw)}</span>
          </div>
        </div>
      )}
    </>
  );

  if (compact) {
    return (
      <div className="wf wf-compact">
        <div className="wf-compact-head">
          <span className="wf-kicker wf-kicker-title">What changed net worth</span>
          <span className="wf-window mono">{model.windowLabel}</span>
        </div>
        {body}
      </div>
    );
  }
  return (
    <section className="page-section wf">
      <div className="page-section-head has-gloss"
        title="Why your net worth moved: cash that came in and went out, then the change in what your buildings are worth.">
        What changed net worth · {model.windowLabel}
      </div>
      {body}
    </section>
  );
}
