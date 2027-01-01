/**
 * EVERY NUMBER DRILLS (PLAN R3, BUILD_SPEC 4.2).
 *
 * A drill is the figure's inputs and the arithmetic, read from the same
 * engine functions the figure itself came from. If the engine does not
 * compute a line, the line is not here.
 */
import { cashInterestMonthly } from "@/iface/gen/lenders";
import { fundLive } from "@/ui/kit/Owner";
import { fundFeeMonthly } from "@/iface/gen/fund";
import type { BuiltClass, GameState, Holding } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { monthLabel } from "@/shared/types";
import { apMid, appraisal, appraisedLabel } from "@/ui/panels/shared";
import { capRateFor, incomeValueAsIs, initialCondition, inPlace, landRead, cityAppraisal, marketRentPsfYr, operatingStatement, ownedHoldingNoiYr, resolveRec } from "@/iface/gen/value";
import { replacementCost } from "@/iface/gen/dev";
import { capReadLine } from "@/iface/gen/propmarket";
import { buildBalanceSheet } from "@/iface/gen/books";
import { firmOverheadMonthly, portfolioMonthlyCF } from "@/iface/gen/sim";
import { occupancyRead, portfolioOccupancy } from "@/iface/gen/leasing";
import { dscrNow, dscrNowLabel, lastNoi, lenderTest } from "@/ui/dscrNow";
import { standingOf } from "@/ui/derive";
import { buildModel } from "@/ui/vitals/Waterfall";
import { useStore } from "@/state/store";
import { floorsOf, usd, pct, sf } from "@/ui/format";
import { openViewOn } from "@/ui/deskView";
import { debtBook } from "./derive";

export type DrillKey = "cash" | "debt" | "nw" | "cf" | "rank" | "occ" | "rate" | "noi" | "cap" | "value" | "land" | "rent" | "dscr";
export type Tone = "pos" | "neg";
export interface DrillRow { label: string; value: string; tone?: Tone; strong?: boolean }
export interface DrillResult {
  title: string;
  total: string;
  rows: DrillRow[];
  formula?: string;
  series?: { label: string; pts: number[] };
  link?: { label: string; go: () => void };
}
export type DrillArgs = { bbl?: string; price?: number } & Record<string, unknown>;

const neg = (n: number): DrillRow["tone"] => (n < 0 ? "neg" : undefined);
const row = (label: string, n: number, opts: Partial<DrillRow> = {}): DrillRow => ({ label, value: usd(n), tone: neg(n), ...opts });
const st = () => useStore.getState();
const addr = (p: ParcelTable, bbl: string) => p[bbl]?.address ?? bbl;

function recOf(g: GameState, p: ParcelTable, bbl?: string) {
  if (!bbl) return null;
  const rec = resolveRec(p, g, bbl);
  if (!rec) return null;
  const h: Holding | undefined = g.holdings[bbl];
  return { rec, h, cond: h?.condition ?? initialCondition(rec) };
}

const WINNER = { builder: "a builder", holder: "an investor", sales: "comparable sales", texture: "opening prices" };
const none = (title: string): DrillResult => ({ title, total: "None", rows: [] });

