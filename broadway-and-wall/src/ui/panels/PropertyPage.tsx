import { useEffect, useState } from "react";
import { returnsToDate } from "@/iface/gen/standing";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { initialCondIdx, marketAppraisal, marketValueBridge, ownedHoldingNoiYr, resolveRec, operatingStatement, remainingAbatement, inPlace, assetValue, landValue } from "@/iface/gen/value";
import { DEV_MARGIN } from "@/shared/value";
import { bridgeTitle } from "@/ui/panels/ValueBridge";
import { maxBuildable, replacementCost } from "@/iface/gen/dev";
import { farMaxFor } from "@/iface/gen/proforma";
import { dscr } from "@/iface/gen/debt";
import "@/ui/cleanup-building.css";
import { demandNow } from "@/iface/gen/demand";
import { gradeOf } from "@/iface/gen/rivals";
<<<<<<< HEAD
import { USE_WORD } from "@/shared/mix";
=======
>>>>>>> origin/main
import { walt, unitStatus } from "@/iface/gen/leasing";
import { taxAppealQuote } from "@/iface/gen/tax";
import { describePropertyEvent, propertyTimeline } from "@/iface/gen/history";
import { usd, sf, pctSigned } from "@/ui/format";
import { syndicateView } from "@/iface/gen/syndicate";
import { ParcelPanel } from "@/ui/panels/ParcelDesk";
import { KeyFigures, PropertyMemo } from "@/ui/panels/PropertyOverview";
import { AssetHistory, WorkoutDesk } from "@/ui/panels/PropertyDesks";
import { WhyButton } from "@/ui/WhyChain";
import { capWhy, valueLead } from "@/ui/whyLinks";
import { dominantUse } from "@/iface/gen/mix";
import { useLabel, band, PropTab, Big, Row, occRead, occLabel, occTitle, ShortBy } from "@/ui/panels/shared";
import { useNativeReads } from "@/state/nativeReads";

/**
 * WHAT CAN ACTUALLY STAND ON THE LOT. Zoning's envelope is lot x FAR, but a
 * small lot runs out of height long before it runs out of FAR: a 3,189 sf
 * corner zoned to 29.5 read "94,076 sf · up to 12 floors" — a 7,800 sf plate on
 * a 3,200 sf lot. `maxBuildable` is the planner's own arithmetic at the widest
 * footprint the Build desk allows, so this line is a building you can draw.
 */
