import { WalkHere } from "@/ui/WalkDrop";
import { useEffect, useState } from "react";
import { returnsToDate } from "@/iface/gen/standing";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { initialCondIdx, cityAppraisal, ownedHoldingNoiYr, resolveRec, operatingStatement, remainingAbatement, inPlace, assetValue, landValue } from "@/iface/gen/value";
import { DEV_MARGIN } from "@/shared/value";
import { maxBuildable, replacementCost } from "@/iface/gen/dev";
import { dscrNow, dscrNowLabel, lenderTest, uncovered } from "@/ui/dscrNow";
import "@/ui/cleanup-building.css";
import { demandNow } from "@/iface/gen/demand";
import { gradeOf } from "@/iface/gen/rivals";
import { walt, unitStatus } from "@/iface/gen/leasing";
import { taxAppealQuote } from "@/iface/gen/tax";
import { describePropertyEvent, propertyTimeline } from "@/iface/gen/history";
import { cover, usd, sf, pctSigned } from "@/ui/format";
import { syndicateView } from "@/iface/gen/syndicate";
import { ParcelPanel } from "@/ui/panels/ParcelDesk";
import { KeyFigures, PropertyMemo } from "@/ui/panels/PropertyOverview";
import { AssetHistory, WorkoutDesk } from "@/ui/panels/PropertyDesks";
import { appraisedLabel, devUseLabel, band, PropTab, Big, Row, ShortBy } from "@/ui/panels/shared";
import { Gloss } from "@/ui/Glossary";
import { useNativeReads } from "@/state/nativeReads";

/** The building that pays best on the lot today (`maxBuildable`). */
function buildableLine(rec: Parameters<typeof maxBuildable>[0]): string {
  const b = maxBuildable(rec);
  if (!(b.gsf > 0)) return "None feasible";
  return `${sf(b.gsf)}, ${b.floors} floor${b.floors === 1 ? "" : "s"}`;
}