export const DRILLS: Record<DrillKey, (g: GameState, p: ParcelTable, a: DrillArgs) => DrillResult> = {
  cash(g, p) {
    const m = buildModel(g, st().prevForDigest, p);
    return {
      title: "Cash",
      total: usd(g.cash),
      rows: [...m.cashRows.map((r) => row(r.label, r.amount)), row("Change · " + m.windowLabel, m.cashNet, { strong: true })],
      link: { label: "Books", go: () => st().setPage("books", "Cash flow") },
    };
  },

  debt(g, p) {
    const b = debtBook(g);
    return {
      title: "Debt",
      total: usd(b.total),
      rows: [
        ...b.rows.map((r) => ({
          label: `${r.bbl ? addr(p, r.bbl) : r.lender} · ${r.kind === "mezz" ? "mezzanine" : r.kind}`,
          value: `${usd(r.balance)} · ${pct(r.rate)}${r.maturesM !== undefined ? " · " + monthLabel(r.maturesM) : ""}`,
        })),
        row("Due within 3 years", b.wall, { strong: true }),
      ],
      link: { label: "Loans", go: () => st().setPage("debt", "Loan by loan") },
    };
  },

  nw(g, p) {
    const b = buildBalanceSheet(g, p);
    const rows: DrillRow[] = [];
    for (const [cls, v] of Object.entries(b.byClass)) rows.push(row(`${cls === "multifamily" ? "Apartments" : cls[0].toUpperCase() + cls.slice(1)} · ${v.n}`, v.gross));
    if (b.landOnly) rows.push(row(`Land · ${b.landCount}`, b.landOnly));
    if (b.cip) rows.push(row(`Under construction · ${b.cipN}`, b.cip));
    if (b.notesVal) rows.push(row(`Loans you own · ${b.noteCount}`, b.notesVal));
    if (b.fundInterest) rows.push(row("Your fund share", b.fundInterest));
    rows.push(row("Cash", b.cash));
    rows.push(row("Everything you own", b.totalAssets, { strong: true }));
    rows.push(row("Mortgages", -b.mortgages));
    if (b.cipDebt) rows.push(row("Construction loans", -b.cipDebt));
    if (b.mezz) rows.push(row("Mezzanine loans", -b.mezz));
    if (b.facility) rows.push(row("Portfolio facility", -b.facility));
    if (b.locBal) rows.push(row("Line of credit", -b.locBal));
    if (b.partners) rows.push(row("Partners' share", -b.partners));
    if (b.deposits) rows.push(row("Tenant deposits", -b.deposits));
    rows.push(row("Everything you owe", -b.totalLiab, { strong: true }));
    return {
      title: "Net worth",
      total: usd(b.equity),
      rows,
      formula: "what you own less what you owe",
      series: { label: "Net worth", pts: (g.nwHistory ?? []).slice(-60) },
      link: { label: "Balance sheet", go: () => st().setPage("books", "Balance sheet") },
    };
  },

  cf(g, p) {
    const fee = fundFeeMonthly(g) * 12;
    const prop = portfolioMonthlyCF(g, p) * 12 - fee;
    const ga = firmOverheadMonthly(g, p) * 12, earned = cashInterestMonthly(g, g.cash) * 12;
    const m = buildModel(g, st().prevForDigest, p);
    return {
      title: "Yearly cash flow",
      total: usd(prop + fee + earned - ga),
      rows: [
        row(fundLive(g) ? "Your share of buildings, after loans" : "Buildings after loans", prop),
        ...(fee ? [row("Fund management fee", fee)] : []),
        row("Interest earned", earned),
        row("Firm overhead", -ga),
        { label: "Cash · " + m.windowLabel, value: "", strong: true },
        ...m.cashRows.map((r) => row(r.label, r.amount)),
      ],
      formula: "what the buildings leave after loan payments, less overhead, over 12 months",
      link: { label: "Books", go: () => st().setPage("books", "Cash flow") },
    };
  },

  rank(g, p) {
    if (!(g.rivals?.length)) return none("Rank");
    const s = standingOf(g, p);
    return {
      title: "Rank",
      total: `${s.rank} of ${s.of}`,
      rows: [
        row("Your net worth", s.equity, { strong: true }),
        row(`First · ${s.leader.name}`, s.leader.eq),
        ...(s.above ? [row(`Just above you · ${s.above.name}`, s.above.eq)] : []),
        row("Typical competitor", s.medianRival),
      ],
      link: { label: "Competitors", go: () => st().setPage("players") },
    };
  },

  occ(g, p) {
    const o = portfolioOccupancy(g, p);
    if (!o) return none("Occupancy");
    const rows: DrillRow[] = [];
    for (const h of Object.values(g.holdings)) {
      const rec = resolveRec(p, g, h.bbl);
      if (!rec || rec.class === "land" || !rec.bldgArea || h.groundLeased || g.merged?.[h.bbl]) continue;
      const r = occupancyRead(rec, h);
      rows.push({ label: addr(p, h.bbl), value: `${(r.lettableOcc * 100).toFixed(0)}%`, tone: r.lettableOcc < 0.75 ? "neg" : undefined });
    }
    rows.sort((a, b) => parseFloat(a.value) - parseFloat(b.value));
    rows.push({ label: "Leased", value: sf(o.leasedSf), strong: true }, { label: "Could be leased", value: sf(o.lettableSf), strong: true });
    return {
      title: "Occupancy",
      total: `${(o.occ * 100).toFixed(1)}%`,
      rows,
      formula: "leased space ÷ space that can be leased",
      link: { label: "Leasing", go: () => { openViewOn("leasing", "vacant"); st().setPage("leasing"); } },
    };
  },

  rate(g, _p, a) {
    const e = g.econ;
    const hist = e.history ?? [];
    const ln = a.bbl ? g.holdings[a.bbl]?.loan : undefined;
    return {
      title: ln ? "Rate" : "Base rate",
      total: pct(ln ? ln.ratePct : e.indexRate),
      rows: [
        { label: "Base rate", value: pct(e.indexRate), strong: true },
        { label: "SOFR", value: pct(e.shortIndex ?? e.indexRate) },
        { label: "Policy rate", value: pct(e.nat?.policy ?? e.indexRate) },
        { label: "Market phase", value: String(e.phase) },
        ...(ln ? [
          { label: ln.floating ? "Lender adds" : "Kind", value: ln.floating ? pct(ln.spread) : "Fixed rate" },
          { label: "Your rate", value: pct(ln.ratePct), strong: true },
        ] : []),
      ],
      series: { label: "Base rate", pts: hist.slice(-120).map((h) => h.indexRate ?? NaN).filter(Number.isFinite) },
      link: { label: "Markets", go: () => st().setPage("economy") },
    };
  },

  noi(g, p, a) {
    const r = recOf(g, p, a.bbl);
    if (!r || !a.bbl) return none("NOI");
    const price = a.price ?? cityAppraisal(g, a.bbl).v;
    const ip = inPlace(r.rec, g, a.bbl, price);
    if (r.h && !r.h.groundLeased) {
      const os = operatingStatement(r.rec, g.econ, r.h, g.month);
      return {
        title: "NOI a year",
        total: usd(ownedHoldingNoiYr(g, p, r.h)),
        rows: [
          row("Base rent", os.baseRent),
          row("Costs tenants repay", os.recoveredOpex),
          row("Tax tenants repay", os.recoveredTax),
          row("All income", os.egi, { strong: true }),
          row("Running costs", -os.opex),
          row("Management", -os.mgmt),
          row("Repair reserve", -os.reserve),
          row("Property tax", -os.tax),
          ...(os.groundRent ? [row("Ground rent", -os.groundRent)] : []),
          row("NOI today", os.noi, { strong: true }),
          ...(os.freeRent ? [row("Free rent", os.freeRent)] : []),
          row("NOI as signed", ip.noi, { strong: true }),
        ],
        formula: "all income less running costs, management, repairs and tax",
        link: { label: "Rent roll", go: () => st().openProperty(a.bbl!, "leasing") },
      };
    }
    return {
      title: "NOI a year",
      total: usd(ip.noi),
      rows: [
        row("NOI today", ip.noi, { strong: true }),
        { label: "Occupancy", value: `${(ip.occ * 100).toFixed(0)}%` },
        { label: "Tenant list", value: ip.disclosed ? "from the seller" : "estimated" },
        row("Price", price),
        { label: "Cap rate", value: price > 0 ? pct((ip.noi / price) * 100) : "None", strong: true },
      ],
      formula: "NOI ÷ price = cap rate",
    };
  },

  cap(g, p, a) {
    const r = recOf(g, p, a.bbl);
    if (!r || !a.bbl) return none("Cap rate");
    const price = a.price ?? cityAppraisal(g, a.bbl).v;
    const ip = inPlace(r.rec, g, a.bbl, price);
    const mkt = capRateFor(r.rec, g.econ, r.cond);
    return {
      title: "Cap rate",
      total: price > 0 ? pct((ip.noi / price) * 100) : "None",
      rows: [
        row("NOI", ip.noi),
        row("Price", price),
        { label: "Market cap rate", value: pct(mkt), strong: true },
        // where the market cap comes from: the class's closed deals (propmarket.ts)
        ...(r.rec.class !== "land" ? [{ label: "From recent sales", value: capReadLine(g.econ, r.rec.class as BuiltClass) ?? "None" }] : []),
      ],
      formula: "NOI ÷ price",
    };
  },

  value(g, p, a) {
    const r = recOf(g, p, a.bbl);
    if (!r || !a.bbl) return none("Value");
    const raw = cityAppraisal(g, a.bbl).v, mark = apMid(a.bbl, raw);
    const ip = inPlace(r.rec, g, a.bbl, mark);
    const band = appraisal(a.bbl, raw);
    const rc = replacementCost(r.rec, g.econ);
    return {
      title: "Value",
      total: usd(mark),
      rows: [
        row("NOI", ip.noi),
        { label: "Market cap rate", value: pct(capRateFor(r.rec, g.econ, r.cond)) },
        row("Value by income, today", incomeValueAsIs(r.rec, g.econ, r.cond)),
        { label: "Appraisal range", value: `${usd(band.lo)} to ${usd(band.hi)}` },
        ...(rc ? [row("Replacement cost", rc), { label: "Value ÷ cost", value: `${(mark / rc).toFixed(2)}x` }] : []),
        row(appraisedLabel(g, a.bbl), mark, { strong: true }),
      ],
      link: r.h ? { label: "Money tab", go: () => st().openProperty(a.bbl!, "money") } : undefined,
    };
  },

  land(g, p, a) {
    const r = recOf(g, p, a.bbl);
    if (!r || !a.bbl) return none("Land value");
    const lr = landRead(r.rec, g.econ);
    const s = lr.scheme;
    const lot = r.rec.lotArea, at = cityAppraisal(g, a.bbl);
    return {
      title: "Land value",
      total: usd(at.land * lot),
      rows: [
        { label: `Land $/sf, appraised ${monthLabel(at.landM)}`, value: `$${at.land.toFixed(0)}`, strong: true },
        ...(s ? [
          { label: "Priced as", value: `${s.use === "multifamily" ? "apartments" : s.use} · ${floorsOf(s.floors)} · ${Math.round(s.coverage * 100)}% of the lot` },
          { label: "Finished $/sf", value: `$${s.valuePsf.toFixed(0)}` },
          { label: "Cost $/sf", value: `$${s.costPsf.toFixed(0)}` },
          { label: "Left for land", value: `$${s.psf.toFixed(0)}` },
        ] : []),
        { label: "Builder pays today", value: `$${lr.builder.toFixed(0)}/sf`, tone: lr.winner === "builder" ? "pos" : undefined },
        { label: "Investor pays today", value: `$${lr.holder.toFixed(0)}/sf`, tone: lr.winner === "holder" ? "pos" : undefined },
        { label: "Comparable sales", value: `$${(lr.sales ?? 0).toFixed(0)}/sf · ${(lr.salesW ?? 0).toFixed(1)} sales`, tone: lr.winner === "sales" ? "pos" : undefined },
        // only an older game still carries these: a new one opens on the bids
        ...(lr.seedW ? [{ label: "Opening prices", value: `$${lr.texture.toFixed(0)}/sf · ${lr.seedW.toFixed(1)} sales`, tone: lr.winner === "texture" ? "pos" as const : undefined }] : []),
        { label: "Highest today", value: WINNER[lr.winner], strong: true },
        { label: "Lot", value: sf(lot) },
      ],
      formula: "left for land = finished value less cost and profit, per sf of land. Appraised each January",
      link: r.h ? { label: "Build tab", go: () => st().openProperty(a.bbl!, "build") } : undefined,
    };
  },

  rent(g, p, a) {
    const r = recOf(g, p, a.bbl);
    if (!r || !a.bbl) return none("Rent");
    const mkt = marketRentPsfYr(r.rec, g.econ, r.cond);
    // Yours: the roll. For sale: the roll the seller discloses (inPlace), if any.
    const h = r.h ?? inPlace(r.rec, g, a.bbl, a.price ?? cityAppraisal(g, a.bbl).v).h;
    const ten = h?.tenants ?? [];
    const rows: DrillRow[] = ten
      .slice()
      .sort((x, y) => y.sf - x.sf)
      .slice(0, 14)
      .map((t) => ({ label: t.name, value: `$${t.rentPsf.toFixed(2)} · ${sf(t.sf)} · ${monthLabel(t.endM)}`, tone: t.rentPsf < mkt * 0.9 ? "neg" : undefined }));
    const leased = ten.reduce((s0, t) => s0 + t.sf, 0);
    const avg = leased > 0 ? ten.reduce((s0, t) => s0 + t.sf * t.rentPsf, 0) / leased : null;
    if (avg !== null) rows.push({ label: "Your average", value: `$${avg.toFixed(2)}`, strong: true });
    rows.push({ label: "Market rent", value: `$${mkt.toFixed(2)}`, strong: true });
    return {
      title: "Rent / sf",
      total: avg !== null ? `$${avg.toFixed(2)}` : `$${mkt.toFixed(2)}`,
      rows,
      series: { label: "Market rent", pts: (g.econ.history ?? []).slice(-60).map((x) => x.rent?.[r.rec.class as keyof NonNullable<typeof x.rent>] ?? NaN).filter(Number.isFinite) },
      link: r.h ? { label: "Rent roll", go: () => st().openProperty(a.bbl!, "leasing") } : undefined,
    };
  },

  dscr(g, p, a) {
    const r = recOf(g, p, a.bbl);
    if (!r || !r.h?.loan) return none("DSCR");
    const d = dscrNow(r.rec, g, r.h), noi = lastNoi(r.h), test = lenderTest(r.rec, g, r.h);
    return {
      title: dscrNowLabel(r.h),
      total: d === null ? "None" : `${d.toFixed(2)}x`,
      rows: [
        ...(noi !== null ? [row("NOI, last month", noi)] : []),
        row("Debt service/mo", -r.h.loan.monthlyPmt),
        { label: test?.label ?? "Lender's test", value: test ? `${test.words}, ${test.when}` : "No DSCR covenant", tone: test?.failing ? "neg" : undefined, strong: true },
        { label: "Rate", value: pct(r.h.loan.ratePct) },
      ],
      link: { label: "Money tab", go: () => st().openProperty(a.bbl!, "money") },
    };
  },
};
