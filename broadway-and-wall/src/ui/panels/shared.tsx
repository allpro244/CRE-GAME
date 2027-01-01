import { LineChart } from "@/ui/Chart";
import { glossFor } from "@/ui/Glossary";
import type { ReactNode } from "react";
import { useStore } from "@/state/store";
import { useHeldGame } from "@/ui/heldGame";
import { CLASS_LABEL } from "@/data/types";
import type { ParcelRecord } from "@/data/types";
import type { BuiltClass, GameState, Holding } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { resolveRec, appraise, cityAppraisal, physicalOcc as physicalOccupancy, inPlace } from "@/iface/gen/value";
import { occupancyRead } from "@/iface/gen/leasing";
import type { OccRead } from "@/shared/engineTypes";
import { blockReport } from "@/iface/gen/demand";
import { dominantUse, overShops, readsMixed, uses as usesOf } from "@/iface/gen/mix";
import { usd, sf } from "@/ui/format";
import { jobSite } from "@/shared/cityJobs";
import { locDrawFor } from "@/iface/gen/credit";
import type { LoanProduct } from "@/shared/engineTypes";
import { useNativeReads } from "@/state/nativeReads";

/** What to call a building: its dominant use, or "Mixed-Use" when it has none. */
export function useLabel(rec: { class: string; bbl: string; floors: number; unitsRes: number; bldgArea: number; mix?: Record<string, number> }): string {
  if (rec.class === "land") return CLASS_LABEL.land;
  // offices or flats over shops at grade are offices or flats (mix.ts overShops)
  const up = overShops(rec as never);
  if (up) return CLASS_LABEL[up];
  return readsMixed(rec as never) ? "Mixed-Use" : CLASS_LABEL[dominantOf(rec as never)];
}
/** What stands on a lot today, in one name on every table: the town's own drawing of it is from before anything was built or razed. */
export function standsAs(game: GameState, parcels: Record<string, ParcelRecord>, bbl: string): string {
  const rec = resolveRec(parcels, game, bbl);
  return !rec || rec.class === "land" || !(rec.bldgArea > 0) ? jobSite(game, bbl) ?? "Land" : useLabel(rec);
}
export function dominantOf(rec: never): "office" | "retail" | "multifamily" | "industrial" {
  return usesOf(rec)[0] ?? "office";
}
/** What to call a use, or a project of it. With the project's shares, offices or flats over shops read as offices or flats: the
 *  engine's own rule (lots.rs `over_shops`), written again here because a design on the desk is not yet a building it can be asked about. */
export const devUseLabel = (u: string, mix?: Partial<Record<string, number>>, floors = 1): string => {
  if (u !== "mixed") return CLASS_LABEL[u as "office"];
  const all = Object.entries(mix ?? {}).filter(([, v]) => (v ?? 0) > 0.001), up = all.filter(([k]) => k !== "retail"), shops = mix?.retail ?? 0;
  const over = up.length === 1 && all.length === 2 && floors >= 2 && (shops < 0.5 || shops <= 1.25 / floors) && (up[0][0] === "office" || up[0][0] === "multifamily");
  return over ? CLASS_LABEL[up[0][0] as "office"] : "Mixed-Use";
};

/**
 * Physical occupancy of the WHOLE building. It used to be implemented here;
 * it now lives in value.ts, because the engine records it every quarter and
 * one quantity does not get two implementations. The `never` shim keeps the
 * ~7 existing call sites in this file, which pass `rec as never`, untouched.
 */
export function physicalOcc(rec: never, h: { tenants: { sf: number }[]; occ?: number }): number {
  return physicalOccupancy(rec as never as ParcelRecord, h as never as Holding);
}

/**
 * OCCUPANCY THE WAY A LEASING DESK HAS TO READ IT — one answer, shared by the
 * leasing table and the property card.
 *
 * `physicalOcc` above divides by the feet that were BUILT, which is what an
 * appraiser capitalises and what a buyer is quoted, and it stays exactly that.
 * A landlord working the book is asking a different question: of the space I can
 * actually let, how much is let? Those two differ by the vacancy that sits under
 * the smallest tenancy the building demises — the loss factor, rentable against
 * usable — and the difference is why a building could read 92% for twenty-five
 * years with 1,311 unlettable feet in it and no way for the owner to know the
 * last two per cent was not their fault.
 *
 * So the surfaces quote the lettable read and NAME the remainder. The engine
 * answers both (`occupancyRead`); this is only the wrapper that keeps the
 * panels from each computing their own.
 */
