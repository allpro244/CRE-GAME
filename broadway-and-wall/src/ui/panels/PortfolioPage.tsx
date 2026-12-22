import { FirmLink } from "@/ui/FirmLink";
import { useState, useEffect, useMemo, useRef, Fragment } from "react";
import { derive } from "@/ui/derive";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import Slider, { counterPriceBounds } from "@/ui/Slider";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import type { BuiltClass, GameState, Holding } from "@/shared/engineTypes";
import type { ParcelRecord } from "@/data/types";
import type { PropertyTab } from "@/state/store";
import { buildDocket, type DocketItem } from "@/ui/docket/build";
import { deedMark, deedDebtService, moneyInJob, returnsSoFar } from "@/ui/deedMarks";
import { resolveRec, isLeasedFee, flatsRollPsf, flatsMarkPsf, useRentableSf, scoreParts } from "@/iface/gen/value";
import { demandNow } from "@/iface/gen/demand";
import { unitStatus, avgUnitSf, portfolioOccupancy, walt, marketRentFor } from "@/iface/gen/leasing";
import { payoffQuote } from "@/iface/gen/notes";
import { fundableNow } from "@/iface/gen/credit";
import { payOffDue, dscr } from "@/iface/gen/debt";
import { portfolioQuote, portfolioSettlement, onFundBook } from "@/iface/gen/portfolio";
import { taxAppealQuote } from "@/iface/gen/tax";
import { facilityMetrics } from "@/iface/gen/facility";
import type { PortfolioQuote, PortfolioSettlement } from "@/shared/engineTypes";
import { FACILITY_MIN_ASSETS } from "@/shared/facility";
import { usd, sf, usdSigned, pctSigned, cover as coverFmt, coverTitle } from "@/ui/format";
import { ListSection, GroundLeaseSection, describeInstructions } from "@/ui/panels/AcquireDesk";
import { AssembleSection, canAssembleFromBook } from "@/ui/panels/PropertyDesks";
import { siteDeeds } from "@/iface/gen/actions";
import { useLabel, devUseLabel, occRead, occLabel, occTitle, Big, Row } from "@/ui/panels/shared";
import { Concentration } from "@/ui/rollups/Concentration";
import { ExitsRecord } from "@/ui/rollups/ExitsRecord";
import { defaultedLoan } from "@/ui/advisor";
import { whyNoSale } from "@/ui/panels/file/read";
import "@/ui/cleanup-portfolio.css";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion } from "@/iface/runtime";
import { INDUSTRY_LABEL } from "@/shared/market";
import type { Sector } from "@/shared/types/engine/types";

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
  const docket = useMemo(() => buildDocket(game, parcels, snooze, true), [nativeReadsVersion(), game, parcels, snooze]);
  const { delistSale } = useStore.getState();
  const open = (bbl: string, tab: PropertyTab = "summary") => useStore.getState().openProperty(bbl, tab);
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
  if (!holdings.length && !Object.keys(game.developments).length) {
    return (
      <div>
        <div className="deal">
          <div className="deal-head">You own nothing yet</div>
          <div className="hint">Buy a building and its rent, loan and value show here.</div>
          <button className="btn btn-buy" onClick={() => setPage("market")}>See what is for sale</button>
        </div>
        {/* An empty book is not an empty history — a firm that has sold out
            of everything still has its record, and this page is where the
            record lives (nothing at all before the first sale). */}
        <ExitsRecord />
        {(game.exits?.length ?? 0) > 0 && <button type="button" className="linkish" onClick={() => setPage("firm")}>Your record, year by year →</button>}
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
    // a job's money counts with the lot, as net worth and the building's own file count it
    const inJob = moneyInJob(game, h.bbl);
    const v = (rec ? mark.v : 0) + inJob;
    // Deed NOI — building roll or ground coupon. Same number the header CF
    // annualises (before firm-level construction / facility / revolver).
    const noi = mark.noi;
    // Facility replaces the deed mortgage — allocated share is the lien that
    // still sits on this row once the pool is papered.
    // Mortgage, mezz and this row's share of a pooled facility — the same
    // walk the map's hover card reads (deedDebtService).
    const { debt, dsMo } = deedDebtService(game, parcels, h.bbl);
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
    const leasedSf = fee ? 0 : h.tenants.reduce((a, t) => a + t.sf, 0);
    const rollYr = fee ? 0 : h.tenants.reduce((a, t) => a + t.rentPsf * t.sf, 0);
    // CONTRACT RENT, OR NOTHING. Vacant commercial used to fall through to
    // `managedRentPsfYr` — the asking number — so a dark office printed
    // $25.45/sf in the rent column with 0/1 spaces and 0% occupancy. That
    // column is "average contract rent across the rent roll". No tenant,
    // no contract, no rent. Occupied flats have no named roll and still
    // collect, so they keep the achieved figure.
    // THE FLATS COUNT AT THE RENT THEY PAY (owner, 2026-11-30): their leased
    // feet enter the average at flatsRollPsf, the figure the operating
    // statement bills, beside any commercial leases on the same building.
    const resLeasedSf = fee || !rec || rec.class === "land" ? 0 : useRentableSf(rec, "multifamily") * (h.occ ?? 0);
    const resRollYr = resLeasedSf > 0 ? resLeasedSf * flatsRollPsf(rec!, game.econ, h) : 0;
    const allLeasedSf = leasedSf + resLeasedSf;
    // No feet let, no contract rent: the ask is not a rent (the cell prints "—").
    const rentPsf = fee || !rec || rec.class === "land" || allLeasedSf <= 0 ? 0 : (rollYr + resRollYr) / allLeasedSf;
    const u = !fee && rec && rec.bldgArea ? unitStatus(rec, h, game.month) : null;
    return {
      h, rec, v, noi, cf, occ, or,
      addr: rec?.address ?? h.bbl,
      cls: fee ? "Land leased out" : dv ? devUseLabel(dv.use) : (rec ? useLabel(rec) : ""),
      inJob,
      area: fee ? 0 : (rec?.bldgArea ?? 0),
      spaces: u ? u.leased : -1,
      rentPsf,
      rentYr: rollYr + resRollYr, leasedAll: allLeasedSf,
      cost: h.costBasis + inJob,
      // WHAT YOU PAID, PER FOOT. Every other price in this business is quoted
      // per square foot — rent, NOI, value, replacement cost — and the one
      // number the book kept in whole dollars was the one you compare all of
      // them against. Land has no building to divide by, and a lot bought for
      // its dirt does not have a basis per foot of anything; it sorts last.
      basisPsf: rec && rec.bldgArea > 0 ? h.costBasis / rec.bldgArea : 0,
      // COVERAGE AND TERM, the two numbers a lender reads first — the
      // engine's own `dscr` (mortgage only, as the building file prints it)
      // and `walt`, the same readers the new shell's holdings table uses.
      // DEMAND AND THE BUILDING'S SCORE, BACK ON THE BOOK (owner, 2026-12-01):
      // the location's demand (demand.ts demandNow) and the score a tenant
      // shops on (value.ts scoreParts, the For sale table's own), so the book
      // reads against the tape without opening each file.
      dmd: rec ? demandNow(game, rec) : -1,
      score: rec && !fee && rec.class !== "land" && rec.bldgArea > 0 ? scoreParts(rec, game.econ, undefined, h.condIdx).score : -1,
      // a building in the portfolio facility has no loan of its own: the lender reads the facility's buildings together
      dscr: rec && !fee && h.loan ? dscr(rec, game, h) : pool && game.facility!.bbls.includes(h.bbl) ? pool.dscr : null,
      walt: !fee && h.tenants.length ? walt(h, game.month) : null,
      gain: v - h.costBasis - inJob,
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
  // THE TILE IS THE TOTALS ROW (playtest M8): it read $30K from a second
  // walk (portfolioPropertyMonthlyCF, which leaves out each deed's share of a
  // pooled facility) beside a totals row of $33K. One walk, one number.
  const totCF = book.rows.reduce((a, r) => a + r.cf, 0);
  const ranked = sort.key === "noi" && sort.dir === -1;
  // Property … menu. Extra lead cells when ranking or bundling.
  const bookCols = 14 + (ranked ? 1 : 0) + (bundling ? 1 : 0);
  // NEEDS YOU (UI_IMPROVEMENTS_PLAN §5): the map docket's own rows, by building
  const needs = needsByBbl(docket);
  const schemes = holdings.filter((h) => h.devDraft && !game.developments[h.bbl]);
  const assessmentWatch = holdings.flatMap((h) => {
    const q = taxAppealQuote(game, parcels, h.bbl);
    const rec = resolveRec(parcels, game, h.bbl);
    return q && rec ? [{ bbl: h.bbl, address: rec.address, ...q }] : [];
  }).sort((a, b) => b.annualSavings - a.annualSavings);
  // One header cell, the same idiom the Marketplace tape uses. `desc` is the
  // direction a column WANTS on first click: money and area read biggest-first,
  // an address reads A-Z.
  const H = ({ k, label, num, desc = true, title }: { k: string; label: string; num?: boolean; desc?: boolean; title?: string }) => {
    const on = sort.key === k;
    return (
      <th className={(num ? "num" : "") + " th-sort" + (on ? " th-sort-on" : "")}
        title={title ?? `Sort by ${label}`}
        onClick={() => setSort(on ? { key: k, dir: sort.dir === 1 ? -1 : 1 } : { key: k, dir: desc ? -1 : 1 })}>
        {label}{on ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
      </th>
    );
  };

  // ---- exposure ------------------------------------------------------------
  // Concentration and the maturity wall are what actually end firms, and both
  // were invisible. All of this is already in the state; none of it was ever
  // added up. A portfolio where one tenant is a fifth of the income, or where
  // half the debt matures inside three years, is a different business from one
  // where neither is true — even if the cash flow statements look identical.
  const exposure = (() => {
    const byTenant = new Map<string, number>();
    const bySector = new Map<Sector, number>();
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
        bySector.set(t.sector, (bySector.get(t.sector) ?? 0) + annual);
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
    const topSector = [...bySector.entries()].sort((a, b) => b[1] - a[1])[0];
    return {
      roll, leasedSf,
      topTenant: topTenant ? { name: topTenant[0], share: roll > 0 ? topTenant[1] / roll : 0 } : null,
      topSector: topSector ? { name: topSector[0], share: roll > 0 ? topSector[1] / roll : 0 } : null,
      rollShare: roll > 0 ? rollNext24 / roll : 0,
      floatShare: debtTot > 0 ? floatDebt / debtTot : 0,
      wam: debtTot > 0 ? wamNum / debtTot : 0,
      wallShare: debtTot > 0 ? matWall / debtTot : 0,
      matWall,
    };
  })();

  const showAllOnMap = () => {
    useStore.getState().showBookOnMap();
  };

  return (
    <div>
      <div className="btn-row" style={{ marginBottom: 10 }}>
        <button type="button" className="btn" onClick={showAllOnMap}
          title="Show every building and lot you own on the map">
          Show on map →
        </button>
      </div>
      <div className="stat-strip">
        {/* FIRST, NOT LAST. This sat rightmost, after "Buildings", in the same
            20px mono as every other stat — the only number in the game that can
            end the run, weighted identically to a count of how many things you
            own. */}
        {Object.keys(game.workouts ?? {}).length > 0 && (
          <Big label="In default" value={String(Object.keys(game.workouts ?? {}).length)} bad />
        )}
        {/* SIX TILES, NOT TEN. Assets and debt are the two halves of equity
            and ride in its tooltip (debt has a desk of its own); the building
            count and the basis ride with the square feet. */}
        <Big label="Equity" value={usd(totV - totD)} bad={totV - totD < 0}
          title={`${usd(totV)} of appraised value less ${usd(totD)} of debt`} />
        {/* NOT THE TOP BAR'S NUMBER, SO NOT THE TOP BAR'S NAME. The header's
            CF / yr is the FIRM — after overhead, construction interest, the
            facility and the revolver. This is the buildings alone. Two
            different quantities wearing one label read as one number that
            disagrees with itself. */}
        <Big
          label="Property cash flow / mo"
          value={usd(totCF)}
          bad={totCF < 0}
          title="What the buildings earn less the payments on their loans: the CF / mo column's total. Firm overhead, construction interest and the line of credit are not taken off here."
        />
        {/* HOW BIG YOU ACTUALLY ARE, AND WHAT IT COST YOU A FOOT.
            Dollars of assets is a number about the market as much as about the
            book — the same buildings are worth half as much at the bottom of a
            cycle — and square feet is not. It is the one measure of a portfolio
            that does not move when the cap rate does, which is why every
            operator in this business quotes it first. The basis beside it is
            what you paid across all of it, per foot: the number to hold against
            the rent you collect, what a building is worth today, and what it
            would cost to put one up. Land is excluded from both, because a lot
            has no square footage of building to average. */}
        {(() => {
          const built = rows.filter((r) => r.rec && r.rec.class !== "land" && (r.rec.bldgArea ?? 0) > 0);
          const area = built.reduce((a, r) => a + (r.rec!.bldgArea ?? 0), 0);
          const basis = built.reduce((a, r) => a + r.h.costBasis, 0);
          const val = built.reduce((a, r) => a + r.v, 0);
          return (
            <>
              <Big label={[built.length || !rows.length ? `${built.length} building${built.length === 1 ? "" : "s"}` : "", rows.length > built.length ? `${rows.length - built.length} lot${rows.length - built.length === 1 ? "" : "s"}` : ""].filter(Boolean).join(", ")} value={area > 0 ? sf(area) : "—"}
                title={area > 0 ? `The buildings' floor area. They cost $${(basis / area).toFixed(0)}/sf with closing costs and are worth $${(val / area).toFixed(0)}/sf today` : "No buildings yet"} />
              {/* PER FOOT, ON THE STRIP (owner, 2026-11-30): what the book is
                  worth a foot against what it cost, and the rent it collects a
                  foot, leased-feet weighted, flats at the rent they pay. */}
              <Big label="Value $/sf" value={area > 0 ? `$${(val / area).toFixed(0)}` : "—"}
                title={area > 0 ? `Appraised value for each square foot of building. They cost $${(basis / area).toFixed(0)}/sf with closing costs` : "No buildings"} />
              {(() => {
                const lsf = built.reduce((a, r) => a + r.leasedAll, 0);
                const ryr = built.reduce((a, r) => a + r.rentYr, 0);
                return <Big label="Avg rent, $/sf a year" value={lsf > 0 ? `$${(ryr / lsf).toFixed(2)}` : "—"}
                  title={lsf > 0 ? `What tenants pay on average, over the ${sf(Math.round(lsf))} that is let, flats included` : "Nothing leased"} />;
              })()}
            </>
          );
        })()}
        {(() => {
          const cost = rows.reduce((a, r) => a + r.cost, 0);
          const g = totV - cost;
          return <Big label="Gain not yet sold" title="Appraised value today less what everything cost you." value={`${usdSigned(g)} · ${cost > 0 ? pctSigned(g / cost, 0) : "0%"}`} bad={g < 0} />;
        })()}
        {/* THE BOOK'S OCCUPANCY, HERE TOO — the same function the top bar and
            Leasing read, so the number at the top of the screen can be
            checked against the rows it is summing without changing pages. */}
        {(() => {
          const po = portfolioOccupancy(game, parcels);
          return (
            <Big label="Occupancy" value={po ? (100 * po.occ).toFixed(1) + "%" : "—"}
              warn={!!po && po.occ < 0.8}
              title={po
                ? `${sf(po.leasedSf)} let of the ${sf(po.lettableSf)} that can be let`
                : "No buildings to let yet"} />
          );
        })()}

      </div>
      {Object.values(game.workouts ?? {}).length > 0 && (
        <div className="alarm" style={{ marginTop: 10 }}>
          {Object.values(game.workouts!).map((w) => {
            const r = resolveRec(parcels, game, w.bbl);
            const loan = game.holdings[w.bbl] ? defaultedLoan(w, game.holdings[w.bbl]) : null;
            const couponOk = !!loan && fundableNow(game, parcels) >= loan.monthlyPmt;
            return (
              <div key={w.bbl} className="neg" style={{ cursor: "pointer" }} title="Open the building to see your choices" onClick={() => open(w.bbl)}>
                {(() => {
                  const q = payoffQuote(game, parcels, w.bbl);
                  if (!q?.open) return null;
                  const has = fundableNow(game, parcels);
                  return (
                    <div style={{ marginBottom: 4 }}>
                      <button className="btn-mini" disabled={has < q.px}
                        title={has < q.px ? `You have ${usd(has)} in cash and on the line of credit` : q.why}
                        onClick={(e) => { e.stopPropagation(); useStore.getState().payOffAtDiscount(w.bbl); }}>
                        Settle for {usd(q.px)}, you owe {usd(q.bal)}
                      </button>
                    </div>
                  );
                })()}
                ⚠ {r?.address ?? w.bbl}, {w.stage === "foreclosure" ? "foreclosure filed" : w.stage === "forbearance" ? `loan extended to ${monthLabel(w.decideM)}` : "in default"}, {w.lender}. Pay {usd(w.cure)} to clear it{w.stage === "foreclosure"
                  ? ` before the auction in ${monthLabel(w.decideM)}.`
                  : w.stage === "forbearance" ? "."
                    : couponOk ? ". No foreclosure while payments are made."
                      : `. The lender can file for foreclosure from ${monthLabel(w.decideM)}.`}
              </div>
            );
          })}
        </div>
      )}
      {exposure.roll > 0 && (
        <>
          <div className="page-section">Exposure</div>
          <div className="grid">
            {exposure.topTenant && (
              <Row
                k="Largest tenant"
                v={`${exposure.topTenant.name} · ${(exposure.topTenant.share * 100).toFixed(0)}% of rent`}
                warn={exposure.topTenant.share > 0.2}
              />
            )}
            {exposure.topSector && (
              <Row
                k="Largest tenant industry"
                v={`${INDUSTRY_LABEL[exposure.topSector.name]} · ${(exposure.topSector.share * 100).toFixed(0)}% of rent`}
                warn={exposure.topSector.share > 0.4}
              />
            )}
            <Row
              k="Leases ending within 2 years"
              v={`${(exposure.rollShare * 100).toFixed(0)}% of rent`}
              warn={exposure.rollShare > 0.3}
            />
            <Row
              k="Floating-rate debt"
              v={`${(exposure.floatShare * 100).toFixed(0)}% of debt`}
              warn={exposure.floatShare > 0.5}
            />
            <Row k="Loans due in, on average" v={`${exposure.wam.toFixed(1)} yrs`} warn={exposure.wam < 3} />
            <Row
              k="Loans due within 3 years"
              v={`${usd(exposure.matWall)} · ${(exposure.wallShare * 100).toFixed(0)}% of debt`}
              warn={exposure.wallShare > 0.4}
            />
          </div>
          {/* The year-by-year shape of the roll and the wall lives on the
              desk that acts on it: two links, not a hint line. */}
          <div className="book-exposure-links">
            <button type="button" className="linkish" title="The rent on leases that end, year by year" onClick={() => setPage("leasing")}>leases ending by year →</button>
            <button type="button" className="linkish" title="The loans due, year by year" onClick={() => setPage("debt", "Loans due")}>loans due by year →</button>
          </div>
        </>
      )}
      {/* The century view: the exposure grid above gives one line each to the
          wall, the roll and the top exposures; these are the same quantities
          with their shape put back — which YEAR the debt lands, which year
          the leases roll, and where the eggs actually sit. */}
      {/* The year-by-year shape of the two rows above lives on the desk that
          acts on it: the maturity wall on Capital → Debt, the lease rollover on
          Leasing. Returns and concentration sit under the book they describe. */}
      <div className="btn-row" style={{ marginTop: 10 }}>
        {/* Shortcuts, not modes. Every column sorts from its own header now;
            these two are here because they are the two questions asked most. */}
        <button className={"btn" + (sort.key === "v" ? " btn-on" : "")}
          onClick={() => setSort({ key: "v", dir: -1 })}>By value</button>
        <button className={"btn" + (ranked ? " btn-on" : "")}
          onClick={() => setSort({ key: "noi", dir: -1 })}
          title="Sort by NOI, high to low">Top earners</button>
        {/* A DISABLED BUTTON WITH A REASON, NOT A BUTTON THAT VANISHED.
            One process at a time is the right constraint — a seller cannot run
            two — but this used to disappear outright the month an institution
            rang unprompted, so the bundling tool went missing for up to four
            months with nothing on screen to say why or how to get it back. */}
        {holdings.length >= 2 && (() => {
          const busy = game.portfolioSale;
          const who = busy?.bids?.[0]?.name;
          return (
            <button className={"btn" + (bundling ? " btn-on" : "")}
              disabled={!!busy}
              onClick={() => { setBundling(!bundling); if (bundling) setBundle([]); }}
              title={busy
                ? (busy.unsolicited
                  ? `${who ?? "A buyer"} has bid on ${busy.bbls.length} buildings. Answer that below first`
                  : `${busy.bbls.length} buildings are already for sale as a package. Sell it or take it off the market first`)
                : "Tick two or more buildings to sell them as one package"}>
              {bundling ? `Package · ${bundle.length} picked` : "Sell several at once"}
            </button>
          );
        })()}
        {bundling && bundle.length > 0 && (
          <button className="btn" onClick={() => setBundle([])}>Clear picks</button>
        )}
        {bundling && (
          /* PICK EVERYTHING MEANS EVERYTHING. It used to skip any deed already
             listed on its own — which `listPortfolio` de-lists for you anyway —
             so the one button for "sell the whole book" quietly left buildings
             behind. The only deeds it cannot take are the ones under a crane,
             which no sale of any kind will convey.
             AND "EVERYTHING" IS ONE BOOK. The fund's deeds are the LPs' and
             cannot share a price with the sponsor's (listPortfolio refuses a
             mix), so this picks your own balance sheet, and the fund's book
             has its own button. */
          <button className="btn"
            onClick={() => setBundle(rows.filter((r) => !game.developments[r.h.bbl] && !onFundBook(game, r.h.bbl)).map((r) => r.h.bbl))}>
            Pick all of yours
          </button>
        )}
        {bundling && rows.some((r) => onFundBook(game, r.h.bbl)) && (
          <button className="btn"
            onClick={() => setBundle(rows.filter((r) => !game.developments[r.h.bbl] && onFundBook(game, r.h.bbl)).map((r) => r.h.bbl))}
            title="The fund's buildings. The money goes to the fund">
            Pick all of the fund's
          </button>
        )}
      </div>
      {/* The desk sits UNDER the controls that feed it. Mounted above them, a
          player ticking their way down a thirty-building book pushed the panel
          holding "Take it to market" off the top of the screen. */}
      <PortfolioSaleDesk bundle={bundle} clear={() => { setBundle([]); setBundling(false); }} />
      {schemes.length > 0 && (
        <div className="deal" style={{ marginTop: 8, marginBottom: 8 }}>
          <div className="deal-head">Building plans started · {schemes.length}</div>
          <div className="mini-list">
            {schemes.map((h) => {
              const rec = resolveRec(parcels, game, h.bbl);
              const d = h.devDraft!;
              return (
                <button key={h.bbl} className="neighbor" onClick={() => open(h.bbl, "build")}>
                  <span className="neighbor-addr">{rec?.address ?? h.bbl}</span>
                  <span className="neighbor-meta mono">
                    {d.floors} floor{d.floors === 1 ? "" : "s"}, {devUseLabel(d.use).toLowerCase()} · go on →
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      {/* ONE LINE A ROW (cleanup plan §3). Each row used to be two lines tall
          because four buttons wrapped under it; the actions now sit behind one
          "⋯" menu, and every second line (use, gain, equity, debt service) is
          the tooltip of the cell it explained. How the building is run lives
          on its own page's Operations tab and on Leasing. */}
      {/* the book scrolls sideways inside its card on a narrow window, rather than running off it */}
      <ExposureBar rows={rows} />
      <div className="book-wrap">
      <table className="tbl tbl-book tbl-book-one">
        <thead>
          <tr>
            {bundling && <th></th>}
            {ranked && <th className="num">#</th>}
            <H k="addr" label="Property" desc={false} title="Sort by address. A button under it is something waiting for you there" />
            <H k="cls" label="Type" desc={false} title="What the building is used for" />
            <H k="area" label="sf" num />
            <H k="occ" label="Occ" num title="Occupancy: how much of the space that can be let is let" />
            <H k="rentPsf" label="Rent" num title="What tenants pay on average, $/sf a year" />
            <H k="noi" label="NOI / yr" num title="Net operating income: rent less running costs and property tax" />
            <H k="v" label="Value" num title="Appraised value. Point at a figure for the cost and the gain" />
            <H k="debt" label="Debt" num title="Everything borrowed on it, its share of the portfolio facility included. Point at a figure for the payments" />
            <H k="dscr" label="DSCR" num title="Coverage: the last 12 months' NOI over a year of loan payments. The lender tests it each quarter end" />
            <H k="cf" label="CF / mo" num title="Cash flow a month: NOI less loan payments" />
            <H k="walt" label="WALT" num title="How long the leases have left on average, in years, counting bigger spaces more" />
            <H k="dmd" label="Demand" num title="Demand for this location, out of 100: jobs, shoppers and residents within reach, and where the neighbourhood is heading" />
            <H k="score" label="Score" num title="What tenants compare buildings by, out of 100: the location, and the building's structure, condition and age" />
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ h, rec, v, noi, cf, or, debt, ds, dscr: cover, walt: wl, dmd, score, rentPsf, leasedAll, cls, inJob, cost }, i) => {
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
            const g = v - cost;
            const pctG = cost > 0 ? (g / cost) * 100 : 0;
            // the lender's test looks back a year: today's income can already be under it (the building's debt card says the same)
            const nowCover = h.loan && ds > 0 ? noi / 12 / ds : null;
            const fallen = nowCover !== null && cover !== null && h.loan!.minDSCR > 0 && cover >= h.loan!.minDSCR && nowCover < h.loan!.minDSCR;
            const wkPaid = !!wk && fundableNow(game, parcels) >= (defaultedLoan(wk, h)?.monthlyPmt ?? Infinity);
            const bits = [
              wk ? (wk.stage === "foreclosure" ? "foreclosure filed"
                : wk.stage === "forbearance" ? "loan extended"
                : wkPaid ? "in default, payments made"
                : "in default") : null,
              dv ? `being built to ${monthLabel(dv.deliverM)}` : null,
              h.loan?.sweep && needs.get(h.bbl)?.[0]?.label !== "Cash sweep" ? "cash swept by lender" : null,
              h.sale ? "for sale" : null,
              h.renovatingUntilM !== undefined && game.month < h.renovatingUntilM ? "being renovated" : null,
              h.program ? "works under way" : null,
              siteDeeds(game, h.bbl).length > 1 ? "joined site" : null,
              game.btsProspects?.[h.bbl] ? "tenant in talks to build" : h.btsOffer ? "offered to build for a tenant" : null,
              game.groundLeases?.[h.bbl] ? "land leased out" : h.groundOffer ? "ground lease on offer" : null,
              h.devDraft && !dv ? "building plan started" : null,
              // A deed the fund co-owns says whose it is (coinvest).
              h.fundShare && game.fund && !game.fund.settled ? `Fund ${Math.round(h.fundShare * 100)}%, you ${100 - Math.round(h.fundShare * 100)}%`
                : onFundBook(game, h.bbl) ? "Fund" : null,
            ].filter(Boolean) as string[];
            // Everything the second and third lines used to say, said on hover.
            const propTitle = [
              rec ? useLabel(rec) : "",
              h.groundLeased || !rec || !rec.bldgArea ? "" : (() => {
                const u = unitStatus(rec, h, game.month);
                return `${u.leased} of ${u.total} spaces let`;
              })(),
              h.sale && describeInstructions(h.sale.instructions) ? `for sale · ${describeInstructions(h.sale.instructions)}` : "",
              wk ? (wk.stage === "foreclosure"
                ? `auction in ${monthLabel(wk.decideM)}`
                : wkPaid
                  ? "no foreclosure while payments are made"
                  : `the lender can file for foreclosure from ${monthLabel(wk.decideM)}`) : "",
              dv ? `${sf(Math.round(dv.sf))}, ready ${monthLabel(dv.deliverM)}` : "",
            ].filter(Boolean).join(" · ");
            // THE ROW'S VERBS, ONE MENU. Every action the row offered is
            // still here; each opens the same desk under the row it did.
            const menu: RowMenuItem[] = [];
            const noSale = whyNoSale(game, h.bbl, h);
            if (h.sale) {
              menu.push({ label: "Take off the market", title: `For sale at ${usd(h.sale.ask)}`, act: () => delistSale(h.bbl) });
            } else {
              menu.push({ label: "Put up for sale…", on: listRow === h.bbl, disabled: !!noSale,
                title: noSale ?? "Set an asking price and put it up for sale", act: () => setListRow(listRow === h.bbl ? null : h.bbl) });
            }
            menu.push({
              label: h.loan ? "Refinance…" : "Borrow on it…", disabled: !!dv || !!h.groundLeased,
              title: dv ? "The job has its own loan until it opens" : h.groundLeased ? "The land is leased out" : h.loan
                ? `${usd(h.loan.balance)} at ${h.loan.ratePct.toFixed(2)}%, due ${monthLabel(h.loan.maturityM)}. See what lenders would offer`
                : "See what lenders would offer",
              act: () => open(h.bbl, "money"),
            });
            if (h.loan && !game.facility?.bbls?.includes(h.bbl)) {
              const due = payOffDue(h.loan, game.month, game.econ);
              const canPay = fundableNow(game, parcels) >= due.due;
              menu.push({
                label: `Pay off · ${usd(due.due)}`, disabled: !canPay,
                title: canPay
                  ? `Pays off the whole loan${due.penalty > 0 ? `, ${usd(due.penalty)} prepayment penalty included` : ""}`
                  : `You have ${usd(fundableNow(game, parcels))} in cash and on the line of credit`,
                act: () => useStore.getState().payOffLoan(h.bbl),
              });
            }
            if (canGround) {
              menu.push({
                label: h.groundOffer ? "Ground lease on offer…" : "Ground lease…", on: glRow === h.bbl || !!h.groundOffer,
                title: h.groundOffer
                  ? `On offer for ${h.groundOffer.years} years. See the terms or take it back`
                  : h.loan ? "Pay off its loan first"
                  : game.facility?.bbls?.includes(h.bbl) ? "Release it from the portfolio facility first"
                  : h.sale ? "Take it off the market first"
                    : "Lease the land to someone who builds on it, for a yearly ground rent",
                act: () => setGlRow(glRow === h.bbl ? null : h.bbl),
              });
            }
            if (canAssembleFromBook(game, adjacency, h.bbl)) {
              menu.push({
                label: "Join lots…", on: assembleRow === h.bbl,
                title: "Join it with the vacant lots you own next door",
                act: () => setAssembleRow(assembleRow === h.bbl ? null : h.bbl),
              });
            }
            return (
            <Fragment key={h.bbl}>
            {/* a row opens the building's file; the map card is for clicks on the map (playtest F6) */}
            <tr onClick={() => open(h.bbl)}>
              {bundling && (
                /* A deed under a crane cannot be conveyed by any route — the
                   job is still drawing its loan and still due to deliver. A
                   deed on its own listing can: the bundle pulls it off the
                   market on the way past, which is what the engine does. */
                (() => {
                  // One book per bundle: a fund deed cannot join a bundle of
                  // the sponsor's, nor the other way round.
                  const fundDeed = onFundBook(game, h.bbl);
                  const otherBook = !bundle.includes(h.bbl) && bundle.length > 0
                    && onFundBook(game, bundle[0]) !== fundDeed;
                  const blocked = !!dv || otherBook;
                  return (
                    <td onClick={(ev) => {
                      ev.stopPropagation();
                      if (blocked) return;
                      setBundle(bundle.includes(h.bbl) ? bundle.filter((x) => x !== h.bbl) : [...bundle, h.bbl]);
                    }} style={{ cursor: blocked ? "default" : "pointer", userSelect: "none" }}
                      title={dv
                        ? "Being built, so it cannot be sold"
                        : otherBook
                          ? (fundDeed
                            ? "The fund's building cannot go in a package with yours"
                            : "Your building cannot go in a package with the fund's")
                          : h.sale
                            ? "For sale on its own. Putting the package up for sale ends that"
                            : fundDeed ? "Add to the package. The money goes to the fund" : "Add to the package"}>
                      {dv || otherBook ? "·" : bundle.includes(h.bbl) ? "☑" : "☐"}{fundDeed ? " F" : ""}
                    </td>
                  );
                })()
              )}
              {ranked && <td className="num dim">{i + 1}</td>}
              <td className="book-prop" title={propTitle || undefined}>
                <div className="book-prop-in">
                <span className="book-addr">{rec?.address ?? h.bbl}</span>
                <span className="book-under">
                {bits.length > 0 && <span className={"book-bits " + (wk ? "neg" : "dim")}>{bits.join(" · ")}</span>}
                {/* NEEDS YOU (§5): the docket's rows for this building, a chip each */}
                <span className="book-needs">
                {(needs.get(h.bbl) ?? []).slice(0, 1).map((n) => (
                  <button key={n.key} type="button" className={"chip book-need" + (n.red ? " book-need-red" : "")} title={n.title}
                    onClick={(e) => { e.stopPropagation(); useStore.getState().openProperty(h.bbl, n.tab); }}>{n.label}</button>
                ))}
                {(needs.get(h.bbl)?.length ?? 0) > 1 && <span className="dim book-need-more" title={needs.get(h.bbl)!.slice(1).map((n) => n.title).join("\n")}>+{needs.get(h.bbl)!.length - 1}</span>}
                </span>
                </span>
                </div>
              </td>
              <td className="book-type">{cls || "—"}</td>
              <td className="num" title={h.groundLeased
                ? "The building on it is not yours"
                : rec && rec.bldgArea
                  ? `Worth $${Math.round(v / rec.bldgArea).toLocaleString()}/sf, NOI ${noi < 0 ? "−" : ""}$${Math.abs(noi / rec.bldgArea).toFixed(2)}/sf a year${avgUnitSf(rec) > 0 ? `, flats of ${sf(avgUnitSf(rec))} on average` : ""}`
                  : "Vacant land"}>
                {h.groundLeased || !rec || !rec.bldgArea ? "—" : Math.round(rec.bldgArea).toLocaleString()}
              </td>
              <td
                className="num book-occ"
                title={dv
                  ? ((dv.signed?.length ?? 0)
                    ? `${dv.signed!.length} lease${dv.signed!.length === 1 ? "" : "s"} signed before it opens, ${sf(dv.signed!.reduce((a, x) => a + x.sf, 0))}`
                    : "Being built, nothing let yet")
                  : h.groundLeased ? "Whoever leases the land lets the building"
                    : or ? occTitle(or) : undefined}
              >
                {dv
                  ? ((dv.signed?.length ?? 0) ? `${((dv.signed!.reduce((a, x) => a + x.sf, 0) / Math.max(1, dv.sf)) * 100).toFixed(0)}% let` : "—")
                  : h.groundLeased || rec?.class === "land" || !or ? "—"
                    // a table cell, not a sentence: "fully let · 1,564 sf unlettable" ran
                    // across the Rent and NOI columns. The remainder stays in the tooltip.
                    : <><Trend h={h} i={1} label="Occupancy" fmt={(x) => `${Math.round(x / 10)}%`} />{or.fullyLet ? "fully let" : occLabel(or)}</>}
              </td>
              {/* WHAT THE ROLL ACTUALLY COLLECTS, per foot. The market
                  benchmark is weighted the way the roll is (each tenant's own
                  use), and the spread rides in the tooltip. */}
              {(() => {
                if (h.groundLeased || !rec || rec.class === "land") return <td className="num">—</td>;
                // THE ROW'S OWN FIGURE (owner, 2026-12-12: "these rents are
                // wrong, both buildings have around $100 psf in-place"). This
                // cell drew its own number and never read `rentPsf`: with any
                // shop lease in the building it printed the shops alone, so a
                // block of flats over a ground-floor store showed the store's
                // rent; with none it printed the building's asking face. The
                // flats were in neither. `rentPsf` is every lease on the roll
                // at its contract rent and the let flats at what they pay
                // (`flatsRollPsf`, the figure the operating statement bills),
                // over the feet let. The market beside it is weighted the
                // same way, and is what leases sign at after free rent and
                // fit-out, as the file and Leasing print it: each shop at its use's market, the flats at the
                // mark their roll is held against (`flatsMarkPsf`).
                if (leasedAll > 0 && rentPsf > 0) {
                  const shopSf = h.tenants.reduce((a, t) => a + t.sf, 0);
                  const shopMkt = h.tenants.reduce(
                    (a, t) => a + t.sf * marketRentFor(game.econ, rec, h, t.use ?? (rec.class as BuiltClass), "effective"), 0);
                  const flatSf = Math.max(0, leasedAll - shopSf);
                  const mkt = (shopMkt + flatSf * (flatSf > 0 ? flatsMarkPsf(rec, game.econ, h) : 0)) / leasedAll;
                  const gap = (rentPsf / Math.max(1, mkt) - 1) * 100;
                  const split = shopSf > 0 && flatSf > 0
                    ? ` Flats $${flatsRollPsf(rec, game.econ, h).toFixed(2)} on ${Math.round(flatSf).toLocaleString()} sf, shops $${(h.tenants.reduce((a, t) => a + t.rentPsf * t.sf, 0) / shopSf).toFixed(2)} on ${Math.round(shopSf).toLocaleString()} sf`
                    : "";
                  return (
                    <td className={"num" + (rentPsf < mkt * 0.92 ? " warn" : "")}
                      title={`Market rent $${mkt.toFixed(2)}/sf after free rent and fit-out. ${Math.abs(gap) < 0.5 ? "You are at it" : `You are ${Math.abs(gap).toFixed(0)}% ${gap > 0 ? "over" : "under"}`}.${split}`}>
                      ${rentPsf.toFixed(2)}
                    </td>
                  );
                }
                // A vacant building has no contract rent — do not print the ask.
                return <td className="num dim">—</td>;
              })()}
              <td className={"num book-trend" + (noi < 0 ? " neg" : "")}><Trend h={h} i={3} label="NOI" fmt={(x) => usd(x)} />{usd(noi)}</td>
              <td className="num" title={`${inJob > 0 ? `Land ${usd(v - inJob)} plus ${usd(inJob)} in the job, its loan taken off. ` : ""}Cost ${usd(cost)}${!h.groundLeased && rec && rec.bldgArea > 0 ? ` ($${(cost / rec.bldgArea).toFixed(0)}/sf)` : ""}, gain ${usdSigned(g)} (${pctG >= 0 ? "+" : "−"}${Math.abs(pctG).toFixed(0)}%) over ${((game.month - h.boughtM) / 12).toFixed(1)} years`}>
                {usd(v)}
              </td>
              <td className="num" title={debt > 0 ? `Your equity is ${usd(v - debt)}. Payments ${usd(ds)} a month` : "Nothing borrowed on it"}>
                {debt > 0 ? usd(debt) : "—"}
              </td>
              <td className={"num" + (cover !== null && cover < 1 ? " neg" : cover !== null && (cover < 1.2 || fallen) ? " warn" : "")}
                title={fallen ? `Last 12 months. On today's income ${coverFmt(nowCover)}, below the ${h.loan!.minDSCR.toFixed(2)}× the loan requires` : !h.loan && cover !== null ? "The portfolio facility's buildings together, as its lender tests them" : coverTitle(cover)}>
                {coverFmt(cover, "x")}
              </td>
              <td className={"num nowrap" + (cf < 0 ? " neg" : "")}>{usd(cf)}</td>
              <td className="num">{wl === null ? "—" : wl.toFixed(1) + " yr"}</td>
              <td className={"num" + (dmd >= 70 ? " pos" : dmd >= 0 && dmd < 40 ? " dim" : "")}>{dmd >= 0 ? Math.round(dmd) : "—"}</td>
              <td className={"num" + (score >= 70 ? " pos" : score >= 0 && score < 40 ? " dim" : "")}>{score >= 0 ? Math.round(score) : "—"}</td>
              <td>
                <RowMenu items={menu} />
              </td>
            </tr>
            {listRow === h.bbl && (
              <tr>
                <td colSpan={bookCols} style={{ background: "rgba(43,37,26,0.035)" }}>
                  <ListSection bbl={h.bbl} appraisal={v} onDone={() => setListRow(null)} />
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
              {bundling && <td className="dim">·</td>}
              {ranked && <td className="num dim">—</td>}
              <td className="book-prop" title={`${devUseLabel(dv.use)}, ready ${monthLabel(dv.deliverM)}`}>
                {parcels[dv.bbl]?.address ?? dv.bbl}
                <span className="dim"> · being built to {monthLabel(dv.deliverM)}</span>
              </td>
              <td className="book-type">{devUseLabel(dv.use)}</td>
              <td className="num dim">{Math.round(dv.sf).toLocaleString()}</td>
              <td className="num dim">{(dv.signed?.length ?? 0)
                ? `${((dv.signed!.reduce((a, x) => a + x.sf, 0) / Math.max(1, dv.sf)) * 100).toFixed(0)}% let`
                : "—"}</td>
              <td className="num dim">—</td>
              <td className="num dim">—</td>
              <td className="num" title="The job's whole budget">{usd(dv.costTotal)}</td>
              <td className="num" title={`Drawn on the construction loan. Your money in: ${usd(dv.equitySpent)}`}>
                {usd(dv.loanBalance)}
              </td>
              <td className="num dim">—</td>
              <td className="num dim">—</td>
              <td className="num dim">—</td>
              <td className="num dim">—</td>
              <td className="num dim">—</td>
              <td></td>
            </tr>
          ))}
        </tbody>
        {rows.length > 1 && (() => {
          // THE BOOK IN ONE LINE (§5): sums, and occupancy weighted by the feet it is measured on
          const T = (f: (r: PRow) => number) => rows.reduce((a, r) => a + f(r), 0);
          const sfT = T((r) => (r.or && r.rec ? r.rec.bldgArea : 0));
          // the Occupancy tile's own figure (portfolioOccupancy: leased over lettable), not a second weighting by gross feet (playtest M8)
          const po = sfT > 0 ? portfolioOccupancy(game, parcels) : null;
          const occT = po ? po.occ : null;
          return (
            <tfoot>
              <tr className="book-total">
                {bundling && <td></td>}
                {ranked && <td></td>}
                <td>Total of {rows.length}</td>
                <td></td>
                <td className="num">{Math.round(T((r) => (r.h.groundLeased || !r.rec ? 0 : r.rec.bldgArea))).toLocaleString()}</td>
                <td className="num">{occT === null ? "—" : `${(occT * 100).toFixed(1)}%`}</td>
                <td></td>
                <td className={"num" + (T((r) => r.noi) < 0 ? " neg" : "")}>{usd(T((r) => r.noi))}</td>
                <td className="num">{usd(T((r) => r.v))}</td>
                <td className="num">{usd(T((r) => r.debt))}</td>
                <td></td>
                <td className={"num" + (T((r) => r.cf) < 0 ? " neg" : "")}>{usd(T((r) => r.cf))}</td>
                <td colSpan={5}></td>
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
          You could appeal the property tax on {assessmentWatch.length} building{assessmentWatch.length === 1 ? "" : "s"} and save up to {usd(assessmentWatch.reduce((a, w) => a + w.annualSavings, 0))} a year.{" "}
          <button type="button" className="linkish" onClick={() => setPage("books", "Property tax appeals")}>See the appeals →</button>
        </div>
      )}
      <ReturnsToDate />
      <Concentration />
      {/* History reads under the living book: what left, when, and what
          leaving returned. The career strip lives on Firm → The Record. */}
      <ExitsRecord />
    </div>
  );
}

interface RowMenuItem { label: string; act: () => void; title?: string; on?: boolean; disabled?: boolean; }

/** The row's verbs behind one "⋯": opens on click, closes on a pick or a click elsewhere. */
function RowMenu({ items }: { items: RowMenuItem[] }) {
  // where the list hangs, on the window: inside the table its frame cut the list off under the last rows
  const [at, setAt] = useState<{ right: number; top?: number; bottom?: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const open = at !== null;
  useEffect(() => {
    if (!open) return;
    const off = (e: Event) => { if (!btn.current?.contains(e.target as Node) && !list.current?.contains(e.target as Node)) setAt(null); };
    document.addEventListener("mousedown", off);
    document.addEventListener("scroll", off, true);
    return () => { document.removeEventListener("mousedown", off); document.removeEventListener("scroll", off, true); };
  }, [open]);
  if (!items.length) return null;
  const toggle = () => {
    const r = btn.current?.getBoundingClientRect();
    if (open || !r) { setAt(null); return; }
    const right = window.innerWidth - r.right;
    setAt(r.bottom + 48 * items.length > window.innerHeight ? { right, bottom: window.innerHeight - r.top + 3 } : { right, top: r.bottom + 3 });
  };
  return (
    <div className="row-menu" onClick={(e) => e.stopPropagation()}>
      <button ref={btn} type="button" className={"btn btn-sm row-menu-btn" + (open || items.some((i) => i.on) ? " btn-on" : "")}
        aria-haspopup="menu" aria-expanded={open} title={items.map((i) => i.label.replace("…", "")).join(" · ")}
        onClick={toggle}>
        ⋯
      </button>
      {at && createPortal(
        <div className="row-menu-list" role="menu" ref={list} style={at}>
          {items.map((i) => (
            <button key={i.label} type="button" role="menuitem" disabled={i.disabled} title={i.title}
              className={"row-menu-item" + (i.on ? " row-menu-on" : "")}
              onClick={() => { setAt(null); i.act(); }}>
              {i.label}
              {i.disabled && i.title && <span className="row-menu-why">{i.title}</span>}
            </button>
          ))}
        </div>, document.body)}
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
    <Row k="Cap rate at this price" strong
      v={`${cap.toFixed(2)}%, market cap rate ${mkt.toFixed(2)}%`}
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
  return (
    <div className="mini-list" style={{ marginTop: 8 }}>
      {caption && <div className="hint" style={{ margin: 0 }}>{caption}</div>}
      {book.legs.map((l) => {
        const rec = resolveRec(parcels, game, l.bbl);
        // your own deeds' tax is put off (the 1031 exchange); only a fund's is paid at the closing
        const net = l.toSeller - (book.toFund ? l.tax : 0);
        return (
          <div key={l.bbl} className="mini-row" style={{ cursor: "pointer" }}
            title={`Its share of the price ${usd(l.price)}, selling costs ${usd(l.price - l.net)}, loan paid off ${usd(l.loanPayoff)}`
              + (l.release > 0 ? `, released from the facility ${usd(l.release)}` : "")
              + (l.kick + l.breakFee > 0 ? `, ${usd(l.kick + l.breakFee)} to the lender for ending the loan early` : "")
              + (book.toFund && l.tax > 0 ? `, tax ${usd(l.tax)}` : "")}
            onClick={() => useStore.getState().focus(l.bbl, true)}>
            <span>{l.address}<span className="dim"> · {rec ? useLabel(rec) : l.cls}</span></span>
            <span className="mono dim">
              {usd(l.price)} <span className={net < 0 ? "neg" : ""}>→ {usd(net)} to {book.toFund ? "the fund" : "you"}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** The waterfall, once, for every surface that quotes it. */
export function PortfolioProceeds({ book }: { book: PortfolioSettlement }) {
  // brokerage and transfer tax: what each deed's price loses before any loan is paid
  const selling = book.legs.reduce((a, l) => a + l.price - l.net, 0);
  return (
    <>
      <Row k="Selling costs" v={usd(selling)} />
      <Row k="Loans paid off" v={usd(book.loanPayoff)} />
      {book.kick + book.breakFee > 0 && (
        <Row k="Prepayment penalties and lender's share" v={usd(book.kick + book.breakFee)} bad />
      )}
      {book.release > 0 && <Row k="Released from the portfolio facility" v={usd(book.release)} bad />}
      {book.facilityDue > 0 && (
        <Row k="Portfolio facility repaid in full" v={usd(book.facilityDue)} bad />
      )}
      {book.tax > 0 && (book.toFund
        ? <Row k="Capital gains tax" v={usd(book.tax)} bad />
        : <Row k="Tax put off by a 1031 exchange" v={usd(book.tax)} title="You do not pay it now if the money buys other property in time." />)}
      <Row k={book.toFund ? "Net to the fund" : "Net to you"} v={usd(book.netToYou)} strong bad={book.netToYou < 0} />
    </>
  );
}

/**
 * ONE INDICATION, ONE SET OF ANSWERS, WHEREVER YOU ARE STANDING.
 *
 * The same three questions used to be asked on three surfaces — the alert
 * card, the decision card, and this desk — and the decision card's "Counter…"
 * was a navigation to the desk, so answering it meant being asked it again.
 * The card and the desk mount this component instead: one accept (into a 1031 by itself),
 * one counter, no second confirmation anywhere on the path.
 */
export function PortfolioBidActions({
  bid, sumOfParts, book, onDone, trailing, rowClass = "btn-row",
}: {
  bid: NonNullable<NonNullable<GameState["portfolioSale"]>["bids"]>[number];
  sumOfParts: number;
  book: PortfolioSettlement;
  onDone?: () => void;
  trailing?: ReactNode;
  /** The card wants modal-sized buttons; the desk wants desk-sized ones. */
  rowClass?: string;
}) {
  useNativeReads();
  const { counterPortfolioBid, acceptPortfolio } = useStore.getState();
  const [countering, setCountering] = useState(false);
  const [counter, setCounter] = useState(0);
  const pb = counterPriceBounds(bid.price, sumOfParts);
  const cb = { ...pb, min: Math.max(pb.min, bid.price + pb.step) };
  // The number on the slider and the number that gets sent are the same
  // number, clamped the same way — a stale draft from a previous indication
  // used to display clamped and send raw.
  const px = Math.min(cb.max, Math.max(cb.min, counter || Math.round(bid.price * 1.05)));
  return (
    <>
      <div className={rowClass}>
        <button className="btn btn-buy" onClick={() => { acceptPortfolio(); onDone?.(); }}>
          Accept · {usd(book.netToYou)} to {book.toFund ? "the fund" : "you"}
        </button>
        {!bid.countered && (
          <button className={"btn" + (countering ? " btn-on" : "")} onClick={() => setCountering(!countering)}>
            Counter…
          </button>
        )}
        {trailing}
      </div>
      {!bid.countered && countering && (
        <>
          <Slider min={cb.min} max={cb.max} step={cb.step}
            typedMin={cb.typedMin} typedMax={cb.typedMax} editable="price"
            value={px} onChange={setCounter}
            label="Counter at" format={(v: number) => usd(v)}
            hint="Higher than their bid. Ask too much and they walk away." />
          <div className="btn-row">
            <button className="btn" onClick={() => { counterPortfolioBid(px); setCountering(false); }}>
              Ask {bid.name} for {usd(px)}
            </button>
          </div>
        </>
      )}
    </>
  );
}

export function PortfolioSaleDesk({ bundle, clear }: { bundle: string[]; clear: () => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const { sellPortfolio, repricePortfolioSale, pullPortfolio } = useStore.getState();
  const live = game.portfolioSale;
  const [askPct, setAskPct] = useState(100);
  // the asking price being chosen on a running sale: nothing changes until the button says so
  const [newAsk, setNewAsk] = useState<number | null>(null);

  // ---- a process already running -------------------------------------------
  if (live) {
    const q = portfolioQuote(game, parcels, live.bbls);
    const bid = live.bids?.[0];
    const age = game.month - live.listedM;
    // SOMEBODY ELSE'S APPROACH IS NOT YOUR LISTING. It occupies the same slot —
    // one process at a time is right, a seller cannot run two — but every word
    // on this desk has to say whose process it is. Read as a listing it looked
    // like the game had put the player's book on the market unasked.
    const inbound = !!live.unsolicited;
    const onTable = bid?.price ?? live.ask;
    const book = portfolioSettlement(game, parcels, live.bbls, onTable);
    return (
      <div className="page-section">
        <div className="page-section-head">
          {inbound
            ? `${bid?.name ?? "A buyer"} wants ${live.bbls.length} of your buildings`
            : `Package for sale · ${live.bbls.length} buildings`}
        </div>
        <div className="grid">
          {inbound
            ? <Row k="Bid" v={usd(onTable)} strong />
            : <Row k="Asking" v={usd(live.ask)} strong />}
          {/* THE NUMBER THE COMMITTEE ON THE OTHER SIDE IS ACTUALLY LOOKING AT.
              A portfolio is quoted as a yield; the price is what the yield
              implies. This desk showed dollars and a spread against the parts
              and never once said what cap the ask was struck at. */}
          <PortfolioCap q={q} ask={onTable} bbls={live.bbls} />
          <Row k="Worth one by one" v={usd(q.sumOfParts)} />
          <Row k="Likely price for all together" v={`${usd(q.indicative)}, ${Math.abs(q.spreadPct * 100).toFixed(1)}% ${q.spreadPct < 0 ? "less" : "more"}`}
            bad={q.spreadPct < -0.06} />
          {inbound
            ? bid && <Row k="Bid runs out" v={monthLabel(bid.expiresM)} bad={bid.expiresM - game.month <= 1} />
            : <Row k="On the market" v={`${age} month${age === 1 ? "" : "s"}, buyers lose interest at 9`} bad={age > 6} />}
          <Row k="Buyers who could pay" v={String(q.depth)} bad={q.depth <= 1} />
          {!inbound && (
            <Row k="Your price against the likely one"
              v={live.ask > q.indicative
                ? `${((live.ask / Math.max(1, q.indicative) - 1) * 100).toFixed(0)}% above`
                : live.ask < q.indicative * 0.98
                  ? `${((1 - live.ask / Math.max(1, q.indicative)) * 100).toFixed(0)}% under`
                  : "the same"}
              bad={live.ask > q.indicative * 1.05} />
          )}
          {!inbound && <Row k="Bids so far" v={String(live.bids?.length ?? 0)} />}
          {bid && <PortfolioProceeds book={book} />}
        </div>
        <PortfolioLegList book={book}
          caption={bid
            ? undefined
            : `What each building brings at ${usd(live.ask)}`} />
        {bid ? (
          <>
            <div className="hint" style={{ marginTop: 10 }}>
              <strong><FirmLink name={bid.name} id={bid.firmId} /></strong> bids {usd(bid.price)}, {Math.abs((1 - bid.price / Math.max(1, q.sumOfParts)) * 100).toFixed(1)}%
              {" "}{bid.price <= q.sumOfParts ? "less" : "more"} than the buildings are worth one by one. Answer by {monthLabel(bid.expiresM)}.
              {bid.countered && " You have made your counter-offer."}
            </div>
            <PortfolioBidActions
              key={`${bid.name}:${bid.price}`}
              bid={bid} sumOfParts={q.sumOfParts} book={book}
              onDone={clear}
              trailing={
                <button className="btn" onClick={() => { pullPortfolio(); clear(); }}>
                  {inbound ? "Decline" : "Take it off the market"}
                </button>
              }
            />
          </>
        ) : (
          <>
            <div className="hint" style={{ marginTop: 10 }}>
              {inbound
                ? "The bid has run out. Nothing is for sale."
                : "No bids yet."}
              {!inbound && (q.depth <= 0
                ? " Nobody in town could pay for a package this size."
                : live.ask > q.indicative * 1.05
                  ? " You ask more than the likely price. Buyers lose interest after 9 months."
                  : age > 5
                    ? " Six months without a bid."
                    : " The first bids usually take about three months.")}
            </div>
            <div className="btn-row">
              {!inbound && (
                <Slider min={Math.round(q.indicative * 0.8)} max={Math.round(Math.max(q.sumOfParts * 1.05, q.indicative * 2))} step={250_000}
                  value={newAsk ?? live.ask} onChange={setNewAsk} label="Asking price" format={(v: number) => usd(v)} />
              )}
              {!inbound && newAsk !== null && usd(newAsk) !== usd(live.ask) && (
                <button className="btn btn-buy" onClick={() => { repricePortfolioSale(newAsk); setNewAsk(null); }}>Change the price to {usd(newAsk)}</button>
              )}
              <button className="btn" onClick={() => { pullPortfolio(); clear(); }}>
                {inbound ? "Close" : "Take it off the market"}
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  // ---- assembling one ------------------------------------------------------
  if (bundle.length < 1) return null;
  const q = portfolioQuote(game, parcels, bundle);
  const ask = Math.round(q.indicative * (askPct / 100));
  const preview = portfolioSettlement(game, parcels, bundle, ask);
  return (
    <div className="page-section">
      <div className="page-section-head">Package · {bundle.length} building{bundle.length === 1 ? "" : "s"}</div>
      {bundle.length < 2 ? (
        <div className="hint">Pick at least two buildings.</div>
      ) : (
        <>
          <div className="grid">
            <Row k="Worth one by one" v={usd(q.sumOfParts)} strong />
            {q.why.map((w, i) => (
              <Row key={i} k={w.label.replace(" — ", ": ")} v={`${w.pct >= 0 ? "+" : ""}${(w.pct * 100).toFixed(1)}%`} bad={w.pct < 0} />
            ))}
            <Row k="Likely price for all together" v={`${usd(q.indicative)}, ${Math.abs(q.spreadPct * 100).toFixed(1)}% ${q.spreadPct < 0 ? "less" : "more"}`}
              strong bad={q.spreadPct < 0} />
            <PortfolioCap q={q} ask={ask} bbls={bundle} />
            <Row k="Buyers who could pay" v={String(q.depth)} bad={q.depth <= 1} />
            {/* WHAT THE CLOSING TAKES, BEFORE YOU COMMIT TO IT. A pledged deed
                used to be refused outright with an instruction the facility
                itself would not let you follow; it settles at the release
                premium instead, and a premium you cannot see coming is a
                punishment rather than a decision. Struck at the indication,
                through the same schedule the close runs. */}
            <Row k="Your asking price" v={usd(ask)} strong />
            <PortfolioProceeds book={preview} />
          </div>
          <div className="hint">
            {preview.facilityDue > 0
              ? `Fewer than ${FACILITY_MIN_ASSETS} buildings would be left in the portfolio facility, so it is repaid from the price. `
              : preview.release > 0
                ? "Buildings in the portfolio facility are released from it, paid out of the price. "
                : ""}
            {q.depth <= 0
              ? "Nobody in town could pay for a package this size."
              : q.spreadPct < -0.10
              ? "A big discount, because buyers price the package by its weakest buildings."
              : q.spreadPct < -0.03
                ? "The usual discount for a package."
                : "Hardly any discount."}
          </div>
          {/* up to double the indication (owner, 2026-12-07: "list for 100% more if you want"); the market, not the slider, says no */}
          <Slider min={80} max={200} step={1} value={askPct} onChange={setAskPct}
            label="Asking price, against the likely one" format={(v: number) => `${v}% · ${usd(Math.round(q.indicative * (v / 100)))}`} />
          <div className="hint">Buyers lose interest after 9 months.</div>
          <div className="btn-row">
            <button
              className="btn btn-buy"
              disabled={q.depth <= 0}
              title={q.depth <= 0 ? "Nobody in town could pay for it" : undefined}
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
              Put it up for sale at {usd(ask)}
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
function ReturnsToDate() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const rows = derive(game, "portfolio.returnsToDate", () => returnsSoFar(game, parcels), [parcels]);
  if (!rows.length) return null;
  const pct = (x: number | null) => (x === null ? "—" : `${x >= 0 ? "" : "−"}${Math.abs(x * 100).toFixed(1)}%`);
  return (
    <div className="page-section">
      <div className="page-section-head"
        title="For each dollar you put in: the cash it has paid you since, plus what your share is worth today, before tax and selling costs. Buildings in the portfolio facility or owned by a fund are left out.">
        Return on each building so far
      </div>
      <table className="tbl">
        <thead>
          <tr><th>Building</th><th>Type</th><th className="num">Owned</th><th className="num">Cash in</th><th className="num">Cash back</th><th className="num">Equity today</th><th className="num" title="What you have back and still hold, for each dollar put in">Multiple</th><th className="num" title="The return a year (IRR), counting when each dollar went in and came out">A year</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.bbl} onClick={() => useStore.getState().openProperty(r.bbl, "summary")}>
              <td>{resolveRec(parcels, game, r.bbl)?.address ?? r.bbl}</td>
              <td className="book-type">{(() => { const rec = resolveRec(parcels, game, r.bbl); const dv = game.developments[r.bbl]; return dv ? `${devUseLabel(dv.use)}, being built` : rec ? useLabel(rec) : "—"; })()}</td>
              <td className="num">{r.years < 1 ? `${Math.round(r.years * 12)} mo` : `${r.years.toFixed(1)} yrs`}</td>
              <td className="num">{usd(r.equityIn)}</td>
              <td className="num">{usd(r.cashBack)}</td>
              <td className={"num" + (r.equityNow < 0 ? " neg" : "")}>{usd(r.equityNow)}</td>
              <td className={"num" + (r.multiple < 1 ? " neg" : "")}>{r.multiple.toFixed(2)}×</td>
              <td className={"num" + ((r.irr ?? 0) < 0 ? " neg" : "")}>{pct(r.irr)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}


/** A row's trend over the hold, from Holding.hist ([month, occ×1000, rent×100, NOI/yr]); hover reads first and last. */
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
      <title>{`${label}: ${fmt(v[0])} (${monthLabel(rows[0][0])}) → ${fmt(v[v.length - 1])} (${monthLabel(rows[rows.length - 1][0])})`}</title>
      <polyline points={d} />
    </svg>
  );
}

type Need = { key: string; label: string; title: string; red: boolean; tab: PropertyTab };
/** The docket's rows that name a building, as chips: a word, the row's own sentence on hover, the file tab that answers it. */
function needsByBbl(items: DocketItem[]): Map<string, Need[]> {
  const out = new Map<string, Need[]>();
  for (const it of items) {
    if (it.more !== undefined || it.key.startsWith("news:")) continue;
    const b = it.bbl ?? it.attnKey?.split(":")[1];
    if (!b || !/^\d{6,}$/.test(b)) continue;
    const head = it.key.split(":")[0];
    const sale = head === "offer" || head === "sale-bids" || head === "contract-close";
    const label = head === "loi" ? "Letter" : head === "lois" ? "Letters" : head === "tenant-ask" ? "Tenant asks" : head === "sweep" ? "Cash sweep"
      : head.includes("balloon") ? "Loan due" : head === "roll-cluster" || head === "lease-roll" ? "Leases ending"
      : head === "deliver" || head === "delivered" ? "Opening" : head === "arrears" ? "Rent owed" : head === "offer" ? "Offer"
      : head === "sale-bids" ? "Bids" : head === "contract-close" ? "Closing" : head === "nonrenew" ? "Leaving" : head === "out" ? "Tenant left" : it.cat === "capital" ? "Debt" : "To do";
    const tab: PropertyTab = it.cat === "capital" ? "money" : sale ? "deal"
      : head === "loi" || head === "lois" || head === "out" || head === "tenant-ask" || head === "roll-cluster" || head === "lease-roll" || head === "nonrenew" ? "leasing" : "summary";
    const red = !!it.urgent || (it.due !== undefined && it.due - (useStore.getState().game?.month ?? 0) <= 1);
    out.set(b, [...(out.get(b) ?? []), { key: it.key, label, title: it.sub ? `${it.title} · ${it.sub}` : it.title, red, tab }]);
  }
  return out;
}

/** Where the value sits by type, drawn: one stacked bar, a legend with each share (§5). */
function ExposureBar({ rows }: { rows: { h: Holding; rec?: ParcelRecord | null; v: number }[] }) {
  useNativeReads();
  const by = new Map<string, number>();
  for (const r of rows) {
    const k = r.h.groundLeased ? "Land leased out" : r.rec ? useLabel(r.rec) : "Other";
    by.set(k, (by.get(k) ?? 0) + Math.max(0, r.v));
  }
  const tot = [...by.values()].reduce((a, b) => a + b, 0);
  if (tot <= 0 || rows.length < 2) return null;
  const parts = [...by.entries()].sort((a, b) => b[1] - a[1]);
  return (
    <div className="book-expo" aria-label="Value by type">
      <div className="book-expo-bar">
        {parts.map(([k, v], i) => <i key={k} className={"book-expo-s s" + Math.min(i, 5)} style={{ width: `${(v / tot) * 100}%` }} title={`${k}: ${usd(v)} · ${Math.round((v / tot) * 100)}%`} />)}
      </div>
      <div className="book-expo-key">
        {parts.map(([k, v], i) => <span key={k}><i className={"book-expo-s s" + Math.min(i, 5)} />{k} <b className="mono">{Math.round((v / tot) * 100)}%</b></span>)}
      </div>
    </div>
  );
}
