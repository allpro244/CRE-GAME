/**
 * MARKETS › TODAY, M3 (ui-revamp/MARKETS_PLAN.md): what moved since you last
 * looked, and where the market says to act.
 *
 * SINCE YOU LAST LOOKED. The month the player last opened Today is kept per
 * save (game.seed) in this browser; without it, or after a rewind past it,
 * the window is 12 months. Each candidate figure's change over the window is
 * divided by the spread of that figure's own changes over windows of the same
 * length across the town's record (a standardised change), so a 40 bp cap
 * move and a 3-point availability move compete on one scale. The five
 * largest are listed; a move inside one standard deviation of the figure's
 * usual move is not news, and when none is outside it the box says so.
 * Candidates: each class's availability (history.avail), asking rent
 * (history.rent), cap rate (history.cap); the base rate; jobs.
 *
 * ACT ON THIS. Each line holds only while its condition does, and each
 * condition switches at a natural zero:
 *   building pays .... Gain > 0 (Today's own figure, land in the cost); the
 *                      count of lots for sale worth building on, the Land
 *                      tab's own (vacantLots.ts)
 *   debt adds ........ cap rate > the median rate the open desks quote
 *                      (positive leverage: income yield over the loan's rate)
 *   supply meets roll  space delivering in the next 12 months in a class
 *                      where your own leases end in the same 12 months
 *   rents to reset ... a lease ending in 12 months whose rent is under the
 *                      market rent for its own use (marketRentFor) by
 *                      more than a turn would cost: the months a suite sits
 *                      dark (proforma.ts leaseUpMonthsOf, the standing-
 *                      building clock) over the lease's own term
 * Largest first by the size of the margin over its zero, at most four.
 */
import { useEffect, useState } from "react";
import type { BuiltClass, EconHistoryPoint, GameState } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { SECTOR_LABEL } from "@/shared/market";
import { availability, deliverySchedule } from "@/iface/gen/space";
import { resolveRec } from "@/iface/gen/value";
import { dominantUse } from "@/iface/gen/mix";
import { marketRentFor } from "@/iface/gen/leasing";
import { leaseUpMonthsOf } from "@/iface/gen/proforma";
import { derive } from "@/ui/derive";
import { useStore } from "@/state/store";
import { useNativeReads } from "@/state/nativeReads";
import type { VacantLots } from "./vacantLots";

const CLASSES: BuiltClass[] = ["office", "retail", "multifamily", "industrial"];
const SEEN_KEY = (seed: number) => `bw.markets.seen.${seed}`;

// ---- since you last looked ---------------------------------------------------

type Series = { id: string; label: string; get: (h: EconHistoryPoint) => number | undefined; fmt: (d: number) => string; open: { kind: "class"; k: BuiltClass } | { kind: "rates" } | { kind: "city" } };

const sgn = (d: number) => (d >= 0 ? "+" : "−"); // only moves of a standard deviation or more are shown, never a zero
const SERIES: Series[] = [
  ...CLASSES.flatMap((k): Series[] => [
    { id: `avail.${k}`, label: `${SECTOR_LABEL[k]} availability`, get: (h) => (h.avail?.[k] ?? h.vac?.[k]), fmt: (d) => `${sgn(d)}${Math.abs(d * 100).toFixed(1)} pts`, open: { kind: "class", k } },
    { id: `rent.${k}`, label: `${SECTOR_LABEL[k]} asking rent`, get: (h) => h.rent?.[k], fmt: (d) => `${sgn(d)}${Math.abs(d * 100).toFixed(1)}%`, open: { kind: "class", k } },
    { id: `cap.${k}`, label: `${SECTOR_LABEL[k]} cap rate`, get: (h) => h.cap?.[k], fmt: (d) => `${sgn(d)}${Math.abs(d * 100).toFixed(0)} bps`, open: { kind: "class", k } },
  ]),
  { id: "rate", label: "Base rate", get: (h) => h.indexRate, fmt: (d) => `${sgn(d)}${Math.abs(d * 100).toFixed(0)} bps`, open: { kind: "rates" } },
  { id: "jobs", label: "Jobs", get: (h) => h.jobs, fmt: (d) => `${sgn(d)}${Math.abs(d * 100).toFixed(1)}%`, open: { kind: "city" } },
];
/** Rents and jobs move in proportion; rates and shares in points. */
const RATIO = (id: string) => id.startsWith("rent.") || id === "jobs";

