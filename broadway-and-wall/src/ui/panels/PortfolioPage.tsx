import { HistoricChip } from "@/ui/kit/Historic";
import { SearchBox } from "@/ui/kit/Icon";
import { dueWords } from "@/ui/workoutDate";
import { chargeWords, inPlaceCover } from "@/ui/loanCharges";
import { costPaid } from "@/shared/value";
import { OwnerMark, fundName, fundPart, purseWords } from "@/ui/kit/Owner";
import { useState, useMemo, Fragment, type ReactElement } from "react";
import { derive } from "@/ui/derive";
import Slider from "@/ui/Slider";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import type { BuiltClass, GameState, Holding } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import type { PropertyTab } from "@/state/store";
import { buildDocket, type DocketItem } from "@/ui/docket/build";
import { deedMark, deedDebtService, deedSheet, returnsSoFar, rollRead } from "@/ui/deedMarks";
import { useSort } from "@/ui/kit/sort";
import { keepOrder } from "@/ui/listOrder";
import { openViewOn } from "@/ui/deskView";
import { AskRow } from "@/ui/panels/file/Sale";
import { Menu, type MenuItem } from "@/ui/kit/Menu";
import { useColumns, ColumnsMenu, type Choice } from "@/ui/kit/Columns";
import { KeyFigures } from "@/ui/kit/KeyFigures";
import { OneWarning, type Warn } from "@/ui/kit/OneWarning";
import { resolveRec, isLeasedFee, flatsRollPsf, rentableSf, useRentableSf, scoreParts } from "@/iface/gen/value";
import { demandNow } from "@/iface/gen/demand";
import { unitStatus, portfolioOccupancy, walt } from "@/iface/gen/leasing";
import { payoffQuote } from "@/iface/gen/notes";
import { fundableNow } from "@/iface/gen/credit";
import { paydownDue } from "@/iface/gen/debt";
import { dscrNow, lenderTest, uncovered, type LenderTest } from "@/ui/dscrNow";
import { portfolioQuote, portfolioSettlement, onFundBook } from "@/iface/gen/portfolio";
import { taxAppealQuote } from "@/iface/gen/tax";
import { facilityMetrics } from "@/iface/gen/facility";
import type { PortfolioQuote, PortfolioSettlement } from "@/shared/engineTypes";
import { FACILITY_MIN_ASSETS } from "@/shared/facility";
import { usd, usdExact, usdShort, usdSigned, capFirst, pctSigned, cover as coverFmt} from "@/ui/format";
import { ListSection, GroundLeaseSection } from "@/ui/panels/AcquireDesk";
import { openPool } from "@/ui/panels/DebtPage";
import { AssembleSection, canAssembleFromBook } from "@/ui/panels/PropertyDesks";
import { siteDeeds } from "@/iface/gen/actions";
import { useLabel, devUseLabel, occRead, occLabel, Row } from "@/ui/panels/shared";
import { mixFor } from "@/ui/kit/scheme";
import { Gloss, glossFor } from "@/ui/Glossary";
import { Concentration } from "@/ui/rollups/Concentration";
import { ExitsRecord } from "@/ui/rollups/ExitsRecord";
import { whyNoSale } from "@/ui/panels/file/read";
import { PackageBids } from "@/ui/panels/PackageBids";
import "@/ui/cleanup-portfolio.css";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion } from "@/iface/runtime";

/** A portfolio this long has a filter over its table. */
const FILTER_FROM = 6;
/** The book's columns, in order. What decides which building to open next is on; the rest are one click away. */
const COLS: Choice[] = [
  { id: "cls", label: "Type" }, { id: "area", label: "GSF", off: true }, { id: "occ", label: "Occupancy" },
  { id: "rent", label: "Rent/sf", off: true }, { id: "mkt", label: "Market rent/sf", off: true },
  { id: "noi", label: "NOI/yr" }, { id: "v", label: "Value" }, { id: "cost", label: "Cost", off: true }, { id: "debt", label: "Debt", off: true },
  { id: "dscr", label: "DSCR" }, { id: "cf", label: "Cash flow/mo" }, { id: "walt", label: "WALT", off: true },
  { id: "dmd", label: "Demand", off: true }, { id: "score", label: "Score", off: true }, { id: "trend", label: "24 mo trend lines", off: true },
];
/** Nothing picked: the package desk then shows only a sale already running. */
const NO_ROWS: string[] = [];

/** Worth a line under the address: the lender's test is failing or close, or last month was under the minimum and the test's twelve
 *  months do not show it yet. The column alone reads fine in the first case. */
const testNote = ({ test, dscr: d }: { test: LenderTest | null; dscr: number | null }): LenderTest | null =>
  test && (test.close || (d !== null && d < test.min)) ? test : null;
/** Neither last month nor the test shows it yet: the leases in place are under the minimum (the building's debt card says the same). */
function fallenCover(r: { h: Holding; noi: number; test: LenderTest | null; dscr: number | null }): boolean {
  const now = inPlaceCover(r.h.loan, r.noi);
  return !!r.test && !r.test.under && now !== null && now < r.test.min && !(r.dscr !== null && r.dscr < r.test.min);
}