export function occRead(rec: ParcelRecord, h: Holding): OccRead {
  return occupancyRead(rec, h);
}

/** Leased share of the leasable space: "100%", "92%". */
export function occLabel(r: OccRead): string {
  if (r.fullyLet) return "100%";
  return `${(r.lettableOcc * 100).toFixed(0)}%`;
}

/** Why the two numbers differ, for the cell's tooltip. */
export function occTitle(r: OccRead): string {
  if (!r.remainderSf) return "Leased / leasable area.";
  return `Leased / leasable area. ${sf(r.remainderSf)} is too small to lease; with it, ${(r.occ * 100).toFixed(0)}%, the appraiser's figure.`;
}

/**
 * WHY THERE IS NO `disclosed()` HELPER HERE ANY MORE.
 *
 * There used to be one: it wrapped the seller's disclosure in the shape
 * `holdingNOIYr` expects, so a building on the tape could be priced with the
 * same functions as one you own. Three call sites used it and six did not, and
 * the six went on quoting `noiAfterTaxYr` — the class model, which takes a
 * ParcelRecord and structurally cannot see a rent roll. A helper that half the
 * panel ignores is not a fix; it is a second opinion.
 *
 * So it moved into the engine, where the lender and the comps sheet can reach
 * it too: `disclosureFor` finds what the seller has shown, `asIfOwned` puts it
 * in the shape of a holding, and `inPlace` returns the going-in NOI and the
 * in-place occupancy together with a flag saying whether they are facts or an
 * estimate. `goingIn` below is the thin panel wrapper that resolves the record.
 */

/**
 * THE GOING-IN NUMBERS FOR A BUILDING THE PLAYER IS LOOKING AT, and the flag
 * that says whether they are facts or an estimate.
 *
 * One call, so a panel cannot accidentally quote the market's read on income
 * beside the roll's read on occupancy. `disclosed === false` means nobody has
 * shown you anything, and every label that renders it says so.
 */
export function goingIn(game: GameState, bbl: string, price: number) {
  const parcels = useStore.getState().parcels;
  const rec = parcels ? resolveRec(parcels, game, bbl) : null;
  if (!rec) return { noi: 0, occ: 0, disclosed: false, h: null, rec: null };
  return { ...inPlace(rec, game, bbl, price), rec };
}

/**
 * An appraisal is an opinion with a range. A building you own already carries its appraiser's figure (the year's
 * appraisal of record), so that figure is the middle of its range: a second opinion on it put three values for one
 * building on one page.
 */
export function appraisal(bbl: string, value: number): { lo: number; mid: number; hi: number } {
  const a = appraise(bbl, value);
  if (!useStore.getState().game?.holdings[bbl]) return a;
  return { lo: a.lo * value / a.mid, mid: value, hi: a.hi * value / a.mid };
}
export function band(bbl: string, value: number): string {
  const a = appraisal(bbl, value);
  return `${usd(a.lo)} to ${usd(a.hi)}`;
}
export function apMid(bbl: string, value: number): number {
  return appraisal(bbl, value).mid;
}
/** "Appraised value, Jan 2031": the name and date of the figure (value.ts cityAppraisal). Your own deed is at what you paid until its first January. */
export function appraisedLabel(game: GameState, bbl: string, name = "Appraised value"): string {
  const a = cityAppraisal(game, bbl);
  return a.cost ? "Cost" : `${name}, ${monthLabel(a.m)}`;
}
/** What the market has done since the property was appraised, for a page that sets January's figure beside today's prices. */
export function sinceAppraised(game: GameState, rec: ParcelRecord, bbl: string): string | null {
  const a = cityAppraisal(game, bbl), hist = game.econ.history ?? [];
  // (month 0 holds the opening survey of land, not the market)
  const then = hist.find((h) => h.q >= Math.max(1, a.m)), now = hist[hist.length - 1];
  if (a.cost || !then || !now || now.q <= then.q) return null;
  const moved = (x: number) => `${x < 0 ? "−" : "+"}${Math.abs(x * 100).toFixed(0)}%`, turn = (x: number) => Math.abs(x) >= 0.005;
  if (rec.class === "land" || !(rec.bldgArea > 0)) {
    const land = then.landIdx > 0 ? now.landIdx / then.landIdx - 1 : 0;
    return turn(land) ? `City land prices ${moved(land)} since ${monthLabel(a.m)}` : null;
  }
  const use = dominantUse(rec) as BuiltClass, r0 = then.rent?.[use] ?? 0, r1 = now.rent?.[use] ?? 0, c0 = then.cap?.[use] ?? 0, c1 = now.cap?.[use] ?? 0;
  const rent = r0 > 0 ? r1 / r0 - 1 : 0, cap = c0.toFixed(2) !== c1.toFixed(2);
  if (!turn(rent) && !cap) return null;
  return `Since ${monthLabel(a.m)}: ${[turn(rent) && `city ${useLabel(rec).toLowerCase()} rents ${moved(rent)}`, cap && `cap rate ${c0.toFixed(2)}% to ${c1.toFixed(2)}%`].filter(Boolean).join(", ")}`;
}