export type Move = { s: Series; d: number; z: number };

/** The standardised moves over the last `w` months, largest first. */
export function movesOver(h: EconHistoryPoint[], w: number): Move[] {
  const n = h.length;
  if (w < 1 || n <= w) return [];
  const out: Move[] = [];
  for (const s of SERIES) {
    const ch = (i: number): number | null => {
      const a = s.get(h[i]), b = s.get(h[i - w]);
      if (a === undefined || b === undefined || !Number.isFinite(a) || !Number.isFinite(b)) return null;
      return RATIO(s.id) ? (b > 0 ? a / b - 1 : null) : a - b;
    };
    const d = ch(n - 1);
    if (d === null) continue;
    // every earlier window of the same length on the record
    const past: number[] = [];
    for (let i = w; i < n - 1; i++) { const c = ch(i); if (c !== null) past.push(c); }
    if (past.length < 12) continue;
    const mean = past.reduce((a, x) => a + x, 0) / past.length;
    const sd = Math.sqrt(past.reduce((a, x) => a + (x - mean) ** 2, 0) / past.length);
    if (!(sd > 0)) continue;
    out.push({ s, d, z: d / sd });
  }
  return out.sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
}

export function SinceLooked({ game, openClass, openRates, openCity }: {
  game: GameState; openClass: (k: BuiltClass) => void; openRates: () => void; openCity: () => void;
}) {
  useNativeReads();
  // read once on mount; the visit is recorded when the player leaves Today
  const [seen] = useState<number | null>(() => {
    try { const v = Number(localStorage.getItem(SEEN_KEY(game.seed))); return Number.isFinite(v) && v > 0 ? v : null; } catch { return null; }
  });
  useEffect(() => () => {
    try { localStorage.setItem(SEEN_KEY(game.seed), String(useStoreMonth())); } catch { /* storage blocked */ }
  }, [game.seed]);
  const h = game.econ.history ?? [];
  const back = seen !== null && seen < game.month ? game.month - seen : 12;
  const since = game.month - back;
  const moves = movesOver(h, back).filter((m) => Math.abs(m.z) >= 1).slice(0, 5);
  if (h.length <= back + 12) return null;
  const open = (m: Move) => (m.s.open.kind === "class" ? openClass(m.s.open.k) : m.s.open.kind === "rates" ? openRates() : openCity());
  return (
    <div className="mt-since">
      <table className="tb">
        <thead><tr><th>Changes since {monthLabel(since)}</th><th className="n">Change</th><th className="n">vs usual</th></tr></thead>
        <tbody>
          {moves.length === 0 ? <tr><td colSpan={3}>None beyond usual</td></tr>
              : moves.map((m) => (
                <tr key={m.s.id}>
                  <td><button type="button" className="tb-link" onClick={() => open(m)}>{m.s.label}</button></td>
                  <td className="n">{m.s.fmt(m.d)}</td>
                  <td className="n">{Math.abs(m.z).toFixed(1)}x</td>
                </tr>
              ))}
        </tbody>
      </table>
    </div>
  );
}
/** The live month at unmount (the component's `game` prop is the one it mounted with). */
function useStoreMonth(): number { return useStore.getState().game?.month ?? 0; }

// ---- act on this ---------------------------------------------------------------

type Act = { key: string; text: string; size: number; go: () => void; late?: string };

/** Your leases ending in the next 12 months, by class: count, feet, and those whose rent is worth resetting. */
function rollAhead(game: GameState, parcels: ParcelTable) {
  return derive(game, "mt-roll", () => {
    const out: Partial<Record<BuiltClass, { n: number; sf: number; reset: number; gapSum: number; gapSf: number }>> = {};
    for (const h of Object.values(game.holdings ?? {})) {
      if (h.groundLeased) continue;
      const rec = resolveRec(parcels, game, h.bbl);
      if (!rec) continue;
      for (const t of h.tenants) {
        if (t.endM < game.month || t.endM >= game.month + 12) continue;
        // against its own use's market, effective, as Leasing measures it
        const k = (t.use ?? dominantUse(rec)) as BuiltClass;
        if (!CLASSES.includes(k)) continue;
        const mkt = marketRentFor(game.econ, rec, h, k, "effective");
        const dark = leaseUpMonthsOf(game.econ, k, 0, 0, availability(game.econ, k), false);
        const o = (out[k] ??= { n: 0, sf: 0, reset: 0, gapSum: 0, gapSf: 0 });
        o.n++; o.sf += t.sf;
        const gap = mkt > 0 ? 1 - t.rentPsf / mkt : 0;
        const term = Math.max(12, t.endM - t.startM);
        if (gap > dark / term) { o.reset++; o.gapSum += gap * t.sf; o.gapSf += t.sf; }
      }
    }
    return out;
  }, [parcels]);
}