export function PortfolioPage() {
  useNativeReads();
  const parcels = useStore((s) => s.parcels)!;
  const game = useStore((s) => s.game)!;
  const adjacency = useStore((s) => s.adjacency);
  const setPage = useStore((s) => s.setPage);
  // Child deeds of an assemblage keep a $0 holding for title — they are not
  // separate assets. Show the site once, under the parent.
  const holdings = Object.values(game.holdings).filter((h) => !game.merged?.[h.bbl]);
  const snooze = useStore((s) => s.docketSnooze);
  const docket = useMemo(() => buildDocket(game, parcels, snooze), [nativeReadsVersion(), game, parcels, snooze]);
  const { delistSale } = useStore.getState();
  // (with a filter or a notice's list on, Next and Previous on the building go through the rows shown)
  const open = (bbl: string, tab: PropertyTab = "summary") => { keepOrder(game, among || only.alarm || type ? listed.map((r) => r.h.bbl) : []); useStore.getState().openProperty(bbl, tab); };
  // The ask you are about to name, per row. See ListSection.
  const [listRow, setListRow] = useState<string | null>(null);
  // Vacant dirt: offer a ground lease from the row — same reach as List / Refi.
  const [glRow, setGlRow] = useState<string | null>(null);
  // Fold contiguous vacant lots from the book — same desk as Property → Build,
  // without leaving the portfolio when you notice two addresses that touch.
  const [assembleRow, setAssembleRow] = useState<string | null>(null);
  // Sort the book by value or by income. "By income" is the top-earners view:
  // the fifty best income producers, ranked — the question every owner asks
  // of a big book is "what is actually carrying this firm."
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: "v", dir: -1 });
  // THE BUNDLE. Ticking buildings here is how you assemble a portfolio trade;
  // see engine/portfolio.ts for why the sum of the parts is not the price.
  const [bundling, setBundling] = useState(false);
  const [bundle, setBundle] = useState<string[]>([]);
  const [only, setOnly] = useState({ type: "", alarm: false, q: "", common: "" });
  // a long book picks buildings for any of the group's actions; the package is one of them, and its desk opens when asked
  const [packaging, setPackaging] = useState(false);
  const [working, setWorking] = useState(false);
  const cols = useColumns("portfolio", COLS);
  if (!holdings.length && !Object.keys(game.developments).length) {
    return (
      <div>
        <div className="deal">
          <div className="deal-head">No properties owned</div>
          <button className="btn btn-buy" onClick={() => setPage("market")}>View properties for sale</button>
        </div>
        {/* An empty book is not an empty history — a firm that has sold out
            of everything still has its record, and this page is where the
            record lives (nothing at all before the first sale). */}
        <ExitsRecord />
        {(game.exits?.length ?? 0) > 0 && <button type="button" className="linkish" onClick={() => setPage("firm")}>Track record</button>}
      </div>
    );
  }
  // THE BOOK, ONCE PER STATE (ui/derive): every deed marked, its debt walked
  // and its occupancy read — kept across visits and re-sorts in the same month.
  const book = derive(game, "portfolio.rows", () => {
  let totV = 0, totD = 0;
  const pool = game.facility ? facilityMetrics(game, parcels) : null;
  const rows = holdings.map((h) => {
    const rec = resolveRec(parcels, game, h.bbl);
    const fee = isLeasedFee(h);
    const mark = deedMark(game, parcels, h.bbl);
    // a job's money counts with the lot, and its loan with the debt, as the balance sheet has them
    const { value: v, debt, cost } = deedSheet(game, parcels, h.bbl);
    // Deed NOI — building roll or ground coupon. Same number the header CF
    // annualises (before firm-level construction / facility / revolver).
    const noi = mark.noi;
    // Facility replaces the deed mortgage — allocated share is the lien that
    // still sits on this row once the pool is papered.
    // Mortgage, mezz and this row's share of a pooled facility — the same
    // walk the map's hover card reads (deedDebtService).
    const { dsMo } = deedDebtService(game, parcels, h.bbl);
    const cf = noi / 12 - dsMo;
    // Lessee's tower is not your occupancy — do not paint 0% on a coupon bond.
    //
    // THE SAME OCCUPANCY THE TOP BAR AND LEASING QUOTE. This row divided let
    // feet by ALL rentable feet (`physicalOcc`) while the top bar and every
    // Leasing row divide by LETTABLE feet — rentable less the remainder too
    // small to demise. A building Leasing called "fully let · 1,300 sf
    // unlettable" printed 94% here, and a book the header put at 96% listed
    // rows that never reached it. The owner noticed: "occupancy on the top
    // panel doesn't match the portfolio." One reader, `occupancyRead`, and
    // the same label and tooltip Leasing uses, so the remainder is explained
    // where it is subtracted rather than silently counted as vacancy.
    const or = fee || !rec || rec.class === "land" || !rec.bldgArea ? null : occRead(rec, h);
    const occ = or ? or.lettableOcc : 0;
    totV += v; totD += debt;
    const dv = game.developments[h.bbl];
    // EVERY COLUMN NEEDS A VALUE TO SORT ON, so the ones that used to be
    // computed inside the cell are computed here instead. That is also why
    // several of them were impossible to sort by: they did not exist until the
    // row was already being drawn.
    const roll = fee || !rec ? { leasedSf: 0, rentYr: 0, psf: 0, mktPsf: 0 } : rollRead(game, rec, h);
    // CONTRACT RENT, OR NOTHING. Vacant commercial used to fall through to
    // `managedRentPsfYr` — the asking number — so a dark office printed
    // $25.45/sf in the rent column with 0/1 spaces and 0% occupancy. That
    // column is "average contract rent across the rent roll". No tenant,
    // no contract, no rent. Occupied flats have no named roll and still
    // collect, so they keep the achieved figure.
    // THE FLATS COUNT AT THE RENT THEY PAY (owner, 2026-11-30): their leased
    // feet enter the average at flatsRollPsf, the figure the operating
    // statement bills, beside any commercial leases on the same building.
    // (rollRead, the one Leasing and Markets read)
    // No feet let, no contract rent: the ask is not a rent (the cell is blank).
    const rentPsf = rec?.class === "land" ? 0 : roll.psf;
    const u = !fee && rec && rec.bldgArea ? unitStatus(rec, h, game.month) : null;
    return {
      h, rec, v, noi, cf, occ, or,
      addr: rec?.address ?? h.bbl,
      cls: fee ? "Leased land" : dv ? devUseLabel(dv.use, dv.mix, dv.floors) : (rec ? useLabel(rec) : ""),
      area: fee ? 0 : (rec?.bldgArea ?? 0),
      spaces: u ? u.leased : -1,
      rentPsf,
      rentYr: roll.rentYr, leasedAll: roll.leasedSf, mktPsf: roll.mktPsf,
      cost,
      // WHAT YOU PAID, PER FOOT. Every other price in this business is quoted
      // per square foot — rent, NOI, value, replacement cost — and the one
      // number the book kept in whole dollars was the one you compare all of
      // them against. Land has no building to divide by, and a lot bought for
      // its dirt does not have a basis per foot of anything; it sorts last.
      basisPsf: rec && rec.bldgArea > 0 ? costPaid(h) / rec.bldgArea : 0,
      // COVERAGE AND TERM, the two numbers a lender reads first — the
      // last month's DSCR (mortgage only, as the building file prints it)
      // and `walt`, the same readers the new shell's holdings table uses.
      // DEMAND AND THE BUILDING'S SCORE, BACK ON THE BOOK (owner, 2026-12-01):
      // the location's demand (demand.ts demandNow) and the score a tenant
      // shops on (value.ts scoreParts, the For sale table's own), so the book
      // reads against the tape without opening each file.
      dmd: rec ? demandNow(game, rec) : -1,
      score: rec && !fee && rec.class !== "land" && rec.bldgArea > 0 ? scoreParts(rec, game.econ, undefined, h.condIdx).score : -1,
      // a building in the portfolio facility has no loan of its own: the lender reads the facility's buildings together
      dscr: rec && !fee && h.loan ? dscrNow(rec, game, h) : pool && game.facility!.bbls.includes(h.bbl) ? pool.dscr : null,
      test: rec && !fee ? lenderTest(rec, game, h) : null,
      walt: !fee && h.tenants.length ? walt(h, game.month) : null,
      gain: v - cost,
      debt,
      equity: v - debt,
      ds: dsMo,
    };
  });
  return { rows, totV, totD };
  }, [parcels]);
  const { totV, totD } = book;
  // sorted below, in place: a copy, so the cached order is never disturbed
  const rows = [...book.rows];
  type PRow = (typeof rows)[number];
  // THE BOOK SORTS BY ITS OWN COLUMNS. It had two buttons — by value, by income
  // — and a top-50 slice on one of them. Anything else you wanted to rank the
  // book by (worst occupancy, biggest gain, heaviest debt service) meant reading
  // sixteen columns by eye.
  const dir = sort.dir;
  const cmp = (a: PRow, b: PRow) => {
    const k = sort.key as keyof PRow;
    const av = a[k], bv = b[k];
    // a blank (no loan, no lease) sorts last either way
    if (av === null || bv === null) return av === bv ? 0 : av === null ? 1 : -1;
    if (typeof av === "string" || typeof bv === "string") {
      return String(av).localeCompare(String(bv)) * dir;
    }
    return ((av as number) - (bv as number)) * dir;
  };
  rows.sort(cmp);
  const ranked = sort.key === "noi" && sort.dir === -1;
  const shown = COLS.filter((c) => c.id !== "trend" && cols.has(c.id)), trends = cols.has("trend");
  // The address, the row's menu, and extra lead cells when ranking or bundling.
  const bookCols = 2 + shown.length + (ranked ? 1 : 0) + (bundling ? 1 : 0);
  // ONE TYPE, OR ONLY WHAT NEEDS YOU: an answer owed, money lost or a test failed
  const types = [...new Set(rows.map((r) => r.cls))].sort();
  const type = types.includes(only.type) ? only.type : "";
  const alarm = (r: PRow) => !!needs.get(r.h.bbl)?.some((n) => n.answer) || !!game.workouts?.[r.h.bbl] || !!r.h.loan?.sweep
    || !!testNote(r)?.failing || fallenCover(r) || uncovered(r.dscr) || r.cf < 0;
  // NEEDS YOU (UI_IMPROVEMENTS_PLAN §5): the map docket's own rows, by building
  // One row of the docket that names most of the book ("Parts due at 17 buildings") is no warning on any one of them:
  // it is said once, over the table (DECLUTTER.md rule 4).
  // Worn parts and empty space only: no cash for repairs stays on its rows.
  const common = docket.filter((it) => /^(parts|vacant)-fold/.test(it.key) && (it.bbls?.length ?? 0) > Math.max(3, rows.length / 2));
  const among = common.find((it) => it.key === only.common)?.bbls;
  const needs = needsByBbl(docket.filter((it) => !common.includes(it)));
  const long = rows.length >= FILTER_FROM, needle = long ? only.q.trim().toLowerCase() : "";
  const listed = rows.filter((r) => (!type || r.cls === type) && (!only.alarm || alarm(r)) && (!among || among.includes(r.h.bbl))
    && (!needle || r.addr.toLowerCase().includes(needle) || (r.rec?.districtName ?? "").toLowerCase().includes(needle) || r.h.tenants.some((t) => t.name.toLowerCase().includes(needle))));
  const schemes = holdings.filter((h) => h.devDraft && !game.developments[h.bbl]);
  const assessmentWatch = holdings.flatMap((h) => {
    const q = taxAppealQuote(game, parcels, h.bbl);
    const rec = resolveRec(parcels, game, h.bbl);
    return q && q.worth > 0 && rec ? [{ bbl: h.bbl, address: rec.address, ...q }] : [];
  }).sort((a, b) => b.worth - a.worth);
  // One header cell, the same idiom the Marketplace tape uses. `desc` is the
  // direction a column WANTS on first click: money and area read biggest-first,
  // an address reads A-Z.
  const H = ({ k, label, num, desc = true, title }: { k: string; label: string; num?: boolean; desc?: boolean; title?: string }) => {
    const on = sort.key === k;
    return (
      <th className={(num ? "num" : "") + " th-sort" + (on ? " th-sort-on" : "")}
        title={title ?? glossFor(label)} aria-sort={on ? (sort.dir === 1 ? "ascending" : "descending") : undefined}
        onClick={() => setSort(on ? { key: k, dir: sort.dir === 1 ? -1 : 1 } : { key: k, dir: desc ? -1 : 1 })}>
        {label}{on ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
      </th>
    );
  };

  const HEADS: Record<string, ReactElement> = {
    cls: <H k="cls" label="Type" desc={false} />,
    area: <H k="area" label="GSF" num />,
    occ: <H k="occ" label="Occ" num title="Occupancy. Leased / leasable area." />,
    rent: <H k="rentPsf" label="Rent/sf" num title="Average in-place rent, per year." />,
    mkt: <H k="mktPsf" label="Market/sf" num title="Market rent of the leased space, per year." />,
    noi: <H k="noi" label="NOI/yr" num />,
    v: <H k="v" label="Value" num title="Appraised value." />,
    cost: <H k="cost" label="Cost" num title="Cost basis. Price, closing costs and work since." />,
    debt: <H k="debt" label="Debt" num title="Mortgage, mezzanine and share of the portfolio facility." />,
    dscr: <H k="dscr" label="DSCR" num title="Debt Service Coverage Ratio. Last month's NOI / debt service." />,
    cf: <H k="cf" label="CF/mo" num title="Cash flow. NOI less debt service." />,
    walt: <H k="walt" label="WALT" num />,
    dmd: <H k="dmd" label="Demand" num title="Location demand, 0 to 100." />,
    score: <H k="score" label="Score" num title="Location, structure, condition and age, 0 to 100." />,
  };

  // ---- exposure ------------------------------------------------------------
  // Concentration and the maturity wall are what actually end firms, and both
  // were invisible. All of this is already in the state; none of it was ever
  // added up. A portfolio where one tenant is a fifth of the income, or where
  // half the debt matures inside three years, is a different business from one
  // where neither is true — even if the cash flow statements look identical.
  const exposure = (() => {
    const byTenant = new Map<string, number>();
    let roll = 0, floatDebt = 0, wamNum = 0, debtTot = 0, rollNext24 = 0, leasedSf = 0;
    let matWall = 0;   // debt maturing within 36 months
    const owe = (bal: number, dueM: number, floats: boolean) => {
      debtTot += bal;
      if (floats) floatDebt += bal;
      wamNum += bal * Math.max(0, (dueM - game.month) / 12);
      if (dueM - game.month <= 36) matWall += bal;
    };
    for (const { h, rec } of rows) {
      if (!rec) continue;
      for (const t of h.tenants) {
        const annual = t.rentPsf * t.sf;
        roll += annual;
        leasedSf += t.sf;
        byTenant.set(t.name, (byTenant.get(t.name) ?? 0) + annual);
        if (t.endM - game.month <= 24) rollNext24 += annual;
      }
      // THE FLATS ARE RENT TOO (readMemo's read): no one tenant and no trade, so
      // they join no row, but a shop under an apartment house is not "100% of
      // rent" (playtest 2026-12-17: one clothier at 100% beside $289K of roll).
      const flatsLet = useRentableSf(rec, "multifamily") * (h.occ ?? 0);
      if (flatsLet > 0) roll += flatsLet * flatsRollPsf(rec, game.econ, h);
      const l = h.loan;
      if (l) owe(l.balance, l.maturityM, l.floating ?? l.product === "float");
      if ((h.mezz?.balance ?? 0) > 0) owe(h.mezz!.balance, h.mezz!.maturityM, false);
    }
    if (game.facility) owe(game.facility.balance, game.facility.maturityM, !!game.facility.floating);
    const topTenant = [...byTenant.entries()].sort((a, b) => b[1] - a[1])[0];
    return {
      roll, leasedSf,
      topTenant: topTenant ? { name: topTenant[0], share: roll > 0 ? topTenant[1] / roll : 0 } : null,
      rollShare: roll > 0 ? rollNext24 / roll : 0,
      floatShare: debtTot > 0 ? floatDebt / debtTot : 0,
      wam: debtTot > 0 ? wamNum / debtTot : 0,
      wallShare: debtTot > 0 ? matWall / debtTot : 0,
      matWall,
    };
  })();

  // the fund's part of a building is its own, never in a figure called yours
  const shared = rows.some((x) => fundPart(game, x.h) > 0);
  const mine = (of: (x: PRow) => number) => rows.reduce((a, x) => a + (1 - fundPart(game, x.h)) * of(x), 0);
  // the buildings alone: a lot has no floor area to divide by
  const built = rows.filter((r) => r.rec && r.rec.class !== "land" && (r.rec.bldgArea ?? 0) > 0);
  const builtSf = built.reduce((a, r) => a + (r.rec!.bldgArea ?? 0), 0);
  const cost = rows.reduce((a, r) => a + r.cost, 0);
  const gain = totV - cost;
  const lots = rows.length - built.length;
  const count = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const pc = (x: number) => `${(x * 100).toFixed(0)}%`;
  const defaults = Object.values(game.workouts ?? {});
  const busy = game.portfolioSale;

  return (
    <div className="book">
      {defaults.length > 0 && (
        <>
          <div className="page-section-head neg">At risk or in default</div>
          <table className="tb book-default">
            <thead><tr><th>Property</th><th>Lender</th><th>Status</th><th className="n">Cost to cure</th></tr></thead>
            <tbody>
              {defaults.map((w) => {
                const r = resolveRec(parcels, game, w.bbl);
                const q = payoffQuote(game, parcels, w.bbl);
                const has = fundableNow(game, parcels, { bbl: w.bbl });
                return (
                  <tr key={w.bbl}>
                    <td><button type="button" className="tb-link" onClick={() => open(w.bbl)}>{r?.address ?? w.bbl}</button></td>
                    <td>{w.lender}</td>
                    <td className="neg">{dueWords(game, w)}</td>
                    <td className="n">{usd(w.cure)}
                      {q?.open && <>{" "}<button type="button" className="btn btn-sm" disabled={has < q.px}
                        title={has < q.px ? `${purseWords(game, w.bbl)} ${usd(has)}` : undefined}
                        onClick={() => useStore.getState().payOffAtDiscount(w.bbl)}>
                        Settle for {usd(q.px)}, owed {usd(q.bal)}
                      </button></>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
      <KeyFigures items={[
        { label: "Equity", value: usd(totV - totD), exact: usdExact(totV - totD), tone: totV - totD < 0 && "bad", note: shared && `Your part ${usd(mine((x) => x.equity))}` },
        { label: "Unrealized gain", value: usdSigned(gain), exact: usdExact(gain), tone: gain < 0 && "bad", note: cost > 0 && pctSigned(gain / cost, 0) },
        exposure.roll > 0 && { label: "Leases expiring in 24 mo", value: pc(exposure.rollShare), note: "of rent", onClick: () => { openViewOn("leasing", "expiring"); setPage("leasing"); } },
        totD > 0 && { label: "Loans due in 36 mo", value: usd(exposure.matWall), exact: usdExact(exposure.matWall), note: `${pc(exposure.wallShare)} of debt`, onClick: () => setPage("debt", "Loans due") },
      ]} />
      {/* ONE LINE OF CONTROLS: find a building; what is rare is in the two menus */}
      <div className="btn-row book-filter">
        {long && (
          <SearchBox><input className="input" placeholder="Address, district or tenant" aria-label="Search portfolio" value={only.q}
            onChange={(e) => setOnly({ ...only, q: e.target.value })} /></SearchBox>
        )}
        {long && types.length > 1 && (
          <select value={type} aria-label="Type" onChange={(e) => setOnly({ ...only, type: e.target.value })}>
            <option value="">All types</option>
            {types.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        )}
        {long && (
          <button type="button" className={"btn btn-sm" + (only.alarm ? " btn-on" : "")} aria-pressed={only.alarm}
            onClick={() => setOnly({ ...only, alarm: !only.alarm })}>Needs attention, {rows.filter(alarm).length}</button>
        )}
        {bundling && <button type="button" className="btn btn-sm btn-on" onClick={() => { setBundling(false); setPackaging(false); setBundle([]); }}>{long ? "Done selecting" : `Cancel package, ${bundle.length} selected`}</button>}
        {bundling && !long && (
          /* The only deeds it cannot take are the ones under a crane, which no
             sale of any kind will convey, and the fund's: a package is one book
             (listPortfolio refuses a mix), so the fund's has its own button. */
          <button type="button" className="btn btn-sm"
            onClick={() => setBundle(rows.filter((r) => !game.developments[r.h.bbl] && !onFundBook(game, r.h.bbl)).map((r) => r.h.bbl))}>
            Select all owned
          </button>
        )}
        {bundling && !long && rows.some((r) => onFundBook(game, r.h.bbl)) && (
          <button type="button" className="btn btn-sm"
            onClick={() => setBundle(rows.filter((r) => !game.developments[r.h.bbl] && onFundBook(game, r.h.bbl)).map((r) => r.h.bbl))}>
            Select all in {fundName(game)}
          </button>
        )}
        <span className="controls-end">
          <ColumnsMenu of={cols} />
          <Menu label="More" items={[
            { label: "Show on map", act: () => useStore.getState().showBookOnMap() },
            // A DISABLED CHOICE WITH A REASON, NOT ONE THAT VANISHED: one package at a time, so an unsolicited bid switches this off.
            ...(holdings.length >= 2 && !bundling ? [{
              label: long ? "Select buildings" : "Sell as package", act: () => { setBundling(true); setPackaging(false); },
              why: busy && !long
                ? (busy.unsolicited
                  ? `Answer the bid from ${busy.bids?.[0]?.name ?? "the buyer"} for ${busy.bbls.length} buildings first`
                  : `A package of ${busy.bbls.length} buildings is already listed`)
                : undefined,
            }] : []),
          ]} />
        </span>
      </div>
      {common.map((it) => (
        <button key={it.key} type="button" className="book-common" aria-pressed={only.common === it.key}
          onClick={() => setOnly({ ...only, common: only.common === it.key ? "" : it.key })}>{it.title}{only.common === it.key && ". Show all"}</button>
      ))}
      {/* The desk sits UNDER the controls that feed it. Mounted above them, a
          player ticking their way down a thirty-building book pushed the panel
          holding the list button off the top of the screen. */}
      {!long && <PortfolioSaleDesk bundle={bundle} keep={setBundle} clear={() => { setBundle([]); setBundling(false); }} />}
      {long && bundling && (() => {
        const picked = bundle.filter((b) => game.holdings[b]).map((b) => rows.find((r) => r.h.bbl === b)).filter((r) => r !== undefined);
        const free = listed.filter((r) => !game.developments[r.h.bbl]), all = free.length > 0 && free.every((r) => bundle.includes(r.h.bbl));
        const toList = picked.filter((r) => !r.h.sale && !whyNoSale(game, r.h.bbl, r.h)), onSale = picked.filter((r) => r.h.sale);
        const leased = picked.filter((r) => r.rec && r.rec.class !== "land" && !r.h.groundLeased);
        const books = new Set(picked.map((r) => onFundBook(game, r.h.bbl)));
        const noPackage = busy && !busy.unsolicited ? "One package at a time" : books.size > 1 ? "Fund and owned buildings cannot be sold together" : picked.length < 2 ? "Select at least two buildings" : undefined;
        const fac = game.facility, toAdd = fac ? picked.filter((r) => !fac.bbls.includes(r.h.bbl)) : picked;
        const noPool = fac ? toAdd.length ? undefined : "Already in the portfolio loan" : picked.length < FACILITY_MIN_ASSETS ? `Select at least ${FACILITY_MIN_ASSETS} buildings` : undefined;
        const run = (go: () => Promise<void> | void) => { setWorking(true); void Promise.resolve(go()).finally(() => setWorking(false)); };
        const st = useStore.getState(), ids = (xs: PRow[]) => xs.map((r) => r.h.bbl);
        return (
          <>
            <div className="btn-row book-group">
              <button type="button" className="btn btn-sm" disabled={!free.length}
                onClick={() => setBundle(all ? bundle.filter((b) => !free.some((r) => r.h.bbl === b)) : [...new Set([...bundle, ...ids(free)])])}>
                {all ? "Clear" : "Select"} {listed.length === rows.length ? "all" : "shown"}, {free.length}
              </button>
              <b>{picked.length} selected{picked.length > 0 ? `, ${usd(picked.reduce((n, r) => n + r.v, 0))}` : ""}</b>
              {picked.length > 0 && <>
                <button type="button" className="btn btn-sm" disabled={working || !leased.length} onClick={() => run(() => st.autoLease(ids(leased), true))}>Auto-lease on</button>
                <button type="button" className="btn btn-sm" disabled={working || !leased.length} onClick={() => run(() => st.autoLease(ids(leased), false))}>Auto-lease off</button>
                <button type="button" className="btn btn-sm" disabled={working || !toList.length} onClick={() => run(() => st.listEach(toList.map((r) => ({ bbl: r.h.bbl, ask: Math.round(r.v) }))))}>List {toList.length} at appraised value</button>
                {onSale.length > 0 && <button type="button" className="btn btn-sm" disabled={working} onClick={() => run(() => st.delistEach(ids(onSale)))}>Take {onSale.length} off market</button>}
                <button type="button" className={"btn btn-sm" + (packaging ? " btn-on" : "")} disabled={!!noPackage} title={noPackage} onClick={() => setPackaging(!packaging)}>Sell as package</button>
                <button type="button" className="btn btn-sm" disabled={!!noPool} title={noPool} onClick={() => openPool(fac ? [...fac.bbls, ...ids(toAdd)] : ids(picked))}>{fac ? "Add to portfolio loan" : "Borrow on them together"}</button>
              </>}
            </div>
            {packaging && !noPackage && <PortfolioSaleDesk bundle={ids(picked)} keep={(b) => setBundle((was) => was.filter((x) => b.includes(x) || !ids(picked).includes(x)))} clear={() => { setBundle([]); setPackaging(false); setBundling(false); }} />}
          </>
        );
      })()}
      {long && !(bundling && packaging) && <PortfolioSaleDesk bundle={NO_ROWS} clear={() => {}} />}
      {/* the book scrolls sideways inside its card on a narrow window, rather than running off it */}
      <div className="book-wrap">
      <table className={"tbl tbl-book tbl-book-one" + (shown.length > 8 ? " tbl-book-all" : "")}>
        <thead>
          <tr>
            {bundling && <th></th>}
            {ranked && <th className="num">#</th>}
            <H k="addr" label="Property" desc={false} />
            {shown.map((c) => <Fragment key={c.id}>{HEADS[c.id]}</Fragment>)}
            <th></th>
          </tr>
        </thead>
        <tbody>
          {listed.map(({ h, rec, v, cost, noi, cf, or, debt, dscr: cover, test, walt: wl, dmd, score, rentPsf, leasedAll, mktPsf, cls }, i) => {
            const wk = game.workouts?.[h.bbl];
            // a crane on your own dirt is a status, not a secret
            const dv = game.developments[h.bbl];
            // Vacant fee only — leased fees and improved sites are not this desk.
            const canGround = !!rec
              && rec.class === "land"
              && (rec.bldgArea ?? 0) === 0
              && !(game.built?.[h.bbl]?.bldgArea)
              && !h.groundLeased
              && !game.groundLeases?.[h.bbl]
              && !dv;
            const tested = testNote({ test, dscr: cover }), fallen = fallenCover({ h, noi, test, dscr: cover });
            const signedSf = (dv?.signed ?? []).reduce((a, x) => a + x.sf, 0);
            const asks = needs.get(h.bbl) ?? [], asked = (l: string) => asks.some((n) => n.label === l);
            // ONE LINE UNDER THE ADDRESS, the worst; the rest behind its "+2" (DECLUTTER.md rule 4). What costs money first,
            // then what waits for an answer, then what is going on there.
            const say = (label: string | null | false | undefined, tab: PropertyTab = "summary", bad = false): Warn[] =>
              (label ? [{ label: capFirst(label), bad, plain: !bad, act: () => open(h.bbl, tab) }] : []);
            const said: Warn[] = [
              ...say(wk && dueWords(game, wk), "summary", true),
              ...say(fallen && `DSCR ${coverFmt(inPlaceCover(h.loan, noi), "x")} on current NOI, min ${test!.min.toFixed(2)}x`, "money", true),
              ...say(!fallen && tested?.failing && `${tested.label}: ${tested.words}`, "money", true),
              ...asks.map((n) => ({ id: n.key, label: n.label, bad: n.red, answer: n.answer, act: () => open(h.bbl, n.tab) })),
              ...say(h.loan?.sweep && !asked("Cash sweep") && "cash sweep", "money", true),
              ...say(h.sale && `for sale at ${usd(h.sale.ask)}`, "deal"),
              ...say(dv && `under construction to ${monthLabel(dv.deliverM)}${signedSf > 0 ? `, ${((signedSf / Math.max(1, dv.sf)) * 100).toFixed(0)}% pre-leased` : ""}`, "build"),
              ...say(h.renovatingUntilM !== undefined && game.month < h.renovatingUntilM && `renovation to ${monthLabel(h.renovatingUntilM)}`, "works"),
              ...say(h.program && "capital work under way", "works"),
              ...say(game.btsProspects?.[h.bbl] ? !asked("Build-to-suit signed") && "build-to-suit signed" : h.btsOffer && "build-to-suit offered"),
              ...say(game.groundLeases?.[h.bbl] ? "ground leased" : h.groundOffer && "ground lease offered"),
              ...say(!dv && h.devDraft && "draft plan", "build"),
              ...say(siteDeeds(game, h.bbl).length > 1 && "assembled site"),
              ...say(!h.loan && game.facility?.bbls.includes(h.bbl) && "in portfolio facility"),
            ];
            // THE ROW'S VERBS, ONE MENU. Every action the row offered is
            // still here; each opens the same desk under the row it did.
            const menu: MenuItem[] = [];
            const noSale = whyNoSale(game, h.bbl, h);
            if (h.sale) {
              if (!h.sale.unsolicited && !h.sale.offer?.contract) menu.push({ label: "Change price", on: listRow === h.bbl, act: () => setListRow(listRow === h.bbl ? null : h.bbl) });
              if (!h.sale.offer?.contract) menu.push({ label: "Delist", act: () => delistSale(h.bbl) });
            } else {
              menu.push({ label: "List for sale", on: listRow === h.bbl, why: noSale ?? undefined,
                act: () => setListRow(listRow === h.bbl ? null : h.bbl) });
            }
            menu.push({
              label: h.loan ? "Refinance" : "Get a loan",
              why: dv ? "Construction loan in place until it opens" : h.groundLeased ? "Land is ground leased" : undefined,
              note: h.loan ? `${usd(h.loan.balance)} at ${h.loan.ratePct.toFixed(2)}%, due ${monthLabel(h.loan.maturityM)}` : undefined,
              act: () => open(h.bbl, "money"),
            });
            if (h.loan && !game.facility?.bbls?.includes(h.bbl)) {
              menu.push({ label: "Pay down", act: () => open(h.bbl, "paydown") });
              const due = paydownDue(game, h.bbl, Math.round(h.loan.balance));   // (the mezzanine loan is paid off with it)
              const canPay = fundableNow(game, parcels, { bbl: h.bbl }) >= due.due;
              menu.push({
                label: `Pay off, ${usd(due.due)}`,
                why: canPay ? undefined : `${purseWords(game, h.bbl)} ${usd(fundableNow(game, parcels, { bbl: h.bbl }))}`,
                note: due.penalty > 0 ? `Includes ${usd(due.penalty)} ${chargeWords(due.penalty, due.file)}` : undefined,
                act: () => useStore.getState().payOffLoan(h.bbl),
              });
            }
            if (canGround) {
              menu.push({
                label: "Ground lease", on: glRow === h.bbl || !!h.groundOffer,
                note: h.groundOffer ? `Offered for ${h.groundOffer.years} yr`
                  : h.loan ? "Repays its loan"
                  : game.facility?.bbls?.includes(h.bbl) ? "Releases it from the portfolio facility"
                  : h.sale ? "Takes it off the market" : undefined,
                act: () => setGlRow(glRow === h.bbl ? null : h.bbl),
              });
            }
            if (canAssembleFromBook(game, adjacency, h.bbl)) {
              menu.push({
                label: "Assemble lots", on: assembleRow === h.bbl,
                act: () => setAssembleRow(assembleRow === h.bbl ? null : h.bbl),
              });
            }
            /* A deed under a crane cannot be conveyed by any route — the
               job is still drawing its loan and still due to deliver. A
               deed on its own listing can: the bundle pulls it off the
               market on the way past, which is what the engine does.
               One book per bundle: a fund deed cannot join a bundle of
               the sponsor's, nor the other way round. */
            const otherBook = bundling && !long && !bundle.includes(h.bbl) && bundle.length > 0 && onFundBook(game, bundle[0]) !== onFundBook(game, h.bbl);
            const blocked = bundling && (!!dv || otherBook);
            const pick = () => setBundle(bundle.includes(h.bbl) ? bundle.filter((x) => x !== h.bbl) : [...bundle, h.bbl]);
            const cells: Record<string, ReactElement> = {
              cls: <td className="book-type">{cls}</td>,
              area: <td className="num">{h.groundLeased || !rec || !rec.bldgArea ? "" : Math.round(rec.bldgArea).toLocaleString()}</td>,
              occ: <td className="num book-occ">
                {dv || h.groundLeased || rec?.class === "land" || !or ? ""
                  : <>{trends && <Trend h={h} i={1} label="Occupancy" fmt={(x) => `${Math.round(x / 10)}%`} />}{occLabel(or)}</>}
              </td>,
              // WHAT THE ROLL ACTUALLY COLLECTS, per foot. A vacant building has no contract rent: do not print the ask.
              rent: <td className="num">{leasedAll > 0 && rentPsf > 0 && !h.groundLeased ? `$${rentPsf.toFixed(2)}` : ""}</td>,
              // THE MARKET BESIDE THE ROW'S OWN RENT (owner, 2026-12-12), weighted the same way: what leases sign at after free
              // rent and fit-out, each shop at its use's market, the flats at the mark their roll is held against (`flatsMarkPsf`).
              mkt: <td className="num">{leasedAll > 0 && mktPsf > 0 && !h.groundLeased ? `$${mktPsf.toFixed(2)}` : ""}</td>,
              noi: <td className="num book-trend" title={usdExact(noi)}>{trends && <Trend h={h} i={3} label="NOI" fmt={(x) => usd(x)} />}{usdShort(noi)}</td>,
              v: <td className="num" title={usdExact(v)}>{usd(v)}</td>,
              cost: <td className="num" title={usdExact(cost)}>{usd(cost)}</td>,
              debt: <td className="num" title={debt > 0 ? usdExact(debt) : undefined}>{debt > 0 ? usd(debt) : ""}</td>,
              dscr: <td className={"num" + (uncovered(cover) ? " neg" : cover !== null && (cover < 1.2 || tested || fallen) ? " warn" : "")}>
                {cover === null ? "" : coverFmt(cover, "x")}
              </td>,
              cf: <td className={"num nowrap" + (cf < 0 ? " neg" : "")} title={usdExact(cf)}>{usdShort(cf)}</td>,
              walt: <td className="num">{wl === null ? "" : wl.toFixed(1) + " yr"}</td>,
              dmd: <td className="num">{dmd >= 0 ? Math.round(dmd) : ""}</td>,
              score: <td className="num">{score >= 0 ? Math.round(score) : ""}</td>,
            };
            return (
            <Fragment key={h.bbl}>
            {/* a row opens the building's file; the map card is for clicks on the map (playtest F6) */}
            {/* (while a package is being picked, a press anywhere on the row picks it: owner, 2027-01-01) */}
            <tr onClick={() => (bundling ? !blocked && pick() : open(h.bbl))} style={blocked ? { cursor: "default" } : undefined}
              title={!bundling ? undefined : dv ? "Under construction" : otherBook ? "Fund and owned buildings cannot be sold together" : undefined}>
              {bundling && <td><input type="checkbox" aria-label={`Select ${rec?.address ?? h.bbl}`} checked={bundle.includes(h.bbl)} disabled={blocked} readOnly /></td>}
              {ranked && <td className="num dim">{i + 1}</td>}
              <td className="book-prop">
                <div className="book-prop-in">
                <span className="book-addr"><OwnerMark game={game} bbl={h.bbl} />{rec?.address ?? h.bbl} <HistoricChip game={game} bbl={h.bbl} /></span>
                <span className="book-under"><OneWarning of={said} flat={bundling} /></span>
                </div>
              </td>
              {shown.map((c) => <Fragment key={c.id}>{cells[c.id]}</Fragment>)}
              <td>
                <Menu quiet items={menu} />
              </td>
            </tr>
            {listRow === h.bbl && (
              <tr>
                <td colSpan={bookCols} style={{ background: "rgba(43,37,26,0.035)" }}>
                  {h.sale ? <AskRow bbl={h.bbl} onDone={() => setListRow(null)} /> : <ListSection bbl={h.bbl} appraisal={v} onDone={() => setListRow(null)} />}
                </td>
              </tr>
            )}
            {glRow === h.bbl && canGround && (
              <tr>
                <td colSpan={bookCols} style={{ background: "rgba(43,37,26,0.035)" }}>
                  <GroundLeaseSection bbl={h.bbl} onDone={() => setGlRow(null)} />
                </td>
              </tr>
            )}
            {assembleRow === h.bbl && (
              <tr>
                <td colSpan={bookCols} style={{ background: "rgba(43,37,26,0.035)" }}>
                  <AssembleSection bbl={h.bbl} onDone={() => setAssembleRow(null)} />
                </td>
              </tr>
            )}
            </Fragment>
            );
          })}
          {/* a job on a deed you hold is that deed's row ("building"); Deals › Building has its budget */}
          {Object.values(game.developments).filter((dv) => !game.holdings[dv.bbl]).map((dv) => (
            <tr key={dv.bbl} onClick={() => useStore.getState().focus(dv.bbl, true)}>
              {bundling && <td></td>}
              {ranked && <td></td>}
              <td className="book-prop">
                <div className="book-prop-in">
                <span className="book-addr">{parcels[dv.bbl]?.address ?? dv.bbl}</span>
                <span className="book-under"><span className="book-bits dim">
                  Under construction to {monthLabel(dv.deliverM)}{(dv.signed?.length ?? 0) > 0 && `, ${((dv.signed!.reduce((a, x) => a + x.sf, 0) / Math.max(1, dv.sf)) * 100).toFixed(0)}% pre-leased`}; budget {usd(dv.costTotal)}, your equity in {usd(dv.equitySpent)}
                </span></span>
                </div>
              </td>
              {shown.map((c) => c.id === "cls" ? <td key={c.id} className="book-type">{devUseLabel(dv.use, dv.mix, dv.floors)}</td>
                : <td key={c.id} className="num">{c.id === "area" ? Math.round(dv.sf).toLocaleString() : c.id === "debt" ? usd(dv.loanBalance) : ""}</td>)}
              <td></td>
            </tr>
          ))}
        </tbody>
        {rows.length > 0 && !listed.length && <tfoot><tr><td colSpan={bookCols}>None</td></tr></tfoot>}
        {listed.length > 1 && (() => {
          // THE BOOK IN ONE LINE (§5): sums, and occupancy weighted by the feet it is measured on
          const T = (f: (r: PRow) => number) => listed.reduce((a, r) => a + f(r), 0);
          const sfT = T((r) => (r.or && r.rec ? r.rec.bldgArea : 0));
          // the Occupancy tile's own figure (portfolioOccupancy: leased over lettable), not a second weighting by gross feet (playtest M8)
          const po = sfT > 0 && listed.length === rows.length ? portfolioOccupancy(game, parcels) : null;
          const canLet = (r: PRow) => (r.or && r.rec ? rentableSf(r.rec) - r.or.remainderSf : 0);
          const occT = po ? po.occ : T(canLet) > 0 ? T((r) => r.occ * canLet(r)) / T(canLet) : null;
          return (
            <tfoot>
              <tr className="book-total">
                {bundling && <td></td>}
                {ranked && <td></td>}
                <td>Total, {listed.length === rows.length ? rows.length : `${listed.length} of ${rows.length}`}</td>
                {shown.map((c) => <td key={c.id} className={"num" + (c.id === "cf" && T((r) => r.cf) < 0 ? " neg" : "")}>{
                  c.id === "area" ? Math.round(T((r) => (r.h.groundLeased || !r.rec ? 0 : r.rec.bldgArea))).toLocaleString()
                    : c.id === "occ" ? (occT === null ? "" : `${(occT * 100).toFixed(1)}%`)
                    // leased-feet weighted, flats at the rent they pay
                    : c.id === "rent" && T((r) => r.leasedAll) > 0 ? `$${(T((r) => r.rentYr) / T((r) => r.leasedAll)).toFixed(2)}`
                    : c.id === "noi" ? usd(T((r) => r.noi)) : c.id === "v" ? usd(T((r) => r.v)) : c.id === "cost" ? usd(T((r) => r.cost))
                    : c.id === "debt" ? usd(T((r) => r.debt)) : c.id === "cf" ? usdShort(T((r) => r.cf)) : ""
                }</td>)}
                <td></td>
              </tr>
            </tfoot>
          );
        })()}
      </table>
      </div>
      {/* TAX APPEALS ARE HOUSEKEEPING, not the headline — and their desk is
          the property-tax desk on Capital → Books, which also tracks the
          appeals already filed. This is the pointer, not a second list. */}
      {assessmentWatch.length > 0 && (
        <div className="hint" style={{ marginTop: 12 }}>
          Property tax appeals open on {count(assessmentWatch.length, "building")}, saving you up to {usd(assessmentWatch.reduce((a, w) => a + w.yours, 0))}/yr.{" "}
          <button type="button" className="linkish" onClick={() => setPage("books", "Property tax appeals")}>View appeals</button>
        </div>
      )}
      {schemes.length > 0 && (
        <table className="tb book-drafts">
          <thead><tr><th>Draft building plans</th><th>Use</th><th className="n">Floors</th></tr></thead>
          <tbody>
            {schemes.map((h) => (
              <tr key={h.bbl}>
                <td><button type="button" className="tb-link" onClick={() => open(h.bbl, "build")}>{resolveRec(parcels, game, h.bbl)?.address ?? h.bbl}</button></td>
                <td>{devUseLabel(h.devDraft!.use, mixFor(h.devDraft!.use, h.devDraft!.floors, h.devDraft!.split), h.devDraft!.floors)}</td>
                <td className="n">{h.devDraft!.floors}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="book-sums">
        {/* What neither the figures at the top nor the totals row carry. */}
        <table className="tb">
          <thead><tr><th>Portfolio</th><th className="n">{[built.length || !rows.length ? count(built.length, "building") : "", lots > 0 ? count(lots, "lot") : ""].filter(Boolean).join(", ")}</th></tr></thead>
          <tbody>
            {shared && <tr><td>{fundName(game)}'s part</td><td className="n">{usd(totV - totD - mine((x) => x.equity))}</td></tr>}
            <tr><td>Cost basis</td><td className="n">{usd(cost)}</td></tr>
            {/* PER FOOT (owner, 2026-11-30): what the book is worth a foot against what it cost. */}
            {builtSf > 0 && <tr><td>Value/GSF</td><td className="n">${(built.reduce((a, r) => a + r.v, 0) / builtSf).toFixed(0)}, cost ${(built.reduce((a, r) => a + costPaid(r.h), 0) / builtSf).toFixed(0)}</td></tr>}
          </tbody>
        </table>
        {exposure.roll > 0 && (
          <table className="tb">
            <thead><tr><th>Exposure</th><th /></tr></thead>
            <tbody>
              {exposure.topTenant && (
                <tr><td>Largest tenant</td><td className="n">{`${exposure.topTenant.name}, ${pc(exposure.topTenant.share)} of rent`}</td></tr>
              )}
              {totD > 0 && <tr><td>Average loan maturity</td><td className="n">{exposure.wam.toFixed(1)} yr</td></tr>}
              <tr><td>Floating-rate debt</td><td className="n">{pc(exposure.floatShare)} of debt</td></tr>
            </tbody>
          </table>
        )}
      </div>
      <ReturnsToDate rows={rows} />
      <Concentration />
      {/* History reads under the living book: what left, when, and what
          leaving returned. The career strip lives on Firm → The Record. */}
      <ExitsRecord />
    </div>
  );
}

/**
 * One letter of intent, as a negotiation instead of a coin-flip button.
 *
 * A renewal shows the spread against what the tenant pays TODAY — that delta
 * is the entire conversation in a real renewal. The counter is two sliders,
 * rent and TI, because that is what you actually trade: the tenant reads your
 * number against the market, not against their own opener, and they answer
 * once — take it, walk, or one final counter-back.
 */
/**
 * THE PORTFOLIO DESK.
 *
 * Two questions, and the whole feature is the gap between their answers: what
 * are these buildings worth, and what will somebody pay for all of them at
 * once? The breakdown below is not decoration — every line in it is a term the
 * engine actually applied, so a seventeen-point discount is legible before you
 * commit to it rather than a surprise at the closing table.
 *
 * The reason to do this anyway is the thing the numbers cannot show you: a
 * half-empty office in a soft market has no bid AT ALL on its own. Bundled
 * with three stabilised apartment blocks it trades on the same day they do.
 * You are paying the spread to make an unsellable building sellable, and
 * whether that is worth it depends entirely on what else you want to do with
 * the next three years.
 */
/**
 * WHAT CAP RATE YOU ARE ASKING, on a bundle.
 *
 * Weighted by income across the whole ticket rather than averaged across the
 * buildings, because yields do not average — see `portfolioQuote.noiYr`. The
 * market line beside it is the sf-weighted blend of the class cap rates the
 * buildings actually sit in, so a book of sheds is not being judged against
 * what offices trade at.
 */
export function PortfolioCap({ q, ask, bbls }: { q: PortfolioQuote; ask: number; bbls: string[] }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const cap = q.capAtAsk(ask);
  if (!(cap > 0)) return null;
  let wsum = 0, w = 0;
  for (const b of bbls) {
    const rec = resolveRec(parcels, game, b);
    if (!rec || rec.class === "land" || !rec.bldgArea) continue;
    const c = game.econ.capRate[rec.class as BuiltClass];
    if (!c) continue;
    wsum += c * rec.bldgArea; w += rec.bldgArea;
  }
  const mkt = w > 0 ? wsum / w : cap;
  return (
    <Row k="Cap rate" strong
      v={`${cap.toFixed(2)}%, market ${mkt.toFixed(2)}%`}
      bad={cap < mkt - 0.4} />
  );
}

/**
 * WHICH BUILDINGS ARE BEING BOUGHT, AND WHAT EACH ONE PAYS YOU.
 *
 * A bundle used to be a count — "6 buildings, one ticket" — on both the card
 * that stops the screen and the desk behind it, so the one thing a seller has
 * to know before signing (which deeds leave, and what each returns after its
 * own mortgage, release and tax) could not be read anywhere. Every number here
 * comes off `portfolioSettlement`, which is the schedule the close itself
 * runs: there is no second waterfall on this page.
 */
export function PortfolioLegList({ book, caption }: { book: PortfolioSettlement; caption?: string }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const all: { k: string; f: (l: PortfolioSettlement["legs"][number]) => number }[] = [
    { k: "Selling costs", f: (l) => l.price - l.net },
    { k: "Loan payoff", f: (l) => l.loanPayoff },
    { k: "Facility release", f: (l) => l.release },
    { k: "Loan charges", f: (l) => l.kick + l.breakFee },
    { k: "Investors", f: (l) => l.investors },
    { k: "Deposits, bills", f: (l) => l.deposits + l.bills },
  ];
  // only the deductions this package has
  const cols = all.filter((c) => book.legs.some((l) => c.f(l) > 0));
  return (
    <div className="tb-scroll" style={{ marginTop: 12 }}>
      <table className="tb">
        <thead><tr><th>{caption ?? "Property"}</th><th>Type</th><th className="n">Price</th>{cols.map((c) => <th key={c.k} className="n">{c.k}</th>)}<th className="n">Net to {book.toFund ? "fund" : "you"}</th></tr></thead>
        <tbody>
          {book.legs.map((l) => {
            const rec = resolveRec(parcels, game, l.bbl);
            const net = l.toSeller - l.investors - l.deposits - l.bills;
            return (
              <tr key={l.bbl}>
                <td><button type="button" className="tb-link" onClick={() => useStore.getState().focus(l.bbl, true)}>{l.address}</button></td>
                <td>{rec ? useLabel(rec) : l.cls}</td>
                <td className="n">{usd(l.price)}</td>
                {cols.map((c) => <td key={c.k} className="n">{c.f(l) ? usd(c.f(l)) : ""}</td>)}
                <td className={"n" + (net < 0 ? " neg" : "")}>{usd(net)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** What the package cost you, beside the price it is going for (owner, 2027-01-01). */
function PackageCost({ bbls, price, at }: { bbls: string[]; price: number; at: string }) {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const cost = bbls.reduce((a, b) => a + (game.holdings[b] ? deedSheet(game, parcels, b).cost : 0), 0);
  if (!(cost > 0)) return null;
  return <Row k="Cost" v={`${usd(cost)}, ${at} ${pctSigned(price / cost - 1, 1)}`} bad={price < cost} />;
}

/** The waterfall, once, for every surface that quotes it. */
export function PortfolioProceeds({ book }: { book: PortfolioSettlement }) {
  // brokerage and transfer tax: what each deed's price loses before any loan is paid
  const selling = book.legs.reduce((a, l) => a + l.price - l.net, 0);
  return (
    <>
      <Row k="Selling costs" v={usd(selling)} />
      <Row k="Loan payoffs" v={usd(book.loanPayoff)} />
      {book.kick + book.breakFee > 0 && (
        <Row k="Loan charges and lender's share" v={usd(book.kick + book.breakFee)} bad />
      )}
      {book.release > 0 && <Row k="Facility release price" v={usd(book.release)} bad />}
      {book.facilityDue > 0 && (
        <Row k="Facility repaid in full" v={usd(book.facilityDue)} bad />
      )}
      {book.investors > 0 && <Row k="Investors' share" v={usd(book.investors)} />}
      {book.deposits + book.bills > 0 && <Row k="Deposits and broker bills" v={usd(book.deposits + book.bills)} />}
      {book.tax > 0 && (book.toFund
        ? <Row k="Your tax, paid from your own cash" v={usd(book.tax)} bad />
        : book.legs.reduce((a, l) => a + l.gain, 0) <= 0 ? <Row k="Tax on the gains, refunded in January" v={usd(book.tax)} bad />
        : <Row k="Tax deferred by 1031 exchange" v={`${usd(book.tax)}, due if not replaced in time`} />)}
      <Row k={book.toFund ? "Net to the fund" : "Net to you"} v={usd(book.netToYou)} strong bad={book.netToYou < 0} />
    </>
  );
}

/** The package's price, or null until the engine has it. The read has no empty answer and throws instead, which took the
 *  whole page down and up again: every building ticked was forgotten, and no package could be put together. */
export function packageQuote(game: GameState, parcels: ParcelTable, bbls: string[]): PortfolioQuote | null {
  try { return portfolioQuote(game, parcels, bbls); } catch { return null; }
}
export function PortfolioSaleDesk({ bundle, clear, keep }: { bundle: string[]; clear: () => void; /** The buildings left picked. */ keep?: (bbls: string[]) => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const { sellPortfolio, repricePortfolioSale, pullPortfolio } = useStore.getState();
  const live = game.portfolioSale;
  const [askPct, setAskPct] = useState(100);
  // the asking price being chosen on a running sale: nothing changes until the button says so
  const [newAsk, setNewAsk] = useState<number | null>(null);

  // ---- a process already running -------------------------------------------
  // (a bid you never asked for gives way to a package of your own)
  if (live && !(live.unsolicited && bundle.length)) {
    const q = packageQuote(game, parcels, live.bbls);
    if (!q) return <div className="page-section">Loading</div>;
    const bid = live.bids?.[0];
    const age = game.month - live.listedM;
    // SOMEBODY ELSE'S APPROACH IS NOT YOUR LISTING. It occupies the same slot —
    // one process at a time is right, a seller cannot run two — but every word
    // on this desk has to say whose process it is. Read as a listing it looked
    // like the game had put the player's book on the market unasked.
    const inbound = !!live.unsolicited;
    const head = (
      <div className="page-section-head">
        {inbound
          ? `Bid from ${bid?.name ?? "a buyer"} for ${live.bbls.length} buildings`
          : `Package for sale, ${live.bbls.length} buildings`}
      </div>
    );
    const facts = (
      <>
        {!inbound && <Row k="Asking price" v={usd(live.ask)} strong />}
        <Row k="Appraised separately" v={usd(q.sumOfParts)} />
        <Row k="Likely package price" v={`${usd(q.indicative)}, ${Math.abs(q.spreadPct * 100).toFixed(1)}% ${q.spreadPct < 0 ? "below" : "above"}`}
          bad={q.spreadPct < -0.06} />
        {!inbound && <Row k="On market" v={`${age} mo`} />}
        <Row k="Qualified buyers" v={String(q.depth)} bad={q.depth <= 1} />
        {!inbound && (
          <Row k="Asking vs likely price"
            v={live.ask > q.indicative
              ? `${((live.ask / Math.max(1, q.indicative) - 1) * 100).toFixed(0)}% above`
              : live.ask < q.indicative * 0.98
                ? `${((1 - live.ask / Math.max(1, q.indicative)) * 100).toFixed(0)}% below`
                : "In line"}
            bad={live.ask > q.indicative * 1.05} />
        )}
      </>
    );
    if (bid?.signedM !== undefined) {
      const book = portfolioSettlement(game, parcels, live.bbls, bid.price);
      return (
        <div className="page-section">
          <div className="page-section-head">Package under contract, {live.bbls.length} buildings</div>
          <div className="grid">
            <Row k="Buyer" v={bid.name} />
            <Row k="Price" v={usd(bid.price)} strong />
            <PackageCost bbls={live.bbls} price={bid.price} at="sold at" />
            <Row k={bid.held ? "Closing failed, buyer waits until" : "Closes"} v={monthLabel(bid.signedM)} bad={bid.held} />
            <PortfolioProceeds book={book} />
          </div>
          <PortfolioLegList book={book} />
        </div>
      );
    }
    // THE BIDS COME FIRST, every one of them, and are answered in the list; what the picked one brings is under it.
    if (bid) return (
      <div className="page-section">
        {head}
        <PackageBids live={live} q={q} onDone={clear}
          trailing={
            <button className="btn btn-sm" onClick={() => { pullPortfolio(); clear(); }}>
              {inbound ? "Decline" : "Delist"}
            </button>
          }>
          {({ price, name, book }) => (
            <>
              <div className="grid">
                {facts}
              </div>
              <div className="pkg-at">At {name}</div>
              <div className="grid">
                {/* a portfolio is quoted as a yield: the cap the price under study is struck at */}
                <PortfolioCap q={q} ask={price} bbls={live.bbls} />
                <PackageCost bbls={live.bbls} price={price} at="bid" />
                <PortfolioProceeds book={book} />
              </div>
              <PortfolioLegList book={book} />
            </>
          )}
        </PackageBids>
      </div>
    );
    const book = portfolioSettlement(game, parcels, live.bbls, live.ask);
    return (
      <div className="page-section">
        {head}
        <div className="grid">
          {facts}
          <PortfolioCap q={q} ask={live.ask} bbls={live.bbls} />
          <PackageCost bbls={live.bbls} price={live.ask} at={inbound ? "bid" : "asking"} />
        </div>
        <PortfolioLegList book={book} caption={`At ${usd(live.ask)}`} />
          <>
            <div className="hint" style={{ marginTop: 12 }}>
              {inbound
                ? "Bid expired."
                : q.depth <= 0 ? "No bids. No firm can buy the whole package today."
                  : live.ask > q.indicative * 1.05 ? "No bids. Asking price is above the likely price."
                    : age > 3 ? "No bids." : "No bids. First bids take 1 to 3 mo."}
            </div>
            <div className="btn-row">
              {!inbound && (
                <Slider min={Math.round(q.indicative * 0.8)} max={Math.round(Math.max(q.sumOfParts * 1.05, q.indicative * 2))} step={250_000}
                  value={newAsk ?? live.ask} onChange={setNewAsk} label="Asking price" format={(v: number) => usd(v)} />
              )}
              {!inbound && newAsk !== null && usd(newAsk) !== usd(live.ask) && (
                <button className="btn btn-buy" onClick={() => { repricePortfolioSale(newAsk); setNewAsk(null); }}>Change price to {usd(newAsk)}</button>
              )}
              <button className="btn" onClick={() => { pullPortfolio(); clear(); }}>
                {inbound ? "Close" : "Delist"}
              </button>
            </div>
          </>
      </div>
    );
  }

  // ---- assembling one ------------------------------------------------------
  if (bundle.length < 1) return null;
  const q = packageQuote(game, parcels, bundle);
  if (!q) return <div className="page-section"><div className="page-section-head">Package, {bundle.length} building{bundle.length === 1 ? "" : "s"}</div><div className="hint">Loading</div></div>;
  const ask = Math.round(q.indicative * (askPct / 100));
  const preview = portfolioSettlement(game, parcels, bundle, ask);
  // listed on their own: listing the package takes them down (actions/portfolio.rs list_portfolio)
  const separately = bundle.filter((b) => game.holdings[b]?.sale).length;
  // what the engine refuses in a package (actions/portfolio.rs list_portfolio), by name, with one press to go on without it
  const why = (b: string): string => {
    const h = game.holdings[b], sale = h?.sale?.offer;
    return game.workouts?.[b] ? "has a loan in workout" : game.developments?.[b] ? "is under construction" : (h?.jv?.share ?? 0) > 0 ? "has a JV partner"
      : sale?.contract ? "is under contract" : game.merged?.[b] ? "is part of a larger site" : "";
  };
  const barred = bundle.filter(why), named = (b: string) => resolveRec(parcels, game, b)?.address ?? b;
  return (
    <div className="page-section">
      <div className="page-section-head">Package, {bundle.length} building{bundle.length === 1 ? "" : "s"}</div>
      {bundle.length < 2 ? (
        <div className="hint">Select at least two buildings.</div>
      ) : (
        <>
          <div className="grid">
            <Row k="Appraised separately" v={usd(q.sumOfParts)} strong />
            <PackageCost bbls={bundle} price={ask} at="asking" />
            {q.why.map((w, i) => (
              <Row key={i} k={w.label} v={`${w.pct >= 0 ? "+" : ""}${(w.pct * 100).toFixed(1)}%`} bad={w.pct < 0} />
            ))}
            <Row k="Likely package price" v={`${usd(q.indicative)}, ${Math.abs(q.spreadPct * 100).toFixed(1)}% ${q.spreadPct < 0 ? "below" : "above"}`}
              strong bad={q.spreadPct < 0} />
            <PortfolioCap q={q} ask={ask} bbls={bundle} />
            <Row k="Qualified buyers" v={String(q.depth)} bad={q.depth <= 1} />
            {/* WHAT THE CLOSING TAKES, BEFORE YOU COMMIT TO IT. A pledged deed
                used to be refused outright with an instruction the facility
                itself would not let you follow; it settles at the release
                premium instead, and a premium you cannot see coming is a
                punishment rather than a decision. Struck at the indication,
                through the same schedule the close runs. */}
            <Row k="Asking price" v={usd(ask)} strong />
            <PortfolioProceeds book={preview} />
          </div>
          <div className="hint">
            {preview.facilityDue > 0
              ? `Leaves fewer than ${FACILITY_MIN_ASSETS} buildings in the portfolio facility, so it is repaid in full at closing. ` : ""}
            {q.depth <= 0 ? "No firm can buy the whole package today. It can stay for sale until one can. Fewer buildings bring more buyers." : ""}
          </div>
          {/* up to double the indication (owner, 2026-12-07: "list for 100% more if you want"); the market, not the slider, says no */}
          <Slider min={80} max={200} step={1} value={askPct} onChange={setAskPct}
            label="Asking price, % of likely" format={(v: number) => `${v}%, ${usd(Math.round(q.indicative * (v / 100)))}`} />
          {barred.length > 0 && <div className="neg">{barred.map((b) => `${named(b)} ${why(b)}.`).join(" ")}{" "}
            {keep && <button type="button" className="btn btn-sm" onClick={() => keep(bundle.filter((b) => !barred.includes(b)))}>Leave {barred.length === 1 ? named(barred[0]) : `${barred.length} buildings`} out</button>}</div>}
          <div className="hint">{live?.unsolicited && `Declines the bid from ${live.bids[0]?.name ?? "a buyer"}. `}{separately > 0 && `Ends ${separately} separate listing${separately === 1 ? "" : "s"}.`}</div>
          <div className="btn-row">
            <button
              className="btn btn-buy"
              disabled={barred.length > 0}
              onClick={async () => {
                setNewAsk(null);
                await sellPortfolio(bundle, ask);
                // The picks survive a refusal. The engine can still say no — a
                // crane on a site, a deed in a workout — and wiping twenty
                // ticks on the way to a red toast means re-ticking nineteen
                // good ones to fix the twentieth.
                if (useStore.getState().game?.portfolioSale) clear();
              }}
            >
              List for {usd(ask)}
            </button>
          </div>
        </>
      )}
    </div>
  );
}


/**
 * WHAT EACH BUILDING HAS EARNED ON YOUR MONEY SO FAR. The exit card reports a
 * levered IRR when a deed sells; this is the same ledger read on the deeds
 * still held, with today's equity at the mark as the terminal value (before
 * selling costs). Under a year held, no IRR — a few months annualise into noise.
 */
function ReturnsToDate({ rows }: { rows: { h: Holding; addr: string; cost: number; gain: number }[] }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const rets = derive(game, "portfolio.returnsToDate", () => returnsSoFar(game, parcels), [parcels]);
  const { by, th } = useSort("irr");
  if (!rows.length) return null;
  const of = new Map(rets.map((r) => [r.bbl, r]));
  const at = ({ h, addr, cost, gain }: (typeof rows)[number], k: string) => {
    const r = of.get(h.bbl);
    return k === "name" ? addr : k === "held" ? game.month - h.boughtM : k === "cost" ? cost : k === "gain" ? gain
      : k === "in" ? r?.equityIn : k === "back" ? r?.cashBack : k === "now" ? r?.equityNow : k === "mult" ? r?.multiple : r?.irr;
  };
  return (
    <div className="page-section">
      <div className="page-section-head">Returns to date</div>
      <table className="tb">
        <thead>
          <tr>
            {th("name", "Property", true)}{th("held", "Held")}{th("cost", <Gloss term="basis">Cost basis</Gloss>)}{th("gain", "Unrealized gain")}
            {th("in", "Equity in")}{th("back", "Cash returned")}{th("now", "Equity today")}
            {th("mult", <Gloss term="equity multiple">Equity multiple</Gloss>)}{th("irr", <Gloss term="IRR" />)}
          </tr>
        </thead>
        <tbody>
          {by(rows, at).map(({ h, addr, cost, gain }) => {
            const r = of.get(h.bbl), mo = game.month - h.boughtM;
            return (
              <tr key={h.bbl}>
                <td><button type="button" className="tb-link" onClick={() => useStore.getState().openProperty(h.bbl, "summary")}>{addr}</button></td>
                <td className="n">{mo < 12 ? `${mo} mo` : `${(mo / 12).toFixed(1)} yr`}</td>
                <td className="n">{usd(cost)}</td>
                <td className={"n" + (gain < 0 ? " neg" : "")}>{usdSigned(gain)}{cost > 0 && `, ${pctSigned(gain / cost, 0)}`}</td>
                <td className="n">{r && usd(r.equityIn)}</td>
                <td className="n">{r && usd(r.cashBack)}</td>
                <td className={"n" + (r && r.equityNow < 0 ? " neg" : "")}>{r && usd(r.equityNow)}</td>
                <td className={"n" + (r && r.multiple < 1 && r.years >= 1 ? " neg" : "")}>{r && `${r.multiple.toFixed(2)}x`}</td>
                <td className={"n" + ((r?.irr ?? 0) < 0 ? " neg" : "")}>{r && r.irr !== null ? pctSigned(r.irr) : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="hint">Before tax and selling costs.{rets.length < rows.length && " Returns exclude fund and portfolio facility buildings."}</div>
    </div>
  );
}


/** A row's trend over the hold, from Holding.hist ([month, occ×1000, rent×100, NOI/yr]); its label reads first and last. */
function Trend({ h, i, label, fmt }: { h: Holding; i: number; label: string; fmt: (x: number) => string }) {
  useNativeReads();
  const rows = (h.hist ?? []).slice(-24);
  if (rows.length < 3) return null;
  const v = rows.map((r) => r[i]);
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const d = v.map((x, k) => `${((k / (v.length - 1)) * 28).toFixed(1)},${(11 - ((x - lo) / span) * 10).toFixed(1)}`).join(" ");
  const up = v[v.length - 1] >= v[0];
  return (
    <svg className={"book-spark" + (up ? "" : " down")} viewBox="0 0 28 12" width={28} height={12}
      aria-label={`${label}: ${fmt(v[0])} in ${monthLabel(rows[0][0])} to ${fmt(v[v.length - 1])} in ${monthLabel(rows[rows.length - 1][0])}`}>
      <polyline points={d} />
    </svg>
  );
}

type Need = { key: string; label: string; red: boolean; /** It waits for an answer. */ answer: boolean; tab: PropertyTab };
/** The docket's rows that name a building, as links: a word and the file tab that answers it. */
function needsByBbl(items: DocketItem[]): Map<string, Need[]> {
  const out = new Map<string, Need[]>();
  for (const it of items) {
    if (it.key.startsWith("news:")) continue;
    const head = it.key.split(":")[0];
    // (worn parts are one row for all their buildings: each still says so here)
    const of = (head === "parts-fold" || head === "repairs-fold" || head === "vacant-fold" ? it.bbls ?? [] : [it.bbl ?? it.attnKey?.split(":")[1]]).filter((b): b is string => !!b && /^\d{6,}$/.test(b));
    if (!of.length) continue;
    const sale = head === "offer" || head === "for-sale" || head === "sale-bids" || head === "sale-off" || head === "contract-close";
    // (an "arrears" row is this building's own loan payments, missed)
    const label = head === "loi" ? "LOI" : head === "lois" ? "LOIs" : head === "tenant-ask" ? "Tenant request" : head === "sweep" ? "Cash sweep"
      : head.includes("balloon") ? "Loan due" : head === "roll-cluster" || head === "lease-roll" ? "Lease expirations"
      : head === "deliver" || head === "delivered" ? "Delivery" : head.includes("arrears") ? "Missed payment" : head === "offer" ? "Offer"
      : head === "for-sale" ? "For sale" : head === "sale-bids" ? "Bids" : head === "sale-off" ? "Sale is off" : head === "contract-close" ? "Closing" : head === "nonrenew" || head === "leaving" ? "Move-out" : head === "bts" ? "Build-to-suit signed" : head.startsWith("job-") ? "Construction" : head === "out" || head === "tenant-dark" ? "Tenant left" : head === "parts-fold" || head === "parts-due" ? "Parts due" : head === "capital-plan" || head === "repairs-fold" ? "Repairs" : head === "flats-empty" || head === "vacant" || head === "vacant-fold" ? "Vacancy" : head === "low-ask" ? "Asking price" : it.cat === "capital" ? "Debt" : "Review";
    const tab: PropertyTab = head.startsWith("job-") ? "summary" : it.cat === "capital" ? "money" : sale ? "deal"
      : head === "loi" || head === "lois" || head === "out" || head === "tenant-ask" || head === "roll-cluster" || head === "lease-roll" || head === "nonrenew" || head === "leaving" || head.startsWith("vacant") ? "leasing" : "summary";
    const red = !!it.urgent || (it.due !== undefined && it.due - (useStore.getState().game?.month ?? 0) <= 1);
    for (const b of of) out.set(b, [...(out.get(b) ?? []), { key: it.key, label, red, answer: red || it.due !== undefined || head === "sale-bids", tab }]);
  }
  return out;
}