/**
 * THE FIRM'S LIFE IN ONE LINE — Books and the game-over card. It was a bare
 * polyline: no scale, no dates, no way to read a value off it, on the one
 * chart every run ends on. Now the ordinary LineChart: a y-axis in dollars,
 * the first and last month, and a hover that names any month on the line.
 */
export function NWChart({ data, height = 120 }: { data: number[]; height?: number }) {
  useNativeReads();
  if (!data || data.length < 2) return null;
  const step = Math.max(1, Math.floor(data.length / 360));
  const pts: number[] = [];
  const at: number[] = [];
  for (let i = 0; i < data.length; i += step) { pts.push(data[i]); at.push(i); }
  if (at[at.length - 1] !== data.length - 1) { pts.push(data[data.length - 1]); at.push(data.length - 1); }
  return (
    <LineChart
      series={[{ label: "Net worth", color: "#b07f1e", pts }]}
      height={height}
      yFmt={usd}
      zeroBase
      xLabels={[monthLabel(0), monthLabel(data.length - 1)]}
      xAt={(i) => monthLabel(at[i] ?? 0)}
    />
  );
}

// ---------------------------------------------------------------- parcel card
/**
 * THE DESKS A BUILDING HAS. The property page grew until it was one scroll of
 * eleven unrelated cards — a rent roll, a mortgage, a wrecking bill and a bid
 * list, all in a column. These are the same cards, sorted by which question
 * you opened the page to ask. The docked panel passes no tab and still gets
 * the lot, because there you are glancing rather than working.
 */

export type PropTab = "summary" | "leasing" | "money" | "ops" | "deal" | "build" | "history";

export function annualPayment(principal: number, ratePct: number, years: number): number {
  const r = ratePct / 100 / 12;
  const n = years * 12;
  if (r <= 0) return principal / years;
  return (principal * r) / (1 - Math.pow(1 + r, -n)) * 12;
}

/**
 * ONE LOAN, TWO LTV NUMBERS, TWO NAMES (playtest F17, 2026-11-27). A desk's
 * ADVANCE is what its sheet lends today (statedLtv: buyQuote.ltvCap,
 * RefiQuote.advanceLtv); its COVENANT is the product's maxLTV, the ceiling the
 * quarterly test breaches on (debt.ts tickLoan, `l > loan.maxLTV`). The
 * acquisition card called both "max LTV" — 64% on one step, 68% on the next,
 * for the same loan. Every desk names the ceiling through this one helper.
 */
/** The loan's LTV ceiling in words. Permanent paper (life company, CMBS,
 *  agency) tests LTV at closing only: no maintenance covenant (debt.ts
 *  LoanProduct.ltvMaintenance), so it must not print as one. */
export function ltvCeilingWord(p: Pick<LoanProduct, "maxLTV"> & { ltvMaintenance?: boolean }): string {
  return p.ltvMaintenance === false ? "LTV tested at closing only" : `max LTV ${Math.round(p.maxLTV * 100)}%`;
}

// Counter an off-market ask at YOUR number. One shot; the deeper the cut,
// the likelier they hang up instead of grumbling.

// The credit window, in words rather than an index nobody can calibrate.
export function creditWord(ci: number): string {
  return ci >= 1.08 ? "loose" : ci >= 0.92 ? "open" : ci >= 0.78 ? "selective" : ci >= 0.62 ? "tight" : "shut";
}