export function ActOn({ game, parcels, lots, late, spreads, gains, quotedRate, openMarket, openLeasing, openLand }: {
  game: GameState; parcels: ParcelTable;
  /** null: not read yet; `late`: an earlier month's, and what to say of them (vacantLots.ts). The spreads rest on them. */
  lots: VacantLots | null; late?: string;
  /** the spread orders the lines; the gain, $/sf, is what a line says (Today's own column) */
  spreads: Partial<Record<BuiltClass, number | null>>; gains: Partial<Record<BuiltClass, number | null>>;
  quotedRate: number | null;
  openMarket: (k: BuiltClass, loan: boolean) => void; openLeasing: () => void; openLand: () => void;
}) {
  useNativeReads();
  const e = game.econ;
  const roll = rollAhead(game, parcels);
  const sched = deliverySchedule(e, game.month, 1);
  const acts: Act[] = [];
  for (const k of CLASSES) {
    const sp = spreads[k] ?? 0, gain = gains[k] ?? 0;
    if (lots && gain > 0) {
      const n = lots.by[k].listed;
      acts.push({ key: `build.${k}`, size: sp, go: openLand, late,
        text: `${SECTOR_LABEL[k]}: building new gains $${gain}/sf, ${n === 0 ? "no" : n} viable lot${n === 1 ? "" : "s"} for sale` });
    }
    const r = roll[k];
    const due = sched[k][0];
    if (r && r.n > 0 && due > 0) {
      const stock = e.stock?.[k] ?? 0;
      acts.push({ key: `roll.${k}`, size: stock > 0 ? due / stock * 100 : 0, go: openLeasing,
        text: `${SECTOR_LABEL[k]}: ${Math.round(due).toLocaleString()} sf delivers within 12 mo, ${r.n} of your leases (${Math.round(r.sf).toLocaleString()} sf) expire${r.n === 1 ? "s" : ""}` });
    }
    if (r && r.reset > 0) {
      const gap = r.gapSum / r.gapSf;
      acts.push({ key: `reset.${k}`, size: gap * 100, go: openLeasing,
        text: `${SECTOR_LABEL[k]}: ${r.reset} lease${r.reset === 1 ? "" : "s"} expiring within 12 mo, ${(gap * 100).toFixed(0)}% under market rent` });
    }
  }
  // POSITIVE LEVERAGE, one line for every class where it holds: the cap rate
  // over the median rate the open desks quote. The link opens the widest.
  if (quotedRate !== null && quotedRate > 0) {
    const lev = CLASSES.map((k) => ({ k, m: e.capRate[k] - quotedRate })).filter((x) => x.m > 0).sort((a, b) => b.m - a.m);
    if (lev.length) {
      acts.push({ key: "debt", size: lev[0].m, go: () => openMarket(lev[0].k, true),
        text: `Cap rate over ${quotedRate.toFixed(2)}% loan rate: ${lev.map((x) => `${SECTOR_LABEL[x.k]} +${(x.m * 100).toFixed(0)} bps`).join(", ")}` });
    }
  }
  const shown = acts.sort((a, b) => b.size - a.size).slice(0, 4);
  if (lots && !late && shown.length === 0) return null;
  return (
    <div className="mt-act">
      <table className="tb">
        <thead><tr><th>Opportunities and risks</th></tr></thead>
        <tbody>
          {/* the lots are read a moment after the desk is drawn: no list without them, and no "None" on old ones */}
          {!lots || shown.length === 0 ? <tr><td>Loading</td></tr>
            : shown.map((a) => (
              <tr key={a.key} className={a.late ? "mt-late" : undefined} title={a.late}><td><button type="button" className="tb-link" onClick={a.go}>{a.text}</button></td></tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}