export function PropertyPage() {
  useNativeReads();
  const parcels = useStore((s) => s.parcels)!;
  const game = useStore((s) => s.game)!;
  const adjacency = useStore((s) => s.adjacency);
  // A folded lot reads as its site wherever the selection came from (back/forward, a stale link).
  const bbl = useStore((s) => (s.selectedBBL ? s.game?.merged?.[s.selectedBBL] ?? s.selectedBBL : s.selectedBBL));
  const [tab, setTab] = useState<PropTab>("summary");
  const fundingDue = !!bbl && !game.holdings[bbl] && !!game.talks?.[bbl]?.agreed;
  // The desk the map card asked for by name ("Open the Build desk"), read once.
  const askedTab = useStore((s) => s.propertyTab);
  // A different building is a different file. Opening one and landing on the
  // last building's mortgage tab is how you misread a balance. The exception
  // is a signed purchase contract: opening it from Deals should show the
  // financing choices immediately, not hide them behind an Overview tab.
  useEffect(() => {
    const holding = bbl ? game.holdings[bbl] : undefined;
    if (bbl && holding?.devDraft && !game.developments[bbl]) setTab("build");
    else setTab(fundingDue ? "deal" : "summary");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bbl, fundingDue]);
  // The asked-for desk wins over the default above (declared after it, so it
  // runs after it on the same mount), and is consumed once. Clearing it must
  // not re-run the default — that is why this is its own effect.
  useEffect(() => {
    if (!askedTab) return;
    setTab(askedTab === "ask" ? "leasing" : askedTab === "works" ? "ops" : askedTab === "paydown" ? "money" : askedTab);
    useStore.setState({ propertyTab: null });
  }, [askedTab]);
  if (!bbl) return <div className="hint">No property selected.</div>;
  const rec = resolveRec(parcels, game, bbl);
  if (!rec) return <div className="hint">Property not found.</div>;
  const h = game.holdings[bbl];
  const cond = h?.condition ?? gradeOf(game, rec);
  // ONE APPRAISAL. The header read `assetValue` — the class model — for a
  // building you did not own, while the card below read the disclosed roll
  // and the lender's own appraisal agreed with the card; a listed retail
  // building showed $4.22-4.76M up here and $3.77-4.25M underneath, and the
  // lender came back at $3.92M. `cityAppraisal` is January's figure for every
  // there is one, the owned mark when it is yours, the leased fee when it is
  // ground-leased — the same number every desk and every lender prices.
  const value = cityAppraisal(game, bbl).v;
  // A ground-leased fee can resolve as a standing tower (the lessee's). That
  // is not a building YOU operate — Rent roll / Operations stay off, and the
  // headline NOI is the ground coupon, not a vacant shell.
  const leasedFee = !!h?.groundLeased;
  const built = rec.class !== "land" && rec.bldgArea > 0 && !leasedFee;
  // IN PLACE OR NOTHING. The unowned branch here quoted `noiYr` — which is the
  // class model AND is before property tax, so an unowned building's headline
  // NOI was overstated twice over against the owned one right beside it. One
  // accessor, both cases, and the tax comes off exactly once.
  const ipHdr = inPlace(rec, game, bbl, value);
  const noi = leasedFee && h
    ? ownedHoldingNoiYr(game, parcels, h)
    : (built ? ipHdr.noi : 0);
  const dsYr = (h?.loan?.monthlyPmt ?? 0) * 12;
  // VALUE AGAINST COST NEW, LIKE FOR LIKE (2026-11-28). This put the
  // appraisal — land, in-place leases and all — over the cost of the
  // building alone, so a 1996 shed let 40% over market read 1.66x and
  // "invites new supply" where nothing pencilled (F9). A builder compares
  // what a building like this is worth at market rents, with no roll of
  // anyone's, against the land plus the cost of building it new; it clears
  // when that beats the developer's margin (value.ts DEV_MARGIN, RICS / the
  // housing-kit 15-20%).
  const costNew = built ? replacementCost(rec as never, game.econ) + landValue(rec, game.econ) : 0;
  const atMarket = built ? assetValue(rec, game.econ, cond, h?.condIdx ?? initialCondIdx(rec, game.month, cond)) : 0;
  const vcn = costNew > 0 ? atMarket / costNew : null;
  const vcnText = vcn === null ? "" : `${vcn.toFixed(2)}x, new construction feasible above ${(1 + DEV_MARGIN).toFixed(2)}x`;
  const dev = game.developments[bbl];
  const taxAppeal = h ? taxAppealQuote(game, parcels, bbl) : null;
  const appealTab: PropTab = built ? "leasing" : "summary";
  const timeline = propertyTimeline(game, bbl);
  // WHICH DESKS THIS BUILDING HAS. A tab that would open on an empty page is
  // worse than no tab: it teaches the player that the page lies about where
  // things are. Assembly is the awkward one — the Land desk hides itself when
  // there is no adjoining deed of yours, so the tab has to ask the same
  // question the desk does.
  const ownsNeighbour = (adjacency?.[bbl] ?? []).some((n) => game.holdings[n]);
  const TABS: { key: PropTab; label: string; show: boolean }[] = [
    { key: "summary", label: "Overview", show: true },
    // RENT ROLL AND OPERATIONS ARE ONE TAB (owner, 2026-12-01: "merge them into
    // one tab"). The asks, the auto-lease switch and the TI cap set what the
    // roll signs at, and sat a tab away from it; the building's service, its
    // capital plan and its taxes follow on the same page.
    { key: "leasing", label: "Leasing and operations", show: !!h && built },
    // ...and on dirt you own: it is where you borrow against it (land loan)
    { key: "money", label: "Debt", show: !!h },
    { key: "deal", label: h ? "Sell" : "Buy", show: true },
    { key: "build", label: built ? "Convert or build" : "Build",
      show: !!h && (leasedFee || rec.class === "land" || !!dev || ownsNeighbour
        || (!h.groundLeased && rec.class !== "multifamily")) },
    { key: "history", label: "History", show: timeline.length > 0 },
  ];
  const shown = TABS.filter((t) => t.show);
  // A tab can disappear under you — you sell the neighbouring lot and Build
  // goes with it. Fall back rather than render a page with nothing on it.
  const want = tab === "ops" ? "leasing" : tab;   // the old Operations tab is the merged one
  const active = shown.some((t) => t.key === want) ? want : "summary";
  // the assessment appeal: an operating line, so it closes the Rent roll & ops tab (a lot's Overview with no building)
  const appeal = (h?.taxAppeal ? (
        <div className="page-section">
          <div className="page-section-head">Property tax appeal filed</div>
          <div className="grid">
            <Row k="City's assessed value" v={usd(h.taxAppeal.assessedAtFile)} />
            <Row k="Value claimed" v={usd(h.taxAppeal.target)} strong />
            <Row k="Decision" v={monthLabel(h.taxAppeal.decideM)} />
          </div>
        </div>
      ) : taxAppeal && taxAppeal.worth > 0 ? (
        <div className="page-section">
          <div className="page-section-head">Property tax appeal</div>
          <div className="grid">
            <Row k="City's assessed value" v={usd(taxAppeal.assessed)} bad />
            <Row k="Value claimed" v={usd(taxAppeal.target)} strong />
            <Row k="You save if approved" v={`${usd(taxAppeal.yours)}/yr to ${monthLabel(taxAppeal.untilM)}`} />
            <Row k="Decision" v={`${taxAppeal.months} mo, won if still over value by more than 5%`} />
          </div>
          <button className="btn" style={{ marginTop: 8 }} disabled={game.cash < taxAppeal.fee}
            title={game.cash < taxAppeal.fee ? `Fee ${usd(taxAppeal.fee)}. Cash ${usd(game.cash)}` : undefined}
            onClick={() => useStore.getState().appealTax(bbl)}>
            File appeal, {usd(taxAppeal.fee)}
          </button>
          <ShortBy need={taxAppeal.fee} have={game.cash} cash />
          <div className="hint">
            Fee is nonrefundable. If denied, no refiling for 3 yr.
          </div>
        </div>
      ) : null);
  return (
    <div className="prop-page">
      {/* SIX TILES, THEN ONE LINE (UI clean-up, 2026-11). The header was twelve
          tiles and a facts column, 560px before any tab; the secondary reads are
          the same numbers, smaller, each with its tooltip. */}
      {/* A STANDING BUILDING READS LIKE AN OFFERING MEMO (owner, 2026-12-01):
          six large figures on every tab — value, NOI and cap, occupancy, rent
          against market, WALT, demand — and the working under Overview. Dirt
          and a leased fee keep the tiles below. */}
      {built ? <KeyFigures bbl={bbl} /> : <div className="stat-strip">
        <Big label={appraisedLabel(game, bbl)} value={band(bbl, value)} />
        {leasedFee && <Big label="Ground rent/yr" value={usd(noi)} bad={noi < 0} />}
        {h && <Big label="Cash flow/yr" value={usd(noi - dsYr)} bad={noi - dsYr < 0} />}
        {h && (h.loan || h.mezz) && (
          <Big label="Debt" value={usd((h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0))} />
        )}
        {h && h.loan && (() => {
          const d = dscrNow(rec, game, h), t = lenderTest(rec, game, h);
          return d === null ? null : <>
            <Big label={dscrNowLabel(h)} value={cover(d, "x")} bad={uncovered(d)} />
            {t ? <Big label={t.label} value={`${t.words}, ${t.when}`} bad={t.failing} /> : <Big label="Lender's test" value="No DSCR covenant" />}
          </>;
        })()}
        {h && !h.loan && !h.mezz && (() => {
          const syn = syndicateView(game, parcels, bbl);
          if (syn) return <Big label="Your equity" value={usd(syn.yours)} />;
          return <Big label={h.jv ? `Your equity, ${Math.round((1 - h.jv.share) * 100)}%` : "Equity"} value={usd(value * (1 - (h.jv?.share ?? 0)))} />;
        })()}
      </div>}
      <div className="prop-head">
        <div className="prop-facts">
          {!(built && active === "summary") && (() => {
            const f: { k: string; v: string; gloss?: string; bad?: boolean }[] = [];
            // the tiles these were, before the six figures took the header
            if (built && h) {
              f.push({ k: "Cash flow", v: `${usd(noi - dsYr)}/yr`, bad: noi - dsYr < 0 });
              if (h.loan || h.mezz) f.push({ k: "Debt", v: usd((h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0)) });
            }
            if (h && dsYr > 0) f.push({ k: "Debt service", v: `${usd(dsYr)}/yr` });
            if (built && h?.loan) {
              const d = dscrNow(rec, game, h), t = lenderTest(rec, game, h);
              if (d !== null) f.push({ k: dscrNowLabel(h), v: cover(d, "x"), bad: uncovered(d) });
              if (d !== null) f.push(t ? { k: t.label, v: `${t.words}, ${t.when}`, bad: t.failing } : { k: "Lender's test", v: "No DSCR covenant" });
            }
            if (built) f.push({ k: "", v: `${sf(rec.bldgArea)}, ${rec.floors} floor${rec.floors === 1 ? "" : "s"}, built ${rec.yearBuilt}` });
            f.push({ k: "Lot", v: sf(rec.lotArea) });
            if (rec.bldgArea > 0) f.push({ k: "FAR", gloss: "FAR", v: (rec.bldgArea / Math.max(1, rec.lotArea)).toFixed(1) });
            f.push({ k: "Most profitable build", v: buildableLine(rec) });
            f.push({ k: "Demand", v: `${Math.round(demandNow(game, rec))}/100` });
            if (built && h) {
              const u = unitStatus(rec, h, game.month);
              f.push({ k: "Suites leased", v: `${u.leased} of ${u.total}`, bad: u.leased < u.total * 0.6 });
              if (h.tenants.length > 0) f.push({ k: "WALT", gloss: "WALT", v: `${walt(h, game.month).toFixed(1)} yr`, bad: walt(h, game.month) < 3 });
              const os = operatingStatement(rec, game.econ, h, game.month);
              f.push({ k: "Unrecovered OpEx and taxes", v: `${(os.leakage * 100).toFixed(0)}%`, bad: os.leakage > 0.45 });
              if (remainingAbatement(h, game.month) > 0) f.push({ k: "Free rent outstanding", v: usd(-remainingAbatement(h, game.month)), bad: true });
            }
            if (built && vcn !== null) f.push({ k: "Value/replacement cost", v: vcnText, bad: vcn > 1 + DEV_MARGIN });
            if (h && (h.loan || h.mezz || built)) {
              const syn = syndicateView(game, parcels, bbl);
              if (syn) f.push({ k: "Your equity", v: `${usd(syn.yours)}, investors ${usd(syn.theirs)}` });
              else f.push({ k: h.jv ? `Your equity, ${Math.round((1 - h.jv.share) * 100)}%` : "Equity", v: usd((value - (h.loan?.balance ?? 0) - (h.mezz?.balance ?? 0)) * (1 - (h.jv?.share ?? 0))) });
            }
            if (h) {
              const r = returnsToDate(game, parcels).find((x) => x.bbl === bbl);
              if (r) f.push({ k: "Equity multiple", gloss: "equity multiple", v: `${r.multiple.toFixed(2)}x${r.irr !== null ? `, IRR ${pctSigned(r.irr)}` : ""}, before tax`, bad: r.multiple < 1 });
            }
            if (leasedFee && rec.bldgArea > 0 && game.groundLeases?.[bbl]) {
              f.push({ k: "Ground tenant", v: `${game.groundLeases[bbl].tenant}, ${game.groundLeases[bbl].floors ?? rec.floors} floors, ${sf(rec.bldgArea)}` });
            }
            return f.map((x, i) => (
              <span key={i} className="prop-fact">
                {x.k && <span className="prop-fact-k">{x.gloss ? <Gloss term={x.gloss}>{x.k}</Gloss> : x.k}</span>}
                <span className={"mono" + (x.bad ? " neg" : "")}>{x.v}</span>
              </span>
            ));
          })()}
        </div>
        <div className="btn-row">
          {!h && game.listings.some((l) => l.bbl === bbl) && (
            // under contract or mid-talks it is no longer an offer to make
            <button className="btn btn-buy" onClick={() => setTab("deal")}>
              {game.talks?.[bbl]?.agreed ? "Close purchase" : game.talks?.[bbl] ? "View negotiation" : "Make offer"}
            </button>
          )}
          {!h && (
            <button className={"btn" + (game.watch?.includes(bbl) ? " btn-on" : "")}
              onClick={() => useStore.getState().toggleWatch(bbl)}>
              {game.watch?.includes(bbl) ? "Shortlisted" : "Shortlist"}
            </button>
          )}
          {h && (
            <button className="btn btn-sell" onClick={() => setTab("deal")}>
              {h.sale ? "View bids" : "Sell"}
            </button>
          )}
          <button className="btn" onClick={() => useStore.getState().focus(bbl, true)}>
            Show on map
          </button>
          <WalkHere bbl={bbl} className="btn" />
        </div>
      </div>
      {/* A default is not a tab. It is the only thing on the page that matters
          while it is running, so it stays above the tab bar on every one. */}
      <WorkoutDesk bbl={bbl} />

      <div className="prop-tabs">
        {shown.map((t) => (
          <button
            key={t.key}
            className={"prop-tab" + (active === t.key ? " on" : "")}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {active === "money" && <AssetHistory bbl={bbl} />}
      {/* THE TAX APPEAL IS AN OPPORTUNITY, NOT AN EMERGENCY. It sat above the
          tab bar with the default desk, so every tab of a freshly bought
          building opened on a five-row appeal quote. Taxes are an operating
          line; it closes the Rent roll & ops tab (Overview for a lot with no building). */}
      {active === appealTab && !built && appeal}
      {active === "history" && (
        <div className="page-section">
          <div className="page-section-head">History</div>
          <table className="tb">
            <thead><tr><th>Date</th><th>Event</th><th>Detail</th></tr></thead>
            <tbody>
              {timeline.map((event, i) => {
                const row = describePropertyEvent(event);
                return <tr key={`${event.m}:${event.kind}:${i}`}><td>{row.when}</td><td>{row.title}</td><td>{row.detail}</td></tr>;
              })}
            </tbody>
          </table>
        </div>
      )}
      {active === "build" && dev && (
        <div className="page-section">
          <div className="page-section-head">{dev.mode === "reuse" ? "Conversion under way" : "Under construction"}</div>
          <div className="grid">
            <Row k="Building" v={`${devUseLabel(dev.use)}, ${sf(dev.sf)}, ${dev.floors} floors`} strong />
            {dev.bts && (
              <Row k="Build-to-suit tenant"
                v={`${dev.bts.name}, ${sf(dev.bts.sf)} at $${dev.bts.rentPsf.toFixed(2)}/sf, ${Math.round(dev.bts.termM / 12)} yr`}
                strong />
            )}
            {/* THE BUDGET MOVES, AND SO DOES THE NUMBER THAT MATTERS.
                A job under way is not the job that was approved: change orders
                and cost-plus escalation grow costTotal every month it runs.
                Showing the budget alone made that invisible — the all-in per
                foot is the number a developer watches drift, because it is the
                one that decides whether the building is still worth finishing.
                Land is included for the same reason it is in the plan: it is
                in the basis the yield was underwritten against. */}
            <Row k="Construction budget" v={usd(dev.costTotal)} />
            <Row
              k="Total cost with land and interest"
              v={`${usd(dev.costTotal + (dev.landBasis ?? 0) + dev.interestReserve)}, $${((dev.costTotal + (dev.landBasis ?? 0) + dev.interestReserve) / Math.max(1, dev.sf)).toFixed(0)}/sf`}
              strong
            />
            {/* Financed with the job, spent on tenants rather than steel, and
                paid across as cash the day the building opens. */}
            {(dev.leaseUpReserve ?? 0) > 0 && (
              <Row k="Leasing reserve" v={`${usd(dev.leaseUpReserve!)}, released at opening`} />
            )}
            <Row k="Delivers" v={monthLabel(dev.deliverM)} />
            {/* STILL TO FUND. The one number a developer mid-build checks every
                month, and it was nowhere on this screen. */}
            <Row
              k="Your equity in"
              v={`${usd(dev.equitySpent)} of ${usd(Math.max(dev.equitySpent, dev.equityBudget))}`}
            />
            <Row
              k="Your equity remaining"
              v={usd(Math.max(0, dev.equityBudget - dev.equitySpent))}
              strong
              bad={dev.equityBudget - dev.equitySpent > game.cash}
            />
            {dev.costTotal > 0 && dev.contingencyUsed > 0 && (
              <Row k="Contingency used" v={`${usd(dev.contingencyUsed)} of ${usd(dev.contingency)}`} bad={dev.contingencyUsed > dev.contingency * 0.7} />
            )}
          </div>
        </div>
      )}
      {active === "summary" && built && <PropertyMemo bbl={bbl} />}
      <div className="prop-cols">
        <ParcelPanel embedded tab={active} memo={built} />
      </div>
      {active === appealTab && built && appeal}
    </div>
  );
}