function buildableLine(rec: Parameters<typeof maxBuildable>[0]): string {
  const b = maxBuildable(rec);
  return `${sf(b.gsf)} at most on a ${sf(rec.lotArea)} lot, ${b.floors} floor${b.floors === 1 ? "" : "s"}`;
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
    setTab(askedTab === "ask" ? "leasing" : askedTab);
    useStore.setState({ propertyTab: null });
  }, [askedTab]);
  if (!bbl) return <div className="hint">Nothing selected.</div>;
  const rec = resolveRec(parcels, game, bbl);
  if (!rec) return <div className="hint">Unknown parcel.</div>;
  const h = game.holdings[bbl];
  const cond = h?.condition ?? gradeOf(game, rec);
  // ONE APPRAISAL. The header read `assetValue` — the class model — for a
  // building you did not own, while the card below read the disclosed roll
  // and the lender's own appraisal agreed with the card; a listed retail
  // building showed $4.22-4.76M up here and $3.77-4.25M underneath, and the
  // lender came back at $3.92M. `marketAppraisal` is the disclosed roll when
  // there is one, the owned mark when it is yours, the leased fee when it is
  // ground-leased — the same number every desk and every lender prices.
  const value = marketAppraisal(game, rec, bbl, cond, parcels);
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
  const occ = built ? ipHdr.occ : 0;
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
  const vcnTitle = `Let at market rents it is worth ${usd(atMarket)}; land and a new building cost ${usd(costNew)}. Above ${(1 + DEV_MARGIN).toFixed(2)}× new ones are worth building.`;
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
    { key: "leasing", label: "Leases and running", show: !!h && built },
    // ...and on dirt you own: it is where you borrow against it (land loan)
    { key: "money", label: "Money", show: !!h },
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
            <Row k="City's value" v={usd(h.taxAppeal.assessedAtFile)} />
            <Row k="You say" v={usd(h.taxAppeal.target)} strong />
            <Row k="Answer in" v={monthLabel(h.taxAppeal.decideM)} />
            <Row k="Chance to win" v={`${(h.taxAppeal.odds * 100).toFixed(0)}%`} />
          </div>
        </div>
      ) : taxAppeal ? (
        <div className="page-section">
          <div className="page-section-head">Property tax appeal</div>
          <div className="grid">
            <Row k="City's value" v={usd(taxAppeal.assessed)} bad />
            <Row k="What it is worth" v={usd(taxAppeal.target)} strong />
            <Row k="You could save" v={`${usd(taxAppeal.annualSavings)} a year`} />
            <Row k="Fee, not refunded" v={usd(taxAppeal.fee)} />
            <Row k="Answer in" v={`${taxAppeal.months} mo, ${(taxAppeal.odds * 100).toFixed(0)}% chance to win`} />
          </div>
          <button className="btn" style={{ marginTop: 8 }} disabled={game.cash < taxAppeal.fee}
            title={game.cash < taxAppeal.fee ? `The fee is ${usd(taxAppeal.fee)}; you have ${usd(game.cash)} in cash` : undefined}
            onClick={() => useStore.getState().appealTax(bbl)}>
            Appeal the assessment · {usd(taxAppeal.fee)}
          </button>
          <ShortBy need={taxAppeal.fee} have={game.cash} cash />
          <div className="hint">
            Fee non-refundable. If denied: assessment unchanged, 3-yr wait to refile.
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
        <Big label="Appraised value" value={band(bbl, value)}
          title={built ? bridgeTitle(marketValueBridge(game, rec, bbl, cond, parcels)) : undefined}
          why={built ? <WhyButton id={capWhy(game, dominantUse(rec))} lead={valueLead(game, dominantUse(rec), value, noi)} /> : undefined} />
        <Big
          label={leasedFee ? "Ground rent / yr" : "NOI / yr"}
          value={(built || leasedFee) ? usd(noi) : "—"}
          bad={noi < 0}
        />
        {leasedFee ? (
          <Big label="Your part" value="the land, leased out" />
        ) : (
          // ONE BASIS, THE ONE EVERY OTHER SCREEN USES: lettable feet.
          (() => {
            const r = ipHdr.h ? occRead(rec, ipHdr.h) : null;
            const v = r ? r.lettableOcc : occ;
            return <Big label="Occupancy" value={!built ? "—" : r ? occLabel(r) : (v * 100).toFixed(0) + "%"} warn={built && v < 0.75} title={r ? occTitle(r) : undefined} />;
          })()
        )}
        {h && <Big label="Cash flow / yr" value={usd(noi - dsYr)} bad={noi - dsYr < 0} />}
        {h && (h.loan || h.mezz) && (
          <Big label="Debt" value={usd((h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0))}
            title={`Loan payments ${usd(dsYr)} a year${h.mezz ? `, mezzanine loan ${usd(h.mezz.balance)}` : ""}`} />
        )}
        {h && h.loan && (() => {
          const d = dscr(rec, game, h);
          return <Big label="Coverage (DSCR), last 12 months" value={d === null ? "—" : `${d.toFixed(2)}×`} bad={d !== null && d < (h.loan.minDSCR ?? 1.2)}
            title={`The last 12 months' NOI over a year of loan payments, tested at each quarter end${h.loan.minDSCR ? `. The loan requires ${h.loan.minDSCR.toFixed(2)}×` : ""}`} />;
        })()}
        {h && !h.loan && !h.mezz && (() => {
          const syn = syndicateView(game, parcels, bbl);
          if (syn) return <Big label="Your equity" value={usd(syn.yours)} title={`${usd(syn.equity)} in all, of which your investors' ${usd(syn.theirs)}`} />;
          return <Big label={h.jv ? `Equity · yours ${Math.round((1 - h.jv.share) * 100)}%` : "Equity"} value={usd(value * (1 - (h.jv?.share ?? 0)))} />;
        })()}
        {!h && built && vcn !== null && (
          <Big label="Value against cost new" title={vcnTitle} value={`${vcn.toFixed(2)}×`} bad={vcn > 1 + DEV_MARGIN} />
        )}
      </div>}
      <div className="prop-head">
        <div className="prop-facts">
          {!(built && active === "summary") && (() => {
            const f: { k: string; v: string; title?: string; bad?: boolean }[] = [];
            // the tiles these were, before the six figures took the header
            if (built && h) {
              f.push({ k: "Cash flow", v: `${usd(noi - dsYr)} a year`, bad: noi - dsYr < 0 });
              if (h.loan || h.mezz) f.push({ k: "Debt", v: usd((h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0)), title: `Loan payments ${usd(dsYr)} a year` });
              if (h.loan) {
                const d = dscr(rec, game, h);
                f.push({ k: "DSCR", v: d === null ? "—" : `${d.toFixed(2)}×`, bad: d !== null && d < (h.loan.minDSCR ?? 1.2) });
              }
            }
            if (built) f.push({ k: "", v: `${sf(rec.bldgArea)} · ${rec.floors} floor${rec.floors === 1 ? "" : "s"} · built ${rec.yearBuilt}` });
            f.push({ k: "Lot", v: sf(rec.lotArea) });
            f.push({ k: "FAR", v: `${(rec.bldgArea / Math.max(1, rec.lotArea)).toFixed(1)} / ${farMaxFor(rec).toFixed(1)}`, title: `What stands, against what zoning allows. ${buildableLine(rec)}` });
            f.push({ k: "Demand", v: String(Math.round(demandNow(game, rec))) });
            if (built && h) {
              const u = unitStatus(rec, h, game.month);
              f.push({ k: "Spaces", v: `${u.leased} / ${u.total}`, bad: u.leased < u.total * 0.6 });
              if (h.tenants.length > 0) f.push({ k: "Leases left, average", v: `${walt(h, game.month).toFixed(1)} yrs`, bad: walt(h, game.month) < 3 });
              const os = operatingStatement(rec, game.econ, h, game.month);
              f.push({ k: "You pay", v: `${(os.leakage * 100).toFixed(0)}% of costs`, title: "The part of running costs and property tax the leases do not make tenants pay back.", bad: os.leakage > 0.45 });
              if (remainingAbatement(h, game.month) > 0) f.push({ k: "Free rent owed", v: usd(-remainingAbatement(h, game.month)), bad: true, title: "Free months promised and not used up yet. A buyer takes this off the price." });
              if (vcn !== null) f.push({ k: "Value against cost new", v: `${vcn.toFixed(2)}×`, title: vcnTitle, bad: vcn > 1 + DEV_MARGIN });
            }
            if (h && (h.loan || h.mezz || built)) {
              const syn = syndicateView(game, parcels, bbl);
              if (syn) f.push({ k: "Your equity", v: usd(syn.yours), title: `${usd(syn.equity)} in all, of which your investors' ${usd(syn.theirs)}` });
              else f.push({ k: h.jv ? `Equity ${Math.round((1 - h.jv.share) * 100)}%` : "Equity", v: usd((value - (h.loan?.balance ?? 0) - (h.mezz?.balance ?? 0)) * (1 - (h.jv?.share ?? 0))) });
            }
            if (h) {
              const r = returnsToDate(game, parcels).find((x) => x.bbl === bbl);
              if (r) f.push({ k: "Return", v: `${r.multiple.toFixed(2)}×${r.irr !== null ? ` · ${pctSigned(r.irr)}` : ""}`, title: "Before tax: what it has paid you plus your equity today, for each dollar put in, and the return a year.", bad: r.multiple < 1 });
            }
            if (leasedFee && rec.bldgArea > 0 && game.groundLeases?.[bbl]) {
              f.push({ k: "Leased to", v: `${game.groundLeases[bbl].tenant} · ${game.groundLeases[bbl].floors ?? rec.floors} floors · ${sf(rec.bldgArea)}` });
            }
            return f.map((x, i) => (
              <span key={i} className="prop-fact" title={x.title}>
                {x.k && <span className="prop-fact-k">{x.k}</span>}
                <span className={"mono" + (x.bad ? " neg" : "")}>{x.v}</span>
              </span>
            ));
          })()}
        </div>
        <div className="btn-row">
          {!h && game.listings.some((l) => l.bbl === bbl) && (
            // under contract or mid-talks it is no longer an offer to make
            <button className="btn btn-buy" onClick={() => setTab("deal")}
              title="Its price, what it earns, your offer and how you pay">
              {game.talks?.[bbl]?.agreed ? "Close the purchase ▸" : game.talks?.[bbl] ? "Your talks ▸" : "Make an offer ▸"}
            </button>
          )}
          {!h && (
            <button className={"btn" + (game.watch?.includes(bbl) ? " btn-on" : "")}
              onClick={() => useStore.getState().toggleWatch(bbl)}
              title="You hear when it goes up for sale, and its news shows with your own.">
              {game.watch?.includes(bbl) ? "★ On the shortlist" : "☆ Shortlist"}
            </button>
          )}
          {h && (
            <button className="btn btn-sell" onClick={() => setTab("deal")}
              title={h.sale ? "Its price and the bids" : "Put it up for sale"}>
              {h.sale ? "For sale, see the bids" : "Sell"}
            </button>
          )}
          <button className="btn" onClick={() => useStore.getState().focus(bbl, true)}
            title={`Show on map · parcel ${rec.bbl} · ${useLabel(rec)} · ${rec.zoneDist}`}>
            ⌖ Map
          </button>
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
          <div className="page-section-head">What happened here</div>
          <div className="mini-list">
            {timeline.map((event, i) => {
              const row = describePropertyEvent(event);
              return (
                <div className="mini-row" key={`${event.m}:${event.kind}:${i}`}>
                  <span>
                    <strong>{row.title}</strong>
                    <span className="dim"> · {row.detail}</span>
                  </span>
                  <span className="mono dim">{row.when}</span>
                </div>
              );
            })}
          </div>
          <div className="hint">
            Record stays with the property across owners.
          </div>
        </div>
      )}
      {active === "build" && dev && (
        <div className="page-section">
          <div className="page-section-head">{dev.mode === "reuse" ? "Being converted" : "Being built"}</div>
          <div className="grid">
<<<<<<< HEAD
            <Row k="The building" v={`${sf(dev.sf)} of ${USE_WORD[dev.use as keyof typeof USE_WORD] ?? dev.use}, ${dev.floors} floors`} strong />
=======
            <Row k="The building" v={`${sf(dev.sf)} of ${dev.use}, ${dev.floors} floors`} strong />
>>>>>>> origin/main
            {dev.bts && (
              <Row k="Built for a tenant"
                v={`${dev.bts.name} · ${sf(dev.bts.sf)} at $${dev.bts.rentPsf.toFixed(2)}/sf · ${Math.round(dev.bts.termM / 12)} yrs`}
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
            <Row k="Budget" v={usd(dev.costTotal)} />
            <Row
              k="Total cost"
              v={`${usd(dev.costTotal + (dev.landBasis ?? 0) + dev.interestReserve)} · $${((dev.costTotal + (dev.landBasis ?? 0) + dev.interestReserve) / Math.max(1, dev.sf)).toFixed(0)}/sf`}
              strong
              title="The land, the building work with its changes, fees, and the interest set aside."
            />
            {/* Financed with the job, spent on tenants rather than steel, and
                paid across as cash the day the building opens. */}
            {(dev.leaseUpReserve ?? 0) > 0 && (
              <Row k="Kept for letting it" v={`${usd(dev.leaseUpReserve!)}, yours to use once it opens`} />
            )}
            <Row k="Ready" v={monthLabel(dev.deliverM)} />
            {/* STILL TO FUND. The one number a developer mid-build checks every
                month, and it was nowhere on this screen. */}
            <Row
              k="Your money in"
              v={`${usd(dev.equitySpent)} of ${usd(dev.equityBudget)}`}
            />
            <Row
              k="Your money still to go in"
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