export const real = (nom: number | undefined, cpi: number | undefined) => (nom ?? 1) / (cpi || 1);

/**
 * WHERE A CIVIC WORK STANDS, and how much of it the ground already believes.
 *
 * The lifecycle has four stops — rumoured, funded at the hearing, the last two
 * years of digging, open — and the market prices each one: a leak on the
 * rumour, some at the funding vote, most while the hoardings are up, all of it
 * on opening day. The fractions mirror `transitLift` in engine/demand.ts,
 * which is not exported; they are restated here. If the engine's schedule moves,
 * this must move with it, or the panel quotes a pricing the demand model does
 * not run. (The map has its own three-state `civicStage` for paint — this is
 * the pricing readout, not a second opinion on what to draw.)
 */
export function workStage(
  month: number,
  l: { annM: number; openM: number; rumorM?: number },
): { word: "rumoured" | "funded" | "digging" | "open"; priced: number } {
  if (month >= l.openM) return { word: "open", priced: 1 };
  if (month >= l.openM - 24) return { word: "digging", priced: 0.45 };
  if (month >= l.annM) return { word: "funded", priced: 0.18 };
  // Pre-rumour saves carry works with no rumorM; they load as announced and
  // never render here before their annM, so priced 0 is a dead branch kept
  // for honesty rather than a state a player can see.
  return { word: "rumoured", priced: l.rumorM !== undefined && month >= l.rumorM ? 0.06 : 0 };
}

// Deep links into a desk's views (Players → The street, Markets → Office):
// see ui/deskView.ts.
export { openViewOn, useDeskView } from "@/ui/deskView";

/**
 * A PAGE'S OWN VIEWS, one row, directly under the desk tabs. Every City page
 * that has more than one view uses this, so there is one second-level control
 * in one place rather than button rows, pill rows and lens rows that each page
 * styled for itself.
 */
export function ViewSwitch<T extends string>({ views, on, set, label }: {
  views: readonly { id: T; label: string; n?: number; title?: string }[];
  on: T; set: (v: T) => void; label: string;
}) {
  return (
    <div className="view-switch" role="tablist" aria-label={label}>
      {views.map((v) => (
        <button key={v.id} type="button" role="tab" aria-selected={on === v.id} title={v.title}
          className={"view-chip" + (on === v.id ? " on" : "")} onClick={() => set(v.id)}>
          {v.label}{v.n ? <span className="view-n">{v.n}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function Big({ label, value, bad, warn, title, why }: { label: string; value: string; bad?: boolean; warn?: boolean; title?: string; why?: ReactNode }) {
  useNativeReads();
  const gloss = title ? undefined : glossFor(label);
  return (
    <div className="big-stat" title={title ?? gloss}>
      <div className={"big-label" + (title || gloss ? " has-gloss" : "")}>{label}{why && <> {why}</>}</div>
      {/* A long reading (a band, a label, "3.8 yrs avg") steps down a size
          rather than breaking across two or three lines of a tile. */}
      <div className={"big-value mono" + (bad ? " v-bad" : warn ? " v-warn" : "") + (value.length > 14 ? " big-value-xl" : value.length > 9 ? " big-value-long" : "")}>{value}</div>
    </div>
  );
}

type BlockRead = NonNullable<ReturnType<typeof blockReport>>;
/** Points of demand since the game opened, between the two scores as the page rounds them: 64 to 61 is −3. (28.5 and 28.4 round apart, and are no move.) */
export function demandShift(r: BlockRead): number {
  return Math.abs(r.now - r.open) < 0.5 ? 0 : Math.round(r.now) - Math.round(r.open);
}
/** A lot's demand since the game opened: `46 to 50, heading to 67`. */
export function demandMove(r: BlockRead): string {
  const [open, now, to] = [r.open, r.now, r.to].map(Math.round);
  return `${demandShift(r) ? `${open} to ${now}` : `Unchanged at ${now}`}${Math.abs(r.to - r.now) >= 1 ? `, heading to ${to}` : ""}`;
}
/** What takes it from where it opened to where it is heading, largest first: `Workers +14, shoppers +3, citywide growth −6`. */
export function demandDrivers(r: BlockRead): string {
  const w = r.why;
  const parts: [string, number][] = [["workers", w.offices], ["residents", w.homes], ["shoppers", w.shops], ["public works", w.works],
    ["major employer", w.employer], ["spillover", w.spill], [w.town < 0 ? "citywide growth" : "citywide decline", w.town]];
  const said = parts.filter(([, v]) => Math.abs(v) >= 0.5).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).map(([k, v]) => `${k} ${v > 0 ? "+" : "−"}${Math.round(Math.abs(v))}`).join(", ");
  return said ? said[0].toUpperCase() + said.slice(1) : "None";
}
// Who is within five minutes' walk of the lot, and what that has done to its demand.
export function Neighbourhood({ bbl, block }: { bbl: string; block: string }) {
  useNativeReads();
  const game = useHeldGame(bbl);
  const parcels = useStore((s) => s.parcels);
  // block drift moves without touching the holding — keep this readout live
  useStore((s) => s.game?.blockD?.[block] ?? 0);
  if (!parcels) return null;
  const r = blockReport(game, parcels, block, bbl);
  if (!r) return null;
  const n = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v));
  return (
    <div className="deal" key={bbl}>
      <div className="deal-head">Neighborhood, 5 min walk</div>
      <div className="grid">
        <Row k="Jobs" v={n(r.jobs)} />
        <Row k="Residents" v={n(r.residents)} />
        <Row k="Retail" v={sf(r.amenitySf)} />
        <Row k="Demand since 2000" v={demandMove(r)} strong={demandShift(r) > 0} warn={demandShift(r) < 0} />
        <Row k="Demand drivers" v={demandDrivers(r)} />
        <Row k="Jobs by industry" v={r.trades.map((t) => `${Math.round(t.share * 100)}% ${t.label.toLowerCase()}`).join(", ")} />
        {r.line ? (() => {
          // The report names the strongest work near this block and what it is
          // worth here at full price; the stage and the priced-in fraction
          // live on the work itself, so find it — name plus opening month is
          // identity enough, since no two works share a corridor.
          const line = r.line;
          const kind = line.kind ?? "station";
          const lw = (game.lines ?? []).find((x) => x.name === line.name && x.openM - game.month === line.monthsOut);
          const st = lw ? workStage(game.month, lw) : null;
          const v = !st || !lw
            ? (line.monthsOut > 0
              ? `${line.name} ${kind}, ${Math.max(1, Math.round(line.monthsOut / 12))} yr out`
              : `${line.name} ${kind}, open`)
            : st.word === "open"
              ? `${line.name} ${kind}, open, +${line.pts} demand`
              : `${line.name} ${kind}, ${st.word === "rumoured" ? `rumored, hearing ${monthLabel(lw.annM)}` : `${st.word === "digging" ? "under construction" : st.word}, opens ${monthLabel(lw.openM)}`}`
                + `, +${line.pts} demand once open, ${Math.round(st.priced * 100)}% priced in`;
          return <Row k="Transit" v={v} strong />;
        })() : null}
      </div>
    </div>
  );
}

export function Row({ k, v, strong, bad, warn, title, why, late }: {
  k: ReactNode; v: string; strong?: boolean; bad?: boolean; warn?: boolean; title?: string;
  /** an earlier month's figure, this month's being read (ui/readInTurns.ts): `title` says which */
  late?: boolean;
  /** a WhyButton: the chain behind the number, beside its label */
  why?: ReactNode;
}) {
  useNativeReads();
  // A sentence of a value ("$4.15M total · $1.83M drawn as it rises over ~35
  // mo") wrapped to three ragged lines in the map card's right-hand column.
  // Past a line's worth it is marked long; the narrow card drops it under its
  // label, left-aligned, and the wide desks — where it fits — ignore the mark.
  const long = v.length > 34;
  const gloss = title ? undefined : glossFor(k);
  return (
    <>
      <div className={"k" + (title || gloss ? " has-gloss" : "")} title={title ?? gloss}>{k}{why && <> {why}</>}</div>
      <div className={"v mono" + (strong ? " v-strong" : "") + (bad ? " v-bad" : warn ? " v-warn" : "") + (long ? " v-long" : "") + (late ? " mt-late" : "")} title={title}>{v}</div>
    </>
  );
}

/**
 * THE ONE NUMBER A DESK IS FOR.
 *
 * Every desk in this game prints its facts at one size in one face, which is
 * honest and also means the yield on cost that decides a build, the coverage
 * that decides a refinance and the all-in cost that decides a stack looked
 * exactly like the label beside them. This block is that number, once per
 * desk, large, with the sentence that says which way it cuts. It never
 * replaces the rows underneath it — those are the working — it is the answer.
 */
export function Verdict({ label, value, tone = "flat", note, title }: {
  label: string; value: string; tone?: "good" | "bad" | "warn" | "flat"; note?: ReactNode; title?: string;
}) {
  return (
    <div className={"verdict verdict-" + tone} title={title}>
      <div className="verdict-label">{label}</div>
      <div className="verdict-value mono">{value}</div>
      {note && <div className="verdict-note">{note}</div>}
    </div>
  );
}

/**
 * HOW THE NEXT CHEQUE SPLITS — cash first, then the revolver. Hidden when
 * the whole amount is sitting in the operating account; shown whenever the
 * line is about to move, including a shortfall.
 */
export function LocSplitHint({
  need, game, parcels, allowLoc = true, after,
}: {
  /** the line as this closing leaves it (closingcheck.rs): a new loan cuts the limit it is drawn on */
  after?: { drawn: number; limit: number };
  need: number;
  game: GameState;
  parcels: import("@/data/types").ParcelTable;
  allowLoc?: boolean;
}) {
  useNativeReads();
  const split = locDrawFor(game, parcels, need, { allowLoc });
  if (split.draw <= 0 && split.short <= 0) return null;
  const text = split.short > 0
    ? `Cash ${usd(split.cash)}, credit line ${usd(split.draw)}, ${usd(split.short)} short`
    : `Cash ${usd(split.cash)}, credit line ${usd(split.draw)} at ${split.rate.toFixed(2)}%`;
  const over = after ? after.drawn - after.limit : 0;
  return <div className="hint">{text}{after && split.draw > 0 && split.short <= 0 && <div className={over > 0 ? "neg" : undefined}>After closing: {usd(after.drawn)} drawn, limit {usd(after.limit)}{over > 0 ? `. ${usd(over)} over limit: spare cash goes to repay it, and default interest starts in the 3rd month` : ""}</div>}</div>;
}

export const CONDITION_WORD: Record<string, string> = {
  good: "good", standard: "average", worn: "worn", obsolete: "obsolete",
};

/** What you can spend: with cash below zero, "Available $0" would hide the hole. `have` is null where only cash counts. */
export function purseText(cash: number, have: number | null): string {
  if (cash < 0) return `Cash overdrawn ${usd(-cash)}${have !== null && have > 0 ? `, available credit ${usd(have)}` : ""}`;
  return have === null ? `Cash ${usd(cash)}` : `Cash and credit ${usd(Math.max(0, have))}`;
}

/**
 * WHY THE BUTTON IS GREY, ON THE PAGE. A cash-gated action used to grey out
 * with its reason in a tooltip (or none), so the player had to hover to ask.
 * Renders nothing when the money is there.
 */
export function ShortBy({ need, have, cash = false }: { need: number; have: number; cash?: boolean }) {
  const inCash = useStore((s) => s.game?.cash ?? 0);
  if (have >= need) return null;
  return (
    <span className="hint short-by">
      {`Need ${usd(need)}. ${inCash < 0 ? purseText(inCash, cash ? null : have) : `${cash ? "Cash" : "Cash and credit"} ${usd(Math.max(0, have))}`}.`}
    </span>
  );
}

type ForSale = GameState["listings"][number];
/** A lender sells it. The register still names the borrower, so that owner's name, books and manner are not the seller's. */
export const lenderSells = (li: ForSale | undefined): boolean => !!li?.receiverFor && !li.sellerId;
/** What stands behind a "receiver" sale: a building the lender took back, a failed firm's own (deadfirm.rs), one whose owner fell behind on its loan and still holds it (listings.rs), or a building sold for investors or by the receiver of a stopped job, no lender's (winddown.rs). */
export const bankSale = (l: Pick<ForSale, "sellerId" | "reoBook" | "reoSurplus">): "taken" | "failed" | "behind" | "wound up" =>
  l.sellerId ? "failed" : l.reoSurplus?.owner.startsWith("x:") ? "wound up" : l.reoBook !== undefined || l.reoSurplus !== undefined ? "taken" : "behind";
