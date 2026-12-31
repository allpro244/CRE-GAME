import { OffMarket } from "@/ui/panels/file/OffMarket";
import { jobBuilt } from "@/shared/cityJobs";
import { askAgain, reopensM } from "@/shared/acquire";
import { chargeWords } from "@/ui/loanCharges";
import { clearBill } from "@/ui/rebuild";
import { OwnerName } from "@/ui/kit/Owner";
import { jobTrouble } from "@/iface/gen/jobTrouble";
import { stanceOf, costPaid } from "@/shared/value";
import { readMemo } from "@/ui/panels/PropertyOverview";
import { approachLive, approachLastM } from "@/iface/gen/acquire";
// Property panel shell — glance card + tab router for one selected deed.
// Deal desks live in sibling modules so this file stays the wiring, not the warehouse:
//   AcquireDesk   buy / sell / list / ground lease / disclosed roll / vacant possession
//   RefiDesk      permanent debt on a deed
//   DevelopDesk   ground-up + adaptive reuse (Programme · Design · Financing)
import { AskNudge } from "./AskNudge";
import { consentFor } from "@/iface/gen/vehicles";
import { cityAppraisal } from "@/iface/gen/value";
import { GROUND_FMV_RESET_M } from "@/shared/value";
import { memo, useEffect, useRef, useState } from "react";
import { useStore } from "@/state/store";
import { useHeldGame } from "@/ui/heldGame";
import { useMasonry } from "@/ui/useMasonry";
import { CLASS_COLOR, CLASS_LABEL } from "@/data/types";
import { monthLabel } from "@/shared/types";
import { CREDIT_LABEL, START_YEAR } from "@/shared/types";
import { OpsChoices } from "@/ui/panels/OpsChoices";
import type { BuiltClass } from "@/shared/engineTypes";
import { marketRentPsfYr, flatsRollPsf, flatsAskPsf, renovationFunding, resolveRec, propertyTaxYr, useRentPsfYr, operatingStatement, landValue, proFormaNOIYr, remainingAbatement, landRead, rentableSf, rentableRatio, plateOf, useRentableSf } from "@/iface/gen/value";
import { recoveryOf } from "@/shared/value";
import { programCost, programEffect, takeoverEquityNeed, maxBuildable } from "@/iface/gen/dev";
import { gradeOf } from "@/iface/gen/rivals";
import { PROGRAMS } from "@/shared/dev";
import { assemblagePressure, hasOwnedSiteNeighbor, siteDeeds } from "@/iface/gen/actions";
import { currentAskPsfYr } from "@/iface/gen/absorption";
import { isCommercial, vacantSf, useVacantSf, walt, notReadySf, unitStatus, unitCount, suiteSf, avgUnitSf, renewalIntent, minLettableSf, unlettableRemainderSf, autoLeaseRule, suiteFit } from "@/iface/gen/leasing";
import { StackingList } from "@/ui/panels/StackingList";
import { whyNoRaze } from "@/ui/panels/file/read";
import { stacksOf } from "@/iface/gen/plates";
import { assignTenantFloors } from "@/ui/panels/plates";
import { supportableOcc } from "@/iface/gen/absorption";
import { dscrNow, dscrNowLabel, lenderTest, uncovered } from "@/ui/dscrNow";
import { ltv, rateCapCost, capStrikeFor, paydownDue, equityCureNeed, ltvTested } from "@/iface/gen/debt";
import { fundableNow } from "@/iface/gen/credit";
import { demandNow } from "@/iface/gen/demand";
import { leaseholdQuote, landBuybackCost } from "@/iface/gen/leasehold";
import { LEASEHOLD_STEP } from "@/shared/leasehold";
import { buyoutCost } from "@/iface/gen/jv";
import { syndicateView } from "@/iface/gen/syndicate";
import { recapQuote } from "@/iface/gen/recap";
import { isMixedUse, mixLabel, mixOf, uses as usesOf, useSf, dominantUse } from "@/iface/gen/mix";
import { USE_WORD } from "@/shared/mix";
import { ownerAt } from "@/iface/gen/ownership";
import { taxAppealQuote } from "@/iface/gen/tax";
import { afterCost, cover, usd, usdSigned, sf, pct, termLeft, pctSigned } from "@/ui/format";
import { LettingOdds, MinDealSize, LeasingDesk, ResidualRead, LandDesk, AssembleCard } from "@/ui/panels/PropertyDesks";
import { VacantPossession, DisclosedRoll, SaleSection, OffMarketCounter, BlindBidDesk, OfferDesk, BuyButtons } from "@/ui/panels/AcquireDesk";
import { RefiSection, RefiGlance } from "@/ui/panels/RefiDesk";
import { DevelopSection, DevelopGlance, ReuseSection } from "@/ui/panels/DevelopDesk";
import { appraisedLabel, useLabel, occRead, occLabel, goingIn, band, apMid, PropTab, openViewOn, Neighbourhood, Row, ShortBy } from "@/ui/panels/shared";
import { capitalLabel } from "@/iface/gen/firmMind";
import { Gloss } from "@/ui/Glossary";
import { GlanceCard } from "@/ui/panels/GlanceCard";
import "@/ui/cleanup-building.css";
import { BizLink } from "@/ui/BizSheet";
import { RentExposure } from "@/ui/panels/IndustriesView";
import { WhyButton } from "@/ui/WhyChain";
import { capWhy, rentWhy, valueLead, rentLead, taxWhy, landWhy } from "@/ui/whyLinks";
import { useNativeReads } from "@/state/nativeReads";
import { payNow } from "@/ui/kit/scheme";

// Re-exports so Portfolio / Debt / older imports keep a stable path.
export {
  VacantPossession, DisclosedRoll, SaleSection, OffMarketCounter, BlindBidDesk,
  OfferDesk, BuyButtons, GroundLeaseSection, ListSection,
} from "@/ui/panels/AcquireDesk";
export { RefiSection } from "@/ui/panels/RefiDesk";
export { DevelopSection, ReuseSection } from "@/ui/panels/DevelopDesk";

function ParcelPanelShell({ embedded = false, tab, memo = false, onEmpty }: { embedded?: boolean; tab?: PropTab; memo?: boolean; onEmpty?: () => void } = {}) {
  // Closed card: do not subscribe to `game` at all — every LOI/cash write used
  // to rebuild this whole file for a panel that was not on screen.
  const selectedBBL = useStore((s) => s.selectedBBL);
  if (!selectedBBL) return null;
  // Keyed on the deed: a new building is a new card. The card kept the last
  // one's scroll offset, so clicking a second building after reading the foot
  // of the first opened it at "Adjoining lots", and per-building drafts (an
  // offer half typed) could carry across.
  return <ParcelPanelInner key={selectedBBL} embedded={embedded} tab={tab} memo={memo} onEmpty={onEmpty} selectedBBL={selectedBBL} />;
}

function ParcelPanelInner({
  embedded = false, tab, memo = false, onEmpty, selectedBBL,
}: {
  embedded?: boolean; tab?: PropTab; memo?: boolean; selectedBBL: string;
  /** inside the building's page: close the side panel and open "Empty the building" */
  onEmpty?: () => void;
}) {
  useNativeReads();
  const parcels = useStore((s) => s.parcels);
  const adjacency = useStore((s) => s.adjacency);
  const select = useStore((s) => s.select);
  const game = useHeldGame(selectedBBL);
  const { renovate, approach } = useStore.getState();
  // Which parcel has a demolition order waiting for a signature. Keyed by BBL
  // rather than a bare boolean so selecting a different building simply
  // dismisses the question instead of asking it about the wrong address.
  const [razeAsk, setRazeAsk] = useState<string | null>(null);
  const masonry = useMasonry();
  // the desk an offer is written at, on the map card: opened by Make offer
  const [offering, setOffering] = useState(false);
  // SUMMARY UNTIL ASKED. This flipped to the full offering memorandum —
  // seventy-odd rows — once the campaign passed month 12, on the theory that a
  // veteran wants everything. A veteran who does picks Full OM once and the
  // card remembers; everyone else gets a glance card that fits on the screen.
  // The old card's "Full OM" preference still adds its extra rows to the file's
  // Overview for whoever chose it; the card itself is always the glance now.
  const [omFull] = useState(() => {
    try { return localStorage.getItem("bw:om") === "full"; } catch { return false; }
  });

  if (!parcels) return null;
  const rec = resolveRec(parcels, game, selectedBBL);
  if (!rec) return null;
  const dev = game.developments[selectedBBL];
  // AN ASSEMBLED SITE'S NEIGHBOURS ARE THE SITE'S: every lot touching any of
  // its deeds, less the deeds themselves — not the parent lot's old neighbours,
  // which listed the site's own folded lots as "adjoining".
  const neighbors = (() => {
    const deeds = siteDeeds(game, selectedBBL);
    if (deeds.length === 1) return adjacency?.[selectedBBL] ?? [];
    const mine = new Set(deeds);
    return [...new Set(deeds.flatMap((d) => adjacency?.[d] ?? []))].filter((n) => !mine.has(n));
  })();
  const holding = game.holdings[selectedBBL];
  const listing = game.listings.find((l) => l.bbl === selectedBBL);
  const appr = game.approaches[selectedBBL];
  // When a refused owner will take the call again: the door's own clock when
  // the refusal recorded one (approachOwner reads the same two numbers). The
  // panel printed "re-approach from" six months on for a door the news had
  // just said was shut for 18+ months.
  const reopenM = appr ? reopensM(appr) : 0;
  const cond = holding?.condition ?? gradeOf(game, rec);
  // ONE APPRAISAL — the one the header, the lender and the net worth read.
  // This card used to add a "hedonic location premium" on the land slice that
  // no sale, no lender and no mark ever paid, so it disagreed with the page
  // header above it by the premium on every corner, waterfront and high street
  // lot, and the sale desk below priced your listing against it.
  const value = cityAppraisal(game, selectedBBL).v;
  // The property page's header carries the appraisal, NOI, occupancy, size,
  // demand and WALT for every building (UI clean-up, 2026-11), owned or not.
  const dupe = embedded;
  const builtFar = rec.lotArea > 0 ? rec.bldgArea / rec.lotArea : 0;
  // A ground lessee's building stands on your deed — it is not yours to let.
  const isBuilt = rec.class !== "land" && rec.bldgArea > 0 && !holding?.groundLeased;
  const renovating = holding?.renovatingUntilM !== undefined && game.month < (holding.renovatingUntilM ?? 0);
  const commercial = isCommercial(rec);
  const leasedSf = holding && commercial ? holding.tenants.reduce((s2, t) => s2 + t.sf, 0) : 0;
  // which floors each lease sits on, for the rent roll (StackingList does the same)
  // (on a copy of the roll: a screen must never stamp the store, plates.ts blocksRead)
  const rollFloors = holding && commercial ? holding.tenants.map((t) => ({ ...t })) : [];
  if (holding && commercial) assignTenantFloors(rec, rollFloors);
  const d = holding ? dscrNow(rec, game, holding) : null, test = holding ? lenderTest(rec, game, holding) : null;
  const l = holding ? ltv(rec, game, holding, parcels) : null;
  const taxAppeal = holding ? taxAppealQuote(game, parcels, selectedBBL) : null;
  // No tab means the docked card on the map. It used to run every section of
  // the file stacked — 6,000px and four dozen buttons for one owned building,
  // with Summary and Full OM differing by two rows. The card is a glance now:
  // the overview, plus the buy desk when the building is not yours (that is
  // why you clicked it), and a row of doors into the property file's tabs.
  // Full OM brings the whole file back for whoever wants it on the map.
  // THE MAP CARD IS A GLANCE (owner, 2026-11): four numbers, a facts line,
  // at most one alert and the door to the file (GlanceCard); the buy desk stays
  // under it on a building that is not yours. Everything else is the full file.
  const glance = !embedded && tab === undefined;
  // THE MEMO HAS THESE (PropertyOverview.tsx): on a standing building's
  // Overview the facts grid, the neighbourhood and the position are its
  // sections; what stays here is the owner, the land desks and the lots next door.
  const memoed = embedded && memo && isBuilt;
  // Operations shares the Rent roll tab (PropertyPage.tsx): its sections show there too.
  const on = (t: PropTab) => tab === undefined
    ? (t === "deal" && !holding)
    : tab === t || (t === "ops" && tab === "leasing");
  // Land desk: property-page Build tab always; docked card only when the lot
  // can assemble / is land / is already folded — not on every leased tower.
  // Ground-leased lots stay on this desk even after the lessee's frame rises.
  // (owner, Oct 2026: the land desk — the ground lease, assembly — is the
  // property's Overview business, not the Build desk's)
  const showLandDesk = !!holding && on("summary") && (
    tab === "summary"
    || rec.class === "land"
    || !!holding.groundLeased
    || !!holding.groundOffer
    || !!game.merged?.[selectedBBL]
    || siteDeeds(game, selectedBBL).length > 1
    || !!(adjacency && hasOwnedSiteNeighbor(game, adjacency, selectedBBL))
  );

  return (
    <div className={embedded ? "panel-embed" : "panel"} ref={embedded ? masonry : undefined}>
      {!embedded && (
        <div className="panel-head">
          <div>
            <div className="panel-address">{rec.address}
            </div>
            {holding && <OwnerName game={game} bbl={holding.bbl} />}
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
            {/* AVERAGE $/SF, TOP RIGHT (owner, 2026-12-01): the building's average
                rent a foot (in place where the roll is known, else the market's) and
                its value a rentable foot — the property page's own figures (readMemo). */}
            {!isBuilt && rec.lotArea > 0 && (
              <div className="mono" style={{ textAlign: "right", fontSize: "var(--fs-small)", lineHeight: "16px", whiteSpace: "nowrap" }}>
                <div><b>{Math.round(rec.lotArea).toLocaleString()}</b> sf lot</div>
              </div>
            )}
            {isBuilt && (() => {
              const m = readMemo(game, parcels, rec, selectedBBL);
              const rent = m.inPlaceRent ?? m.marketRent;
              return (
                <div className="mono" style={{ textAlign: "right", fontSize: "var(--fs-small)", lineHeight: "16px", whiteSpace: "nowrap" }}>
                  {/* ...and its size, first (owner, 2026-12-02: "the sqftage of any building should be right here") */}
                  <div><b>{Math.round(rec.bldgArea).toLocaleString()}</b> GSF</div>
                  <div><b>${rent.toFixed(2)}</b>/sf {m.inPlaceRent !== null ? "in-place" : "market"} rent</div>
                  {/* PER GROSS SF, the area printed two lines up and the basis of the card's own
                      "Value / sf" (GlanceCard). It divided by rentable here, so one card showed
                      $119/sf and $96/sf for the same value (playtest 2026-12-09). */}
                  <div className="dim">${Math.round((holding ? m.value : apMid(selectedBBL, m.value)) / Math.max(1, rec.bldgArea)).toLocaleString()}/GSF value</div>
                </div>
              );
            })()}
            <button className="panel-close" onClick={() => select(null)} aria-label="Close">×</button>
          </div>
        </div>
      )}

      {on("summary") && <div className="chip-row">
        {!dupe && <span className="chip" style={{ background: CLASS_COLOR[rec.class] }}>{useLabel(rec)}</span>}
        {holding && !dupe && <OwnerName game={game} bbl={holding.bbl} />}
        {holding?.groundLeased && game.groundLeases?.[selectedBBL] && (game.built?.[selectedBBL]?.bldgArea || game.groundLeases[selectedBBL].builtM !== undefined) && (
          <span className="chip">Tenant's building</span>
        )}
        {dev && <span className="chip chip-reno">Under construction</span>}
        {listing && !holding && <span className="chip chip-listed">For sale</span>}
        {listing?.distress && !holding && <span className="chip chip-distress">Motivated seller</span>}
        {holding?.sale && <span className="chip chip-listed">For sale {usd(holding.sale.ask)}</span>}
        {renovating && <span className="chip chip-reno">Renovating</span>}
        {holding?.loan?.sweep && <span className="chip chip-sweep">Cash sweep</span>}
        {game.landmarks?.[selectedBBL] !== undefined && <span className="chip chip-reno">Landmark</span>}
      </div>}

      {glance && (
        <>
          <GlanceCard game={game} parcels={parcels} rec={rec} bbl={selectedBBL} value={value} />
        </>
      )}

      {on("summary") && holding && !dev && <AssembleCard bbl={selectedBBL} />}
      {/* only dirt can be split: on a standing building the card said so and nothing else */}
      {on("summary") && holding && !dev && (() => {
        const read = landRead(rec, game.econ);
        const best = maxBuildable(rec).gsf;
        const room = best > 0 ? Math.max(0, 1 - rec.bldgArea / best) : 0;
        const dirt = rec.class === "land" || !rec.bldgArea;
        const vacant = dirt || room >= 0.25;
        if (!vacant || game.landmarks?.[selectedBBL] !== undefined) return null;
        // ON DIRT the builder's residual only has to exist. ON A BUILT LOT it
        // has to beat the building: a rebuild pencils when the dirt, cleared,
        // is worth more to a builder than what stands on it is worth today —
        // the appraisal per foot of lot. The first cut of this card compared
        // the builder's bid to the HOLDER's bid (a bid for the same dirt) and
        // called a 99%-let corner "Redevelopment pencils" on the strength of
        // $238 against $464, neither of which was the building.
        const standingPsf = dirt ? 0 : value / Math.max(1, rec.lotArea);
        const pencils = read.winner === "builder" && payNow(read) > 0 && (dirt || payNow(read) > standingPsf);
        // THE MAP CARD IS A GLANCE. Most standing buildings in town leave a
        // quarter of their envelope unused, so "Underbuilt · a rebuild does
        // not pencil" headed nearly every owned building's card — a
        // non-action in the slot where the card's first fact belongs. On the
        // docked card it shows when there is something to do (dirt, or a
        // rebuild that pencils); the full read stays on the property file.
        if (tab === undefined && !dirt && !pencils) return null;
        // A STANDING BUILDING IS NOT DIRT. This card headed every owned
        // building that used under three quarters of its envelope "Dirt —
        // nothing pencils today · Holder bid $0/sf wins the auction — wait for
        // rents, or clear the site" — and with tower-legal envelopes on the
        // core that is most of the buildings in town, fully let ones included.
        // The owner saw it on a five-storey office with two tenants. The
        // question on a built lot is a different one: would a rebuild out-earn
        // what stands, and the answer names both bids so the player can read
        // which side is winning and by how much.
        const head = `${pencils ? "Worth" : "Not worth"} ${dirt ? "building" : "rebuilding"}`;
        // On a built lot the three bids are for the DIRT, and on most of the
        // city both the builder's and the holder's are zero — a rebuild does
        // not pencil at today's rents or the next peak's, and the land reads
        // on its location alone. Say that, rather than "$0/sf against $0/sf".
        // WHERE THE BUTTON GOES. The property page shows no Build tab on a
        // standing apartment building with no deed of yours next door (there
        // is nothing to convert it to), so "Open the Build desk" landed on
        // Overview and did nothing. The way to a rebuild there is the
        // Operations tab: empty it and clear the site.
        const buildReachable = rec.class !== "multifamily" || !!holding.groundLeased
          || (adjacency?.[selectedBBL] ?? []).some((n) => !!game.holdings[n]);
        const lotPsf = (x: number) => `$${x.toFixed(0)}/sf`;
        const hint = dirt
          ? (pencils ? `Residual land value ${lotPsf(payNow(read))}.` : `Land value to hold ${lotPsf(read.holder)}.`)
          : `${payNow(read) > 0 ? `Residual land value ${lotPsf(payNow(read))}` : `Land value ${lotPsf(cityAppraisal(game, selectedBBL).land)}`}, as is ${lotPsf(standingPsf)} of land.`;
        return (
          <div className="deal" style={{ marginTop: 0, marginBottom: 12 }}>
            <div className="deal-head">{head}</div>
            <div className="hint">{hint}</div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => (!buildReachable && onEmpty ? onEmpty() : useStore.getState().openProperty(selectedBBL, buildReachable ? "build" : "leasing"))}
            >
              {buildReachable ? "Open Build desk" : "Vacate building"}
            </button>
          </div>
        );
      })()}

      {/* WHO OWNS IT, AND WHAT THEIR ACCOUNTS LOOK LIKE.
          Every deed in this city has an owner and now every one of them has a
          balance sheet you can read. This block used to have three branches: a
          named firm got a doctrine and a link to its books, a named private
          holder got a note and a relationship, and everything else — the dirt,
          and anything the register did not reach — got an ARCHETYPE. "It sits
          in an estate" is a good sentence and it is not an owner: there was
          nobody behind it to look up, nothing they owned elsewhere, and no way
          to find out what they could afford or what they already owed. One
          branch now, because there is one kind of owner. See
          engine/ownership.ts. */}
      {on("summary") && (() => {
        if (holding) return null;
        const o = ownerAt(game, parcels, selectedBBL);
        if (!o) return null;
        if (o.publicOwner) return <div className="hint">{o.note}</div>;
        const others = o.book.filter((b) => b !== selectedBBL);
        return (
          <div className="hint">
            <div style={{ cursor: "pointer" }}
              onClick={() => {
                openViewOn("players", o.operator ? "street" : "owners");
                // a firm's name opens that firm (owner, Oct 2026), not the list
                if (o.operator) useStore.getState().openFirm(o.id);
                else useStore.getState().setPage("players");
              }}>
              Owner <strong>{o.name}</strong>
              <span className="dim">, {o.operator && o.capital ? capitalLabel(o.capital) : o.kind}</span>
              {o.book.length > 1 && <span>, {o.book.length} properties</span>}
              {o.failedM !== undefined ? ", in receivership" : o.stressed ? ", distressed" : ""}
            </div>
            {/* THE THREE NUMBERS THAT DECIDE HOW THE CONVERSATION GOES: what
                they are worth, how much of it is the bank's, and whether the
                book pays for itself. An owner whose cash flow is negative is
                an owner with a reason to talk, and that was invisible on nine
                buildings in ten. */}
            <div className="dim mono" style={{ marginTop: 4 }}>
              {usd(o.sheet.assets)} assets,{" "}
              {o.sheet.debt > 0 ? `${usd(o.sheet.debt)} debt, ${(o.sheet.ltv * 100).toFixed(0)}% LTV` : "no debt"},{" "}
              <span className={o.income.net < 0 ? "neg" : ""}>{usd(o.income.net)}/yr after debt service</span>
            </div>
            <div style={{ marginTop: 4 }} className={o.cold ? "neg" : o.rel.deals > 0 ? "" : "dim"}>
              {o.standing}
            </div>
            {others.length > 0 && (
              <div className="dim" style={{ marginTop: 4 }}>
                Also owns{" "}
                {others.slice(0, 4).map((b, i) => (
                  <span key={b}>
                    {i > 0 && ", "}
                    <a className="lnk" onClick={(e) => { e.stopPropagation(); useStore.getState().focus(b, true); }}>
                      {parcels[b]?.address ?? b}
                    </a>
                  </span>
                ))}
                {others.length > 4 ? `, ${others.length - 4} more` : ""}
              </div>
            )}
          </div>
        );
      })()}

      {/* ONE FACT, ONE PLACE. Inside the property file (embedded, on your own
          building) the stat tiles and the header grid already print the
          appraisal, occupancy, NOI, gross area and demand; this grid
          printed each of them a second time underneath. `dupe` drops them
          there and only there — the map card has no tiles. */}
      {on("summary") && !memoed && <div className="grid">
        {!dupe && <Row k={appraisedLabel(game, selectedBBL)} v={band(selectedBBL, value)} strong
          why={isBuilt ? <WhyButton id={capWhy(game, dominantUse(rec))} lead={valueLead(game, dominantUse(rec), value, goingIn(game, selectedBBL, value).noi)} /> : undefined} />}
        {(() => {
          const prem = rec.locPremium ?? 1;
          const tags: string[] = [];
          if (rec.corner) tags.push("Corner");
          if ((rec.shoreM ?? 9999) < 300) tags.push("Waterfront");
          if ((rec.corridorM ?? 9999) < 90) tags.push("Retail corridor");
          if (tags.length === 0 && prem <= 1.001) return null;
          const bump = ((prem - 1) * 100).toFixed(0);
          return (
            <Row
              k="Location"
              v={tags.length
                ? `${tags.join(", ")}${prem > 1.001 ? `, land +${bump}%` : ""}`
                : `Land +${bump}%`}
              strong={prem > 1.08}
            />
          );
        })()}
        {/* ONE LINE PER MARKET, because a building with shops under offices is
            in two of them and the average of the two is a rent nobody signs.
            The blend is the right number for an appraisal and the wrong one
            for a lease — see managedRentPsfYr — and this row was the blend
            with "market rent" written next to it, which is where the sense
            that shops lease miles under the market came from: they were being
            compared against a number that was mostly office. */}
        {/* WHAT YOUR BUILDING ACTUALLY GETS, above what the market would pay.
            Per market, like the rows below it: the area-weighted contract rent
            of the tenants in that part of the building — or, for flats, which
            carry no named leases, what the occupied flats collect (the same
            number the Portfolio book's rent column shows). Compared against
            that market's own rent, so a shop roll is never marked against an
            office number. */}
        {isBuilt && holding && (() => {
          // EVERY USE, FLATS INCLUDED. This read `leasableUses`, which is the
          // uses with named commercial leases and leaves flats out by design,
          // so the flats branch below never ran: a 30-storey apartment tower
          // with one empty shop said "no tenants" over 114 let flats.
          const legs = usesOf(rec);
          const inPlace = (u: BuiltClass): number | null => {
            if (u === "multifamily") {
              // The roll the flats hold (Holding.resRentPsf), at market until one is written.
              return (holding.occ ?? 0) > 0 ? flatsRollPsf(rec, game.econ, holding) : null;
            }
            const ts = holding.tenants.filter((t) => (t.use ?? rec.class) === u);
            const sfLet = ts.reduce((a, t) => a + t.sf, 0);
            if (sfLet > 0) return ts.reduce((a, t) => a + t.rentPsf * t.sf, 0) / sfLet;
            return null;
          };
          const rows = legs.map((u) => ({ u, ip: inPlace(u), mkt: legs.length <= 1 ? marketRentPsfYr(rec, game.econ, cond, holding?.condIdx) : useRentPsfYr(rec, game.econ, cond, u, holding?.condIdx) }));
          if (!rows.some((r) => r.ip !== null)) return <Row k="In-place rent" v="None" />;
          return (
            <>
              {rows.map(({ u, ip, mkt }) => {
                const k = legs.length <= 1 ? "In-place rent" : `In-place rent, ${CLASS_LABEL[u] ?? u}`;
                if (ip === null) return <Row key={u} k={k} v="None" />;
                const d = mkt > 0 ? (ip / mkt - 1) * 100 : 0;
                return (
                  <Row key={u} k={k}
                    v={`$${ip.toFixed(0)}/sf, ${Math.abs(d) < 0.5 ? "at" : `${Math.abs(d).toFixed(0)}% ${d > 0 ? "above" : "below"}`} market`}
                    strong={Math.abs(d) >= 10} />
                );
              })}
            </>
          );
        })()}
        {isBuilt && (() => {
          const legs = usesOf(rec);
          if (legs.length <= 1) {
            return <Row k="Market rent" v={"$" + marketRentPsfYr(rec, game.econ, cond, holding?.condIdx).toFixed(0) + "/sf"}
              why={<WhyButton id={rentWhy(game, dominantUse(rec))} lead={rentLead(game, dominantUse(rec), marketRentPsfYr(rec, game.econ, cond, holding?.condIdx))} />} />;
          }
          return (
            <>
              {legs.map((u) => (
                <Row
                  key={u}
                  k={`Market rent, ${CLASS_LABEL[u] ?? u}`}
                  v={"$" + useRentPsfYr(rec, game.econ, cond, u, holding?.condIdx).toFixed(0) + "/sf"}
                  why={<WhyButton id={rentWhy(game, u)} lead={rentLead(game, u, useRentPsfYr(rec, game.econ, cond, u, holding?.condIdx))} />}
                />
              ))}
              <Row k="Market rent, blended" v={"$" + marketRentPsfYr(rec, game.econ, cond, holding?.condIdx).toFixed(0) + "/sf"} />
            </>
          );
        })()}
        {/* DISCLOSED, not estimated, whenever the seller has shown a roll. The
            label drops "(mkt)" with it, because it is no longer an opinion. */}
        {isBuilt && !holding && !dupe && (() => {
          const ip = goingIn(game, selectedBBL, value);
          // ONE BASIS WITH THE HEADER. The property page's strip reads let
          // over LETTABLE feet ("fully let · 1,209 sf unlettable"); this row
          // read let over rentable and printed 82% under it for the same
          // building. A disclosed roll gets the same read the strip does.
          const r = ip.h ? occRead(rec, ip.h) : null;
          return <Row k={ip.disclosed ? "Occupancy" : "Occupancy, est."}
            v={r ? occLabel(r) : (ip.occ * 100).toFixed(0) + "%"}
            warn={ip.disclosed && (r ? r.lettableOcc : ip.occ) < 0.75} />;
        })()}
        {/* HOW BIG IT IS — two quantities, because they are two facts.
            #116 put a "Leasable area" row on `bldgArea` and refused a private
            haircut: income was still struck on gross. Income now reads
            `rentableSf`. Quoting gross as leasable would be the lie that row
            was written to prevent. The owned-building remainder (demises too
            small to let) is still a real deduction, on rentable feet. */}
        {isBuilt && rec.bldgArea > 0 && !dupe && (
          <Row
            k="GSF"
            v={sf(rec.bldgArea) + `, ${rec.floors} floor${rec.floors === 1 ? "" : "s"}, built ${rec.yearBuilt}`}
          />
        )}
        {isBuilt && rec.bldgArea > 0 && (() => {
          const letSf = Math.round(rentableSf(rec));
          const rem = holding ? unlettableRemainderSf(rec, holding) : 0;
          const ratio = rec.net ?? rentableRatio(plateOf(rec), rec.floors);
          return (
            <Row
              k="RSF"
              v={rem > 0 ? `${sf(letSf - rem)} leasable of ${sf(letSf)}` : `${sf(letSf)}, ${(ratio * 100).toFixed(0)}% of GSF`}
            />
          );
        })()}
        {isBuilt && !holding && (() => {
          const stacks = stacksOf(rec);
          if (stacks.length) {
            return (
              <Row
                k="Floors"
                v={stacks.map((p) => `${p.floors} ${USE_WORD[p.use]} at ${sf(Math.round(p.plateSf))}`).join(", ")}
              />
            );
          }
          return isMixedUse(rec)
            ? <Row k="Units" v={usesOf(rec).map((u) => `${Math.max(1, Math.round(useSf(rec, u) / suiteSf(rec)))} ${USE_WORD[u]}`).join(", ")} />
            : <Row k="Units" v={`${unitCount(rec)} at ${sf(Math.round(suiteSf(rec)))}`} />;
        })()}
        {/* The leasing read, and it names the loss factor rather than burying it
            in a percentage. The appraisal's number — feet let over feet built —
            is still what the value and the buyer's quote above are struck on;
            see occRead for why those are two questions and not two answers. */}
        {holding && isBuilt && !dupe && (() => {
          const or = occRead(rec, holding);
          return <Row k="Occupancy" v={occLabel(or)} />;
        })()}
        {holding && isBuilt && unitStatus(rec, holding, game.month).byUse.map((u) => u.use !== "multifamily" ? (() => {
          // OFFICES AND SHOPS LET BY THE FOOT, NOT BY THE SUITE (owner, Oct
          // 2026). Tenants take whatever size they need, so the row reads feet
          // let of feet rentable and how many tenants hold them.
          const ts = holding.tenants.filter((t) => (t.use ?? dominantUse(rec)) === u.use);
          const let_ = ts.reduce((a, t) => a + t.sf, 0);
          const all = Math.round(useRentableSf(rec, u.use));
          return (
            <Row
              key={u.use}
              k={`${USE_WORD[u.use][0].toUpperCase()}${USE_WORD[u.use].slice(1)} leased`}
              v={`${sf(Math.round(let_))} of ${sf(all)}, ${ts.length} tenant${ts.length === 1 ? "" : "s"}`}
              bad={let_ < all * 0.6}
            />
          );
        })() : (
          <Row
            key={u.use}
            k="Apartments leased"
            /* Flats quote the average of the leg, not the demise: the leg is
               divided into a whole number of apartments and they occupy all of
               it, so a 1,412 sf residential leg is two flats of 706 and saying
               "900 each" describes 1,800 feet the building does not have.
               Commercial keeps the demise, because there the remnant under the
               floor genuinely is not a suite — see minLettableSf. */
            v={`${u.leased} of ${u.total}, avg ${sf(u.use === "multifamily" ? avgUnitSf(rec) : u.sfPer)}`}
            bad={u.leased < u.total * 0.6}
          />
        ))}
        {holding && isBuilt && commercial && holding.tenants.length > 0 && !dupe && (
          <Row
            k="Rent roll"
            v={`${holding.tenants.length} lease${holding.tenants.length === 1 ? "" : "s"}, ${sf(holding.tenants.reduce((a, t) => a + t.sf, 0))}`}
          />
        )}
        {holding && isBuilt && commercial && !dupe && (
          <Row k={<Gloss term="WALT" />} v={walt(holding, game.month).toFixed(1) + " yr"} />
        )}
        {/* One building must not quote two different NOIs on one panel. In
            place off the roll — yours, or the one the seller disclosed — and
            struck against the appraisal, which is the only price on offer
            until somebody names one. The stabilised line sits beside it,
            labelled, because the gap between them is the deal. */}
        {isBuilt && (() => {
          const ip = goingIn(game, selectedBBL, value);
          const stab = proFormaNOIYr(rec, game.econ, ip.h?.condition ?? cond, value);
          const os = holding && omFull ? operatingStatement(rec, game.econ, holding, game.month) : null;
          const abate = holding && omFull ? remainingAbatement(holding, game.month) : 0;
          return (
            <>
              {!dupe && <Row
                k={<><Gloss term="NOI" />{ip.disclosed ? "" : ", est."}</>}
                v={usd(ip.noi)}
              />}
              {os && os.freeRent > 0 && (
                <Row
                  k="Rent after free rent"
                  v={`${usd(os.baseRent + os.freeRent)}/yr, ${usd(os.freeRent)} free now`}
                />
              )}
              {abate > 0 && <Row k="Free rent remaining" v={usd(-abate)} bad />}
              {omFull && ip.disclosed && stab > ip.noi * 1.02 && (
                <Row k="Stabilized NOI" v={usd(stab)} />
              )}
            </>
          );
        })()}
        {omFull && holding && isBuilt && <Row k="Real estate taxes" v={usd(propertyTaxYr(rec, holding)) + (commercial ? ", your share" : "")}
          why={<WhyButton id={taxWhy(game)} lead={`Real estate taxes ${usd(propertyTaxYr(rec, holding))}/yr, ${((game.econ.gov?.policy.propRate ?? 0) * 100).toFixed(2)}% of assessed value`} />} />}
        {omFull && <Row k="Lot area" v={sf(rec.lotArea)} />}
        {omFull && isBuilt && isMixedUse(rec) && <Row k="Uses" v={mixLabel(rec)} />}
        {!dupe && <Row k="FAR" v={builtFar.toFixed(1)} />}
        {!dupe && <Row k="Demand" v={`${Math.round(demandNow(game, rec))}/100`} />}
      </div>}

      {/* the builder's read on vacant dirt, owned or not — see ResidualRead */}
      {on("summary") && rec.class === "land" && rec.bldgArea === 0 && !dev && <ResidualRead bbl={selectedBBL} />}

      {/* SOMEBODY ELSE'S CRANE. A job on this site that is not yours — named or
          anonymous — is the most important thing on the parcel, because it is
          the space that will be competing with yours the year it opens. */}
      {on("summary") && !dev && (() => {
        const j = (game.cityJobs ?? []).find((x) => x.bbl === selectedBBL);
        if (!j) return null;
        const firm = game.rivals?.find((r) => r.id === j.firmId);
        const bld = !firm && j.builderId ? (game.builders ?? []).find((b) => b.id === j.builderId) : undefined;
        const pct = jobBuilt(j, game.month) * 100;
        const trouble = jobTrouble(game, j);
        return (
          <div className="deal">
            <div className="deal-head">
              {trouble ? `Construction: ${trouble.label.toLowerCase()}` : j.orphaned ? "Construction stopped" : `Under construction${firm ?? bld ? `, ${(firm ?? bld)!.name}` : ""}`}
            </div>
            {trouble && <div className="hint bad" role="status">{trouble.why}</div>}
            <div className="grid">
              <Row k="Project" v={`${sf(j.sf)} ${j.use}, ${j.floors} floors`} strong />
              <Row k="Progress" v={`${pct.toFixed(0)}%`} />
              <Row k={j.orphaned ? "Status" : "Delivers"}
                v={j.orphaned ? "Developer failed" : monthLabel(j.deliverM)}
                bad={j.orphaned} />
              {j.firmId && !j.orphaned && j.cost !== undefined && <Row k="Budget" v={usd(j.cost)} />}
              {bld && <Row k="Developer" v={`${bld.founder}, since ${monthLabel(bld.bornM)}, ${bld.delivered} delivered`
                + (bld.handedBack ? `, ${bld.handedBack} handed to lender` : bld.underwater ? `, ${bld.underwater} below cost` : "")}
                bad={bld.handedBack > 0} />}
              {j.merchant?.lender && !j.firmId && <Row k="Construction loan" v={`${j.merchant.lender}, ${Math.round(100 * j.merchant.loan / Math.max(1, j.merchant.basis))}% LTC`} />}
            </div>
            {j.orphaned && (
              <div className="hint">Buyer funds completion.</div>
            )}
          </div>
        );
      })()}

      {on("summary") && !memoed && <Neighbourhood bbl={rec.bbl} block={rec.block} />}

      {on("summary") && holding?.groundLeased && game.groundLeases?.[selectedBBL] && (() => {
        const gl = game.groundLeases[selectedBBL]!;
        const built = game.built?.[selectedBBL];
        const job = (game.cityJobs ?? []).find((j) => j.bbl === selectedBBL && j.groundLease);
        if (!built?.bldgArea && !job && gl.builtM === undefined) return null;
        return (
          <div className="deal">
            <div className="deal-head">Ground tenant's building</div>
            <div className="grid">
              <Row k="Tenant" v={gl.tenant} />
              {job && !gl.builtM && (
                <Row k="Under construction" v={`${job.floors} floors, ${job.use}, ${sf(job.sf)}, delivers ${monthLabel(job.deliverM)}`} strong />
              )}
              {(built?.bldgArea || gl.builtM !== undefined) && (
                <>
                  <Row k="Building" v={`${gl.floors ?? built?.floors ?? "?"} floors, ${useLabel(rec)}, ${sf(built?.bldgArea ?? gl.sf ?? 0)}`} strong />
                  {gl.builtM !== undefined && <Row k="Opened" v={monthLabel(gl.builtM)} />}
                </>
              )}
              <Row k="Ground rent, NNN" v={`${usd(gl.rentYr)}/yr`} />
              <Row k="Expires" v={monthLabel(gl.endM)} />
            </div>
          </div>
        );
      })()}

      {on("leasing") && holding && commercial && (
        <StackingList rec={rec} holding={holding} game={game} vacantOnly />
      )}
      {on("leasing") && holding && commercial && holding.tenants.length > 0 && (
        <div className="deal">
          <div className="deal-head">Rent roll, {sf(leasedSf)} of {sf(Math.round(usesOf(rec).filter((u) => u !== "multifamily").reduce((a, u) => a + useRentableSf(rec, u), 0)))} commercial</div>
          <RentExposure holding={holding} />
          <div className="roll">
            {/* Grouped by market, because that is how it is managed. The shops
                at grade renew against retail comps and the floors above against
                office comps; one undifferentiated list hid which half of the
                building was in trouble. */}
            {usesOf(rec).filter((u) => u !== "multifamily").flatMap((u) => {
              const inUse = holding.tenants.map((t, i) => ({ t, i })).filter((x) => (x.t.use ?? rec.class) === u);
              if (!inUse.length && useSf(rec, u) < 400) return [];
              return [
                <div key={`h-${u}`} className="roll-row roll-group">
                  <span className="roll-name">{USE_WORD[u]}, {sf(Math.round(useRentableSf(rec, u)))}</span>
                  {/* The market for THIS corner, not the citywide index — a shop
                      on a prime block does not rent at the city average, and
                      quoting one beside the other made every in-place rent look
                      like a windfall. */}
                  <span className="roll-meta mono">${useRentPsfYr(rec, game.econ, holding.condition, u, holding.condIdx).toFixed(0)}/sf market</span>
                </div>,
                ...inUse.map(({ t, i }) => {
                  const near = t.endM - game.month <= 24;
                  const notice = t.nonRenewM !== undefined || t.leavingFor;
                  const ri = near && !notice ? renewalIntent(game, rec, holding, t, parcels) : null;
                  // HEADROOM, MEASURED. "growing" was a bare word; the row now
                  // says the numbers the desk acts on. "No room" is the SAME
                  // gate the engine's expansion letter tests (leasing.ts
                  // tickLeasing): room = vacant − what supportableOcc says
                  // this address cannot fill, and a letter only arrives when
                  // room clears the smallest lettable suite. The first cut
                  // asked a different question (full shortfall vacant) and
                  // called moves the engine was still going to letter.
                  const staff = suiteFit(t);
                  const outgrown = staff > 1.30;
                  const shrinking = staff < 0.78;
                  const expRoom = Math.max(0,
                    useVacantSf(rec, holding, u, game.month)
                    - (1 - supportableOcc(game.econ, rec, u)) * useSf(rec, u));
                  const noRoom = outgrown && expRoom < minLettableSf(rec, u);
                  // TENURE ON THE ROW. The roll knows exactly how long every
                  // tenant has been here and never said so — and "since 2004"
                  // is what turns a row into a relationship.
                  const yrsIn = Math.floor((game.month - t.startM) / 12);
                  const strained = t.strainedM !== undefined && game.month - t.strainedM < 24;
                  return (
                  <div key={i} className="roll-row">
                    <span className="roll-name"><BizLink t={t} /> <span className="roll-credit mono">{CREDIT_LABEL[t.credit]}</span>
                      {yrsIn >= 5 && <span className="dim">, since {START_YEAR + Math.floor(t.startM / 12)}</span>}
                    </span>
                    <span className="roll-meta mono">
                      {(({ floorLo: lo, floorHi: hi }) => lo != null && hi != null && <>{lo === hi ? `Floor ${lo}` : `Floors ${lo} to ${hi}`}, </>)(rollFloors[i] ?? t)}
                      {sf(t.sf)}, ${t.rentPsf.toFixed(0)}/sf{recoveryOf(t) === "nnn" ? " NNN" : ""}, exp. {monthLabel(t.endM)}, {termLeft(t.endM, game.month)}
                      {outgrown && <>, <span className={noRoom ? "warn" : ""}>needs {staff.toFixed(1)}x its space{noRoom ? ", no room here" : ""}</span></>}
                      {shrinking && <>, uses {(staff * 100).toFixed(0)}% of its space</>}
                      {strained && <>, <span className="warn">credit strained</span></>}
                      {ri && <>, <span className={ri.p < 0.5 ? "warn" : ""}>{Math.round(ri.p * 100)}% renewal odds</span>, {ri.why[0]}</>}
                      {notice && <>, <span className="warn">not renewing</span>, {t.leavingFor ?? t.nonRenewWhy ?? "notice given"}</>}
                    </span>
                  </div>
                  );
                }),
              ];
            })}
            {(mixOf(rec).multifamily ?? 0) > 0 && (
              <div className="roll-row roll-group">
                <span className="roll-name">apartments, {sf(Math.round(useSf(rec, "multifamily")))}</span>
                <span className="roll-meta mono">
                  {((holding.occ ?? 0) * 100).toFixed(0)}% leased, ${useRentPsfYr(rec, game.econ, holding.condition, "multifamily", holding.condIdx).toFixed(0)}/sf market
                </span>
              </div>
            )}
            {notReadySf(holding, game.month) > 0 && (
              <div className="roll-row roll-vacant">
                <span className="roll-name">Make-ready</span>
                <span className="roll-meta mono">
                  {sf(notReadySf(holding, game.month))}, available {monthLabel(Math.max(...(holding.makeReady ?? []).map((m) => m.readyM)))}
                </span>
              </div>
            )}
            {/* VACANT, AND THE PART OF IT THAT IS NOT SPACE. A leg whose whole
                leftover is under the demise floor cannot be shown to anybody —
                the tour gate and the lettable floor both refuse it — so listing it as
                vacant sends the owner chasing a percentage no letter can fill.
                Same feet the engine offers a sitting neighbour as a must-take. */}
            {(() => {
              const vac = vacantSf(rec, holding) - notReadySf(holding, game.month);
              const dead = unlettableRemainderSf(rec, holding);
              const live = Math.max(0, vac - dead);
              return (
                <>
                  {live > 500 && (
                    <div className="roll-row roll-vacant">
                      <span className="roll-name">Vacant</span>
                      <span className="roll-meta mono">{sf(live)}</span>
                    </div>
                  )}
                  {dead > 0 && (
                    <div className="roll-row roll-vacant">
                      <span className="roll-name">Unleasable remnant</span>
                      <span className="roll-meta mono">
                        {sf(dead)}, adjoining tenant only
                      </span>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      )}

      {on("leasing") && holding && isBuilt && !renovating && <LettingOdds bbl={selectedBBL} />}
      {on("leasing") && holding && isBuilt && !renovating && <MinDealSize bbl={selectedBBL} />}

      {/* THE MONTHLY STATEMENT. Every income number on this panel was an
          annual headline, and the arithmetic between the rent and the cheque
          was nowhere: scheduled rent plus recoveries is revenue, less the
          expense stack is NOI, less the mortgage is what actually lands in
          the account each month. Built from the same lines the appraisal
          runs (operatingStatement), divided by twelve, so this block and the
          NOI quoted above can never disagree on one building. */}
      {on("money") && holding && holding.groundLeased && game.groundLeases?.[selectedBBL] && (() => {
        const gl = game.groundLeases[selectedBBL]!;
        const pmt = holding.loan?.monthlyPmt ?? 0;
        const noiMo = gl.rentYr / 12;
        const cfMo = noiMo - pmt;
        return (
          <div className="deal">
            <div className="deal-head">Monthly cash flow</div>
            <div className="grid">
              <Row k="Ground rent, NNN" v={usd(Math.round(noiMo))} strong />
              {pmt > 0 && <Row k="Debt service" v={usd(-Math.round(pmt))} />}
              <Row k="Cash flow" v={usd(Math.round(cfMo))} strong bad={cfMo < 0} />
            </div>
          </div>
        );
      })()}

      {on("money") && holding && isBuilt && !renovating && (() => {
        const os = operatingStatement(rec, game.econ, holding, game.month);
        const apt = rec.class === "multifamily";
        const pmt = holding.loan?.monthlyPmt ?? 0;
        const cfMo = os.noi / 12 - pmt;
        const mo = (n: number) => usd(Math.round(n / 12));
        return (
          <div className="deal">
            <div className="deal-head">Monthly cash flow</div>
            <div className="grid">
              <Row k="Base rent" v={mo(os.baseRent + os.freeRent)} />
              {os.freeRent > 0 && <Row k="Free rent" v={"−" + mo(os.freeRent)} bad />}
              {!apt && <Row k="Recoveries" v={mo(os.recoveredOpex + os.recoveredTax)} />}
              <Row k="EGI" v={mo(os.egi)} strong />
              <Row k="OpEx" v={"−" + mo(os.opex)} />
              {/* TWO LINES, NOT ONE. Apartments used to show a single 7% line
                  doing two jobs. The fee goes to whoever runs the building;
                  the reserve is capital for carpets, appliances and roofs.
                  Different money, different people, different reasons. */}
              <Row k="Management fee" v={"−" + mo(os.mgmt)} />
              {apt && os.reserve !== undefined && (
                <Row k="Reserves" v={"−" + mo(os.reserve)} />
              )}
              <Row k="Real estate taxes" v={"−" + mo(os.tax)} />
              {(os.groundRent ?? 0) > 0 && <Row k={`Ground rent${holding.groundRentOut ? `, ${holding.groundRentOut.holder}` : ""}`} v={"−" + mo(os.groundRent)} />}
              <Row k="NOI" v={mo(os.noi)} strong bad={os.noi < 0} />
              {pmt > 0 && <Row k="Debt service" v={usd(-Math.round(pmt))} />}
              <Row k="Cash flow" v={usd(Math.round(cfMo))} strong bad={cfMo < 0} />
            </div>
          </div>
        );
      })()}

      {on("money") && holding?.loan && (
        <div className="deal">
          <div className="deal-head">Debt</div>
          <div className="grid">
            <Row k="Balance" v={usd(holding.loan.balance)} strong />
            <Row k="Rate" v={pct(holding.loan.ratePct) + ((holding.loan.floating ?? holding.loan.product === "float") ? " floating" : " fixed")} />
            {holding.loan.holder && <Row k="Lender" v={holding.loan.holder} />}
            {game.month < holding.loan.ioUntilM && <Row k={<Gloss term="IO" />} v={holding.loan.ioUntilM >= holding.loan.maturityM ? "To maturity" : "to " + monthLabel(holding.loan.ioUntilM)} />}
            <Row k="Debt service" v={usd(holding.loan.monthlyPmt * 12) + "/yr"} strong />
            {(holding.loan.leaseUpRoom ?? 0) > 0 && !holding.fundOwned && (
              <Row
                k="Leasing reserve"
                v={usd(holding.loan.leaseUpRoom!) + " left for TI, LC and debt service"}
              />
            )}
            <Row k="Matures" v={monthLabel(holding.loan.maturityM)} />
            {holding.mezz && holding.mezz.balance > 0 && (
              <Row
                k="Mezzanine"
                v={`${usd(holding.mezz.balance)} at ${pct(holding.mezz.ratePct)}, ${holding.mezz.holder ?? "Cordage"}, matures ${monthLabel(holding.mezz.maturityM)}`}
                bad
              />
            )}
            {d !== null && <Row k={dscrNowLabel(holding)} v={cover(d, "x")} bad={uncovered(d)} />}
            {d !== null && <Row k={test?.label ?? "Lender's test"} v={test ? `${test.words}, ${test.when}` : "No DSCR covenant"} bad={!!test?.failing} />}
            {l !== null && (ltvTested(holding.loan)
              ? <Row k="LTV" v={(l * 100).toFixed(0) + "%, max " + (holding.loan.maxLTV * 100).toFixed(0) + "%"} bad={l > holding.loan.maxLTV} />
              : <Row k="LTV" v={(l * 100).toFixed(0) + "%, not tested"} />)}
            {holding.loan.cap && <Row k="Rate cap" v={`SOFR at ${holding.loan.cap.strike.toFixed(2)}%, to ${monthLabel(holding.loan.cap.expiresM)}`} />}
          </div>
          <div className="btn-row">
            {(() => {
              const due = paydownDue(game, selectedBBL, Math.round(holding.loan.balance));
              const facPledged = !!game.facility?.bbls?.includes(selectedBBL);
              // A JV partner has consent over the debt (vehicles.ts): the button says so rather than erroring.
              const jvBlock = consentFor(game, holding, "debt");
              const canPay = !facPledged && !jvBlock && fundableNow(game, parcels) >= due.due;
              return (
                <button
                  className="btn btn-buy"
                  disabled={!canPay}
                  onClick={() => useStore.getState().payOffLoan(selectedBBL)}
                >
                  Pay off {usd(due.due)}
                </button>
              );
            })()}
            {(() => {
              const due = paydownDue(game, selectedBBL, Math.round(holding.loan.balance));
              const no = game.facility?.bbls?.includes(selectedBBL) ? "Release it from the portfolio facility first." : consentFor(game, holding, "debt");
              if (no) return <span className="hint">{no}</span>;
              return <>
                {due.penalty > 0 && <span className="hint">Incl. {usd(due.penalty)} {chargeWords(due.penalty, due.file)}</span>}
                <ShortBy need={due.due} have={fundableNow(game, parcels)} />
              </>;
            })()}
            {(holding.loan.floating ?? holding.loan.product === "float") && !holding.loan.cap && (
              <button
                className="btn"
                onClick={() => useStore.getState().rateCap(selectedBBL)}
              >
                Buy 3 yr rate cap at {capStrikeFor(game, holding.loan).toFixed(2)}%, {usd(rateCapCost(holding.loan))}
              </button>
            )}
          </div>
          {!game.facility?.bbls?.includes(selectedBBL) && holding.loan.balance > 1000 && (
            <PaydownRow bbl={selectedBBL} />
          )}
          {/* The docked card gets the answer and a door; the desk itself —
              four lenders, a dial and a before/after sheet — is a room's
              worth of reading and opens as one. */}
          {tab === undefined && <RefiGlance bbl={selectedBBL} />}
        </div>
      )}
      {/* The full refinance desk is its own full-width section on the page,
          not the tail of the Debt column — tucked inside Debt it made one
          column 1,400px tall beside a 270px cash statement. */}
      {on("money") && holding?.loan && tab !== undefined && (
        <div className="deal deal-wide"><RefiSection bbl={selectedBBL} /></div>
      )}
      {/* A DEED YOU OWN FREE AND CLEAR CAN BE BORROWED AGAINST (owner,
          2026-12-01: "make it so you can take out a loan on vacant land you
          own free and clear"). The desk opened only on a deed that already had
          a loan, so dirt and paid-off buildings had no door to the lenders —
          the land desk's quote (half the value, short, recourse) was there and
          unreachable. */}
      {on("money") && holding && !holding.loan && !holding.groundLeased && !game.developments?.[selectedBBL] && (
        <div className="deal deal-wide">
          <div className="deal-head">New loan</div>
          <RefiSection bbl={selectedBBL} />
        </div>
      )}

      {/* ON THE MAP CARD THE DESK OPENS ON "MAKE OFFER": it is three times the card, over what the card is for. Talks, a
          contract and a job the buyer must fund show at once. */}
      {on("deal") && listing && !holding && (!glance || offering || !!game.talks?.[selectedBBL] || !!listing.halfBuilt) && (() => {
        const t0 = game.talks?.[selectedBBL];
        const contract = t0?.agreed ? t0 : null;
        return (
          <div className="deal" data-buy-desk>
            <div className="deal-head">{contract ? "Under contract" : "For sale"}</div>
            <div className="grid">
              {contract
                ? <Row k="Agreed price" v={usd(contract.agreedPrice ?? contract.theirPrice)} strong />
                : <>
                    {/* the cap at ask rides on the ask; the offer desk below
                        prints NOI, going-in and stabilised at YOUR price */}
                    {!glance && <Row k="Asking" v={(() => {
                      const ip = isBuilt ? goingIn(game, selectedBBL, listing.ask) : null;
                      return ip && ip.noi > 0 ? `${usd(listing.ask)}, ${((ip.noi / Math.max(1, listing.ask)) * 100).toFixed(2)}% going-in cap` : usd(listing.ask);
                    })()} strong />}
                    {listing.loanBasis !== undefined && listing.loanBasis > 0 && (
                      <Row k="Debt owed to seller" v={usd(listing.loanBasis)} />
                    )}
                  </>}
              {contract && <Row k="Close by" v={monthLabel((contract.closeByM ?? game.month + 3) - 1)} bad />}
              {contract && <Row k="Deposit at risk" v={usd(contract.deposit ?? 0)} />}
              {/* THE NUMBERS YOU BID ON ARE THE NUMBERS YOU CLOSE ON. Priced
                  off the disclosed rent roll where there is one, so the cap
                  rate on this card is the cap rate you actually buy at rather
                  than the one a building of this type ought to trade at. */}
              {isBuilt && !(glance && !contract) && (() => {
                const px = contract?.agreedPrice ?? listing.ask;
                const ip = goingIn(game, selectedBBL, px);
                const stab = proFormaNOIYr(rec, game.econ, ip.h?.condition ?? cond, px);
                return (
                  <>
                    {contract && <>
                    <Row k={ip.disclosed ? "NOI" : "NOI, est."} v={usd(ip.noi)} bad={ip.noi < 0} />
                    <Row
                      k="Going-in cap"
                      v={ip.noi > 0 ? ((ip.noi / Math.max(1, px)) * 100).toFixed(2) + "%" : "None"}
                      strong={ip.noi > 0}
                      bad={ip.noi <= 0}
                    />
                    {/* The seller's other number, and it is labelled as the
                        forecast it is. What you buy is the line above. */}
                    <Row k="Stabilized NOI" v={`${usd(stab)}, ${((stab / Math.max(1, px)) * 100).toFixed(2)}% cap`} />
                    </>}
                    {(() => {
                      const r = ip.h ? occRead(rec, ip.h) : null;
                      return (
                        <Row
                          k={ip.disclosed ? "Occupancy" : "Occupancy, est."}
                          v={r ? occLabel(r) : (ip.occ * 100).toFixed(0) + "%"}
                        />
                      );
                    })()}
                    {ip.h && <Row k="Leases" v={String(ip.h.tenants.length)} />}
                  </>
                );
              })()}
              {!isBuilt && <Row k="Price/sf land" v={"$" + ((contract?.agreedPrice ?? listing.ask) / rec.lotArea).toFixed(0)} />}
              {listing.halfBuilt && (() => {
                // A RECEIVER'S SITE WITH A FRAME ON IT IS A JOB, NOT A LOT: the
                // buyer takes the construction on at the closing, and the
                // purchase is refused unless the rest can be funded.
                const hb = listing.halfBuilt;
                const need = takeoverEquityNeed(game, parcels, selectedBBL, hb);
                return (
                  <Row k="Unfinished"
                    v={`${hb.floors}-floor ${hb.use}, ${Math.round(hb.progress * 100)}% complete. ${usd(need)} equity to finish, required to close`}
                    bad strong />
                );
              })()}
            </div>
            {/* TWO ACTS, and never both at once. Before a handshake there is
                only a price; after one there is only the money. */}
            {contract ? (
              <BuyButtons bbl={selectedBBL} price={contract.agreedPrice ?? contract.theirPrice} off={false} />
            ) : (
              <OfferDesk bbl={selectedBBL} price={listing.ask} distress={!!listing.distress} loanBasis={listing.loanBasis} />
            )}
          </div>
        );
      })()}

      {on("deal") && !listing && !holding && (() => {
        const offContract = game.talks?.[selectedBBL]?.agreed ? game.talks[selectedBBL] : null;
        return (
        <div className="deal">
          <div className="deal-head">Off market</div>
          {offContract ? (
            <>
              <div className="grid">
                <Row k="Agreed price" v={usd(offContract.agreedPrice ?? offContract.theirPrice)} strong />
                <Row k="Close by" v={monthLabel((offContract.closeByM ?? game.month + 1) - 1)} bad />
                <Row k="Deposit at risk" v={usd(offContract.deposit ?? 0)} />
              </div>
              <BuyButtons
                bbl={selectedBBL}
                price={offContract.agreedPrice ?? offContract.theirPrice}
                off={false}
              />
            </>
          ) : appr && !appr.refused && appr.ask !== undefined && approachLive(appr, game.month) ? (
            <>
              {/* A NUMBER THAT ARRIVED THE HARD WAY READS DIFFERENTLY.
                  `mode` says how the conversation opened and never changes, so
                  `mode === "offer"` with an ask present can only mean one
                  thing: they deflected, you bid at them, and the bid drew the
                  figure out. That is worth saying, because the ask below it
                  has the knowledge that you want the building priced into it —
                  and because the counter button is gone and the player is owed
                  a reason why (bidBlind spends the counter on the bid). */}
              <div className="grid">
                <Row k="Owner's price" v={usd(appr.ask)} strong />
                {appr.mode === "offer" && !!appr.lastBid && <Row k="Your last bid" v={usd(appr.lastBid)} />}
                <Row k="vs appraisal" v={pctSigned(appr.ask / apMid(selectedBBL, value) - 1)} />
                <Row k="Good until" v={monthLabel(approachLastM(appr))} />
              </div>
              {/* Off-market has always been two acts: they name a number, you
                  counter it once, and only then is there a price to fund. The
                  finance block goes underneath the price conversation, not
                  above it. */}
              {!appr.countered && <OffMarketCounter bbl={selectedBBL} ask={appr.ask} />}
              <div className="hint" style={{ marginTop: 8 }}>
                {appr.countered ? "Owner's price is final."
                  : `${appr.named ? "Near the owner's floor. " : ""}One counter only. Too low can end talks for 6 months or more.`}
              </div>
              <BuyButtons bbl={selectedBBL} price={appr.ask} off closeLabel={`Buy at ${usd(appr.ask)}`} />
            </>
          ) : appr && !appr.refused ? (
            /* THE THIRD STATE, WHICH THIS PANEL DID NOT HAVE.
               An approach that is neither refused nor carrying an ask is the
               "make me an offer" conversation, and it fell through to the
               else-arm below — the one that says "Not listed, but everything
               has a price" and offers an Approach button whose only possible
               answer is "You already have them. They are waiting on YOUR
               number, not another call." A live negotiation rendered as though
               it had never happened. */
            <BlindBidDesk bbl={selectedBBL} appr={appr} value={value} />
          ) : appr && appr.refused ? (
            /* THE DATE PASSES AND THE PHONE STILL WORKS.
               This branch printed "try again after March" and then rendered no
               button at all — the only Approach button lived in the else-arm,
               which needs the approach record GONE, and the record does not
               expire for a year. So the six-month cooling-off period was, in
               practice, twelve months of a dead screen. The engine was right
               the whole time; the panel simply never offered the call. */
            <>
              <div className="hint">
                {appr.say ? `“${appr.say}” ` : ""}{appr.endM === undefined ? `Declined ${monthLabel(appr.q)}.` : `Owner ended talks ${monthLabel(appr.endM)}.${appr.lastBid ? ` Your last bid was ${usd(appr.lastBid)}.` : ""}`}{game.month < reopenM ? ` ${askAgain(appr)}` : ""}
              </div>
              <div className="btn-row">
                <button
                  className="btn"
                  disabled={game.month < reopenM}
                  onClick={() => approach(selectedBBL)}
                >
                  Approach owner
                </button>
              </div>
            </>
          ) : (
            <>
              {adjacency && assemblagePressure(game, adjacency, selectedBBL) > 0.3 && <div className="hint">You own adjoining lots. Expect a premium.</div>}
              <div className="btn-row">
                <button className="btn" onClick={() => approach(selectedBBL)}>Approach owner</button>
              </div>
            </>
          )}
        </div>
        );
      })()}

      {on("build") && holding && dev && (
        <div className="deal">
          <div className="deal-head">Construction</div>
          <div className="grid">
            <Row k="Project" v={`${sf(dev.sf)} ${dev.use}, ${dev.floors} floors`} />
            <Row k="Budget" v={usd(dev.costTotal)} />
            <Row k="Construction loan" v={usd(dev.loanBalance) + " at " + pct(dev.ratePct)} />
            <Row k="Delivers" v={monthLabel(dev.deliverM)} strong />
            <Row
              k="Pre-leased"
              v={(dev.signed?.length ?? 0)
                ? `${dev.signed!.length} lease${dev.signed!.length === 1 ? "" : "s"}, ${sf(dev.signed!.reduce((a, x) => a + x.sf, 0))}`
                : "None"}
              strong={(dev.signed?.length ?? 0) > 0}
            />
          </div>
          {(dev.signed?.length ?? 0) > 0 && (
            <div className="mini-list" style={{ marginTop: 8 }}>
              {dev.signed!.map((sg, i) => (
                <div key={i} className="mini-row" style={{ cursor: "default" }}>
                  <span>{sg.name || sg.use || "space"}, {sf(sg.sf)}</span>
                  {sg.loi && <span className="mono dim">${sg.loi.rentPsf.toFixed(2)}/sf</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Lessee builds on a live ground lease — do not offer Break ground beside the coupon desk. */}
      {on("build") && holding && !dev && rec.class === "land"
        && !holding.groundLeased && !game.groundLeases?.[selectedBBL]
        && (tab === undefined ? <DevelopGlance bbl={selectedBBL} /> : <DevelopSection bbl={selectedBBL} />)}
      {on("build") && holding && !dev && isBuilt && <ReuseSection bbl={selectedBBL} />}

      {/* THE LAND DESK — assemble contiguous owned lots into one site.
          Own two or more parcels that touch (including through a lot already
          folded in), clear them, and fold the deeds together: one plate, one
          envelope, one address. LandDesk lists every reachable site and why
          a blocked one cannot join yet. */}
      {showLandDesk && <LandDesk bbl={selectedBBL} />}

      {on("leasing") && holding && isBuilt && !renovating && <LeasingDesk bbl={selectedBBL} />}

      {/* VACANT POSSESSION, IN ONE PLACE. Stopping the letting, buying the roll
          out and taking the building down are three steps of one decision, and
          they were spread across two cards on opposite ends of the page — the
          buyout inside the leasing desk, the wrecking bill at the bottom of
          Management. Nobody empties a building for fun; they empty it because
          they intend to knock it down, so the wrecker's number belongs beside
          the tenants' number. */}
      {on("ops") && holding && isBuilt && !renovating && (
        <VacantPossession bbl={selectedBBL} onRaze={() => setRazeAsk(selectedBBL)} />
      )}

      {on("ops") && holding && isBuilt && !renovating && (
        <div className="deal">
          <div className="deal-head">Operations</div>
          <div className="grid">
            {/* WHAT A LETTER WILL ACTUALLY BE MEASURED AGAINST. The desk, the
                renewal manager and every arriving prospect price one LEG of
                this building at a time; this row averaged the legs together
                and called the result the asking rent, so on a mixed building
                the number on the screen was one nobody was ever quoted. */}
            {/* Flats too: the asking posture moves what they re-let at
                (flatsAskPsf), not only the shops' and offices' letters. */}
            {usesOf(rec).map((u) => (
              <Row
                key={u}
                k={usesOf(rec).length > 1 ? `Asking rent, ${CLASS_LABEL[u] ?? u}` : "Asking rent"}
                v={"$" + (u === "multifamily" ? flatsAskPsf(rec, game.econ, holding) : currentAskPsfYr(rec, game.econ, holding, u)).toFixed(2) + "/sf"}
              />
            ))}
          </div>
          {/* EACH CHOICE UNDER ITS OWN NAME. The three settings were two
              labels stacked together and then three unlabeled rows of
              buttons, so which three set the service and which the capital
              plan was a guess. Now: a name, a segmented control, its read. */}
          <div className="ops-choice">
            <span className="ops-choice-k">Asking rent</span>
            <AskNudge label="Asking rents" stance={holding.stance ?? 0} set={(v) => useStore.getState().stance(selectedBBL, v)} />
            <button
              type="button"
              className={"btn" + (holding.autoLease ? " btn-on" : "")}
              onClick={() => useStore.getState().autoLease(selectedBBL, !holding.autoLease)}
              aria-pressed={!!holding.autoLease}
            >
              {holding.autoLease ? "Auto-lease on" : "Auto-lease off"}
            </button>
          </div>
          {/* A MIXED-USE BUILDING ASKS BY USE (owner, 2026-12-01): the shops and
              the offices upstairs are different markets. The row above sets every
              use at once; each row here sets one (engine/value.ts stanceOf). */}
          {usesOf(rec).length > 1 && usesOf(rec).map((u) => (
            <div className="ops-choice" key={`ask-${u}`}>
              <span className="ops-choice-k">{CLASS_LABEL[u] ?? u}</span>
              <AskNudge label={`Asking rents, ${CLASS_LABEL[u] ?? u}`} stance={stanceOf(holding, u)} set={(v) => useStore.getState().stance(selectedBBL, v, u)} />
            </div>
          ))}
          {holding.autoLease && (
            <div className="hint" style={{ fontSize: "var(--fs-small)" }}>
              {autoLeaseRule(game, holding, resolveRec(parcels, game, selectedBBL))} Set limits on Leasing.
            </div>
          )}
          <OpsChoices bbl={selectedBBL} h={holding} />
          <table className="tb" style={{ marginTop: 12 }}>
            <thead><tr><th>Capital work</th><th>Effect</th><th className="n">Gain after cost</th><th className="n">Appraisal</th><th className="n">Due</th><th className="n">Time</th><th className="n">Cost</th></tr></thead>
            <tbody>
              {PROGRAMS.map((p) => {
                const e = programEffect(game, rec, holding, p);
                const isNew = e.partTo - e.partFrom < 0.005;
                const what = [e.rentPct >= 0.005 ? `Rent +${(e.rentPct * 100).toFixed(0)}%` : "", e.opexPct <= -0.005 ? `OpEx ${(e.opexPct * 100).toFixed(0)}%` : ""].filter(Boolean).join(", ") || "Little rent gain";
                return (
                  <tr key={p.id}>
                    <td>{p.label}</td><td>{e.state === "running" ? "Under way" : isNew ? "As new" : what}</td>
                    <td className={"n" + (!isNew && e.left < 0 ? " bad" : "")}>{isNew || e.state === "running" ? "" : usd(e.left)}</td><td className="n">{isNew || e.state === "running" || holding.yrApprY === undefined ? "" : usdSigned(e.adds)}</td>
                    <td className="n">{e.dueM <= game.month ? "Now" : monthLabel(e.dueM)}</td><td className="n">{p.months} mo</td>
                    <td className="n"><button className="btn btn-sm" disabled={isNew || !!holding.program} title={holding.program ? "One program at a time" : undefined}
                      onClick={() => useStore.getState().program(selectedBBL, p.id)}>Replace {usd(programCost(rec, game, p))}</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {commercial && vacantSf(rec, holding) > 500 && (
            <div className="btn-row">
              <button
                className={"btn" + (holding.broker ? " btn-on" : "")}
                aria-pressed={!!holding.broker}
                onClick={() => useStore.getState().broker(selectedBBL, !holding.broker)}
              >
                {holding.broker ? "Drop leasing broker" : "Hire leasing broker"}
              </button>
              <span className="hint">LC 6% of rent at signing, 4% without. 2% on renewals. Tours up to 2x at first, about 7% over a usual wait.</span>
            </div>
          )}
          {isBuilt && cond !== "good" && (
            <div className="btn-row">
              <OffMarket bbls={[selectedBBL]} className="hint" />
              <button className="btn" disabled={!renovationFunding(rec, game)} onClick={() => renovate(selectedBBL)}>
                Vacate and renovate {usd(renovationFunding(rec, game)?.total ?? 0)}
              </button>
              <span className="hint">{(() => { const q = renovationFunding(rec, game); return q ? `${q.months} mo. Incl. lease buyouts and deposits. ${afterCost(q.left)}.` : ""; })()}</span>
            </div>
          )}
        </div>
      )}

      {/* The demolition question, asked in the house's own voice. window.confirm
          painted it as a browser popup captioned "localhost:8080" — and a browser
          that suppresses dialogs makes confirm() return false silently, which
          reads as a dead button. This card also says what the click is actually
          weighing: the wrecking bill against what the cleared dirt is worth. */}
      {razeAsk === selectedBBL && (() => {
        const bill = holding ? clearBill(game, parcels, holding, rec) : null, demoCost = bill?.total ?? 0;
        const dirt = landValue(rec, game.econ);
        const max = maxBuildable(rec);
        const no = holding ? whyNoRaze(game, selectedBBL, holding) : null;
        return (
          <div className="modal-backdrop">
            <div className="modal">
              <div className="modal-kicker">Demolition</div>
              <div className="modal-title">{rec.address}</div>
              <div className="modal-sub">
                {useLabel(rec)}{rec.bldgArea > 0 ? `, ${sf(rec.bldgArea)}, ${rec.floors} floor${rec.floors === 1 ? "" : "s"}, built ${rec.yearBuilt}` : ""}.
                Cleared this month. All leases end. Cannot be undone.
              </div>
              <div className="grid">
                {bill?.rows.map(([k, v]) => <Row key={k} k={k} v={usd(v)} />)}
                <Row k={bill && bill.free > 0 ? "Total, demolition included" : "Demolition cost"} v={usd(demoCost)} bad={demoCost > fundableNow(game, parcels)} strong />
                <Row k="Land value after" v={usd(dirt)} why={<WhyButton id={landWhy(game)} />} />
                {max.gsf > 0 && <Row k="Best size" v={`${sf(Math.round(max.gsf))}, ${max.floors} floor${max.floors === 1 ? "" : "s"}`} />}
                <Row k="Available cash and credit" v={usd(fundableNow(game, parcels))} bad={demoCost > fundableNow(game, parcels)} />
              </div>
              {no ? <div className="hint bad" role="status">{no}</div> : <OffMarket bbls={[selectedBBL]} className="hint" />}
              <div className="modal-actions">
                <button
                  className="btn btn-sell"
                  disabled={demoCost > fundableNow(game, parcels) || !!no}
                  onClick={() => { setRazeAsk(null); useStore.getState().raze(selectedBBL); }}
                >
                  {bill && bill.free > 0 ? "Clear and demolish" : "Demolish"} {usd(demoCost)}
                </button>
                <button className="btn" data-esc onClick={() => setRazeAsk(null)}>Cancel</button>
                <ShortBy need={demoCost} have={fundableNow(game, parcels)} />
              </div>
            </div>
          </div>
        );
      })()}

      {/* THE OFFERING MEMORANDUM, ON THE PAGE WHERE YOU DECIDE. It is no use
          for the engine to price the disclosed roll if the player cannot read
          it: what is let, to whom, at what rent, expiring when. Renders on the
          acquire tab for anything the seller has actually shown you — a tape
          listing or an open off-market conversation — and on nothing else. */}
      {on("deal") && !holding && isBuilt && (glance && goingIn(game, selectedBBL, value).disclosed
        ? <details className="more-fold"><summary>Rent roll and income</summary><DisclosedRoll bbl={selectedBBL} /></details>
        : <DisclosedRoll bbl={selectedBBL} />)}

      {on("deal") && holding && <SaleSection bbl={selectedBBL} value={value} />}
      {on("deal") && holding && ((isBuilt && !holding.groundLeased) || !!game.syndications?.[selectedBBL]) && <PartnerSection bbl={selectedBBL} />}
      {on("deal") && holding && isBuilt && !holding.groundLeased && <LeaseholdSection bbl={selectedBBL} />}

      {on("summary") && holding && !memoed && (
        <div className="deal">
          <div className="deal-head">Your position, since {monthLabel(holding.boughtM)}</div>
          <div className="grid">
            {(holding.swapGain ?? 0) > 0 && <Row k="Paid, incl. closing costs" v={usd(costPaid(holding))} />}
            <Row k="Cost basis" v={usd(holding.costBasis)} />
            {(holding.deprTaken ?? 0) > 0 && <Row k="Depreciation taken" v={usd(-holding.deprTaken!)} />}
            <Row k="Assessed value" v={usd(holding.assessed ?? holding.costBasis)} />
            {(() => { const os = holding.jv?.share ?? (holding.fundShare && game.fund && !game.fund.settled ? holding.fundShare : 0); return (
            <Row k={os > 0 ? `Equity, your ${Math.round((1 - os) * 100)}%` : "Equity"} v={usd((value - (holding.loan?.balance ?? 0) - (holding.mezz?.balance ?? 0)) * (1 - os))} strong />); })()}
          </div>
        </div>
      )}
      {!embedded && on("summary") && holding && taxAppeal && taxAppeal.worth > 0 && (
        <div className="deal">
          <div className="deal-head">Real estate tax appeal</div>
          <div className="grid">
            <Row k="Assessed value" v={usd(taxAppeal.assessed)} bad />
            <Row k="Supported value" v={usd(taxAppeal.target)} />
            <Row k="You save if won" v={`${usd(taxAppeal.yours)}/yr to ${monthLabel(taxAppeal.untilM)}`} strong />
          </div>
          <button
            className="btn"
            disabled={fundableNow(game, parcels) < taxAppeal.fee}
            onClick={() => useStore.getState().appealTax(selectedBBL)}
          >
            Appeal {usd(taxAppeal.fee)}
          </button>
          <ShortBy need={taxAppeal.fee} have={fundableNow(game, parcels)} />
        </div>
      )}

      {on("summary") && <div className="neighbors">
        <div className="neighbors-head">Adjoining lots, {neighbors.length}</div>
        <div className="neighbors-list">
          {neighbors.map((n) => {
            const nr = parcels[n];
            return (
              <button key={n} className="neighbor" onClick={() => select(n)}>
                <span className="neighbor-addr">{nr?.address ?? n}</span>
                <span className="neighbor-meta mono">
                  {nr ? `${nr.lotArea.toLocaleString()} sf, ${useLabel(nr)}` : ""}{game.holdings[n] ? ", owned" : ""}
                </span>
              </button>
            );
          })}
          {neighbors.length === 0 && <div className="neighbor-none">None</div>}
        </div>
      </div>}
      {!embedded && tab === undefined && !holding && listing && (
        <BuyCta bbl={selectedBBL} ask={listing.ask} built={isBuilt} open={offering} onOpen={() => setOffering(true)} />
      )}
    </div>
  );
}

/**
 * THE VERB STAYS IN REACH.
 *
 * Clicking a building that is for sale is a question about buying it, and the
 * card answered with the owner, the appraisal, the neighbourhood and the jobs
 * within a five-minute walk — the Offer button sat about 1,100px down a
 * 2,400px card, under all of it. This footer pins the ask and the yield to the
 * bottom of the card and takes you to the offer desk; it steps aside once the
 * desk itself is on screen, so the price is never shown twice at once.
 */
function BuyCta({ bbl, ask, built, open, onOpen }: { bbl: string; ask: number; built: boolean; open: boolean; onOpen: () => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const [hidden, setHidden] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const panel = ref.current?.closest(".panel");
    const desk = panel?.querySelector("[data-buy-desk]");
    if (!panel || !desk) return;
    const io = new IntersectionObserver(([e]) => setHidden(e.isIntersecting), { root: panel, threshold: 0, rootMargin: "0px 0px -40px 0px" });
    io.observe(desk);
    if (open) desk.scrollIntoView({ behavior: "smooth", block: "start" });
    return () => io.disconnect();
  }, [bbl, open]);
  const t = game.talks?.[bbl];
  const contract = t?.agreed ? t : null;
  const ip = built ? goingIn(game, bbl, contract?.agreedPrice ?? ask) : null;
  const yieldTxt = ip && ip.noi > 0 ? `${((ip.noi / Math.max(1, contract?.agreedPrice ?? ask)) * 100).toFixed(1)}% going-in cap` : built ? "no income" : "land";
  const go = () => {
    const desk = ref.current?.closest(".panel")?.querySelector("[data-buy-desk]");
    if (desk) desk.scrollIntoView({ behavior: "smooth", block: "start" }); else onOpen();
  };
  return (
    <div ref={ref} className={"panel-cta" + (hidden ? " panel-cta-hidden" : "")} aria-hidden={hidden}>
      <div className="panel-cta-txt">
        <span className="panel-cta-price mono">{usd(contract ? (contract.agreedPrice ?? contract.theirPrice) : ask)}</span>
        <span className="panel-cta-sub">{contract ? `Under contract, close by ${monthLabel((contract.closeByM ?? game.month + 3) - 1)}` : `Asking, ${yieldTxt}`}</span>
      </div>
      <button type="button" className="btn btn-buy" tabIndex={hidden ? -1 : 0} onClick={go}>
        {contract ? "Close purchase" : t ? "View talks" : "Make offer"}
      </button>
    </div>
  );
}

/** Memo: GamePanels re-renders on every page toggle; the docked card must not. */
export const ParcelPanel = memo(ParcelPanelShell);

/**
 * PAY SOME OF IT DOWN. The amount, what it costs today under the note's own
 * prepayment terms, and what the payment becomes — before the click. When the
 * loan is in breach the preset is the engine's own cure number, the same one
 * the sweep would take out of the building on its own.
 */
function PaydownRow({ bbl }: { bbl: string }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const h = game.holdings[bbl];
  const rec = resolveRec(parcels, game, bbl);
  const [txt, setTxt] = useState("");
  if (!h?.loan || !rec) return null;
  const loan = h.loan;
  const bal = Math.round(loan.balance);
  const cure = Math.min(bal - 1, Math.round(equityCureNeed(rec, game, h, parcels)));
  const amt = Math.round(Number(txt.replace(/[^0-9.]/g, "")) || 0);
  const valid = amt > 0 && amt < bal;
  const { penalty: pen, file } = valid ? paydownDue(game, bbl, amt) : { penalty: 0, file: 0 };
  const tooMuch = valid && amt + pen > game.cash;
  const jvBlock = consentFor(game, game.holdings[bbl], "debt");
  return (
    <div className="btn-row" style={{ alignItems: "center", flexWrap: "wrap" }}>
      <input
        className="mono" style={{ width: 110 }} inputMode="numeric" placeholder="Amount" aria-label="Paydown amount"
        value={txt} onChange={(e) => setTxt(e.target.value)}
      />
      {cure > 0 && (
        <button className="btn" onClick={() => setTxt(String(cure))}>
          Cure breach {usd(cure)}
        </button>
      )}
      <button className="btn" onClick={() => setTxt(String(Math.round(bal * 0.1)))}>10%</button>
      <button className="btn" onClick={() => setTxt(String(Math.round(bal * 0.25)))}>25%</button>
      <button
        className="btn btn-buy" disabled={!valid || tooMuch || !!jvBlock}
        title={jvBlock ? jvBlock : !valid ? "Enter less than the balance, or use Pay off." : tooMuch ? `Needs ${usd(amt + pen)} cash` : undefined}
        onClick={() => { useStore.getState().paydownLoan(bbl, amt); setTxt(""); }}
      >
        Pay down{valid ? ` ${usd(amt + pen)}` : ""}
      </button>
      {valid && pen > 0 && <span className="hint">Incl. {usd(pen)} {chargeWords(pen, file)}</span>}
    </div>
  );
}

/**
 * SELL THE LAND, KEEP THE BUILDING. The quote before the button: what the dirt
 * sells for, the rent it costs you from here, what reaches you after the
 * mortgage and the tax, and what it does to the building's mark — which falls
 * by the land's price, because the deal is value-neutral before its costs.
 * On a leasehold: the rent in force and what buying the land back costs today.
 */
function LeaseholdSection({ bbl }: { bbl: string }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const h = game.holdings[bbl];
  if (!h) return null;
  const g = h.groundRentOut;
  if (g) {
    const cost = landBuybackCost(game, parcels, h);
    const resetM = (g.lastResetM ?? g.startM) + (g.resetEveryM ?? GROUND_FMV_RESET_M);
    return (
      <div className="deal">
        <div className="deal-head">Ground lease, {g.holder}</div>
        <div className="grid">
          <Row k="Ground rent" v={`${usd(g.rentYr)}/yr, +${(g.stepPct * 100).toFixed(0)}% each ${monthLabel(g.lastStepM + 12).split(" ")[0]}`} />
          <Row k="Rent reset" v={`${monthLabel(resetM)}, to land value, never down`} />
          <Row k="Expires" v={monthLabel(g.endM)} />
          <Row k="Land sold for" v={usd(g.price)} />
          <Row k="Buyback price" v={`${usd(cost)}, incl. transfer tax and legal`} />
        </div>
        <div className="btn-row">
          <button className="btn" disabled={fundableNow(game, parcels) < cost} onClick={() => useStore.getState().buyLandBack(bbl)}>
            Buy back land
          </button>
          <ShortBy need={cost} have={fundableNow(game, parcels)} />
        </div>
      </div>
    );
  }
  const q = leaseholdQuote(game, parcels, bbl);
  return (
    <div className="deal">
      <div className="deal-head">Land sale-leaseback</div>
      <div className="hint">
        99 yr leaseback. Ground rent up {(LEASEHOLD_STEP * 100).toFixed(0)}%/yr, reset to land value every {GROUND_FMV_RESET_M / 12} yr, never down. No maturity. Buyer keeps land appreciation.
      </div>
      {q.price > 0 && (
        <div className="grid">
          <Row k="Land price" v={usd(q.price)} />
          <Row k="Ground rent" v={`${usd(q.rentYr)}/yr, ${q.yieldPct.toFixed(2)}% of land price`} />
          <Row k="Costs" v={usd(-q.costs)} />
          {q.payoff > 0 && <Row k="Loan payoff" v={usd(-q.payoff)} />}
          {q.tax > 0 && <Row k="Tax on gain" v={usd(-q.tax)} />}
          <Row k="Net proceeds" v={usd(q.toOwner)} strong bad={q.toOwner < 0} />
          <Row k="Value after" v={`${usd(q.valueAfter)}, now ${usd(q.valueBefore)}`} />
        </div>
      )}
      {!q.ok && q.why ? <div className="hint">{q.why}</div> : <OffMarket bbls={[bbl]} className="hint" />}
      <div className="btn-row">
        <button className="btn" disabled={!q.ok} onClick={() => useStore.getState().sellLandLeaseBack(bbl)}>
          Sell land
        </button>
      </div>
    </div>
  );
}

/**
 * WHO ELSE OWNS THIS BUILDING: a syndicate's investors, your fund, or the
 * fund's trust left as a partner at its wind-down, and what buying them out
 * costs today. Nothing for a deed that is all yours (stake sales were removed,
 * owner 2026-12-21).
 */
/** A fraction as a whole percent. */
const pc = (x: number) => `${Math.round(x * 100)}%`;

function PartnerSection({ bbl }: { bbl: string }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const h = game.holdings[bbl];
  if (!h) return null;
  const syn = syndicateView(game, parcels, bbl);
  if (syn) {
    const pastPref = syn.owedAtPref <= 0;
    const pastHurdle = syn.owedAtHurdle <= 0;
    return (
      <div className="deal">
        <div className="deal-head">Investors, {syn.investor}, since {monthLabel(syn.formedM)}</div>
        <div className="hint">
          Return of capital plus {pc(syn.pref)} pref, pro rata. After investors reach {pc(syn.hurdle)}, you take {pc(syn.promote)} promote.
          Investors fund {pc(syn.lpShare)} of shortfalls up to commitment, you fund the rest. Refinancing allowed. No change to plan, land or ownership.
        </div>
        <div className="grid">
          <Row k="Investor commitment" v={`${usd(syn.lpCommit)}, ${usd(syn.lpCalled)} called`} />
          <Row k="Distributed" v={usd(syn.lpDist)} />
          {syn.flags.length > 0 && (
            <Row k="Investor complaints" bad
              v={syn.flags.map((f) => ({ late: "behind schedule", over: "over budget", leaseup: "NOI below plan", dist: "no distributions in 12 mo" } as Record<string, string>)[f] ?? f).join(", ") + ". Investor record −3 each, max −10, until exit"} />
          )}
          <Row k="Investor equity share" v={pc(syn.capShare)} />
          <Row k={`Owed at ${pc(syn.pref)} pref`} v={pastPref ? "Paid" : usd(syn.owedAtPref)} />
          <Row k={`Owed before promote`} v={pastHurdle ? "None, promote earned" : usd(syn.owedAtHurdle)} />
          <Row k="Equity today" v={`${usd(syn.equity)}: you ${usd(syn.yours)}, investors ${usd(syn.theirs)}`} />
        </div>
        {(() => {
          // REFINANCE THEM OUT AND KEEP IT (recap.ts): their waterfall take on
          // a sale at the appraisal, no broker, plus the band's fairness premium.
          const q = recapQuote(game, parcels, bbl);
          if (!q.ok) return <div className="hint">Buyout unavailable: {q.why}</div>;
          const can = fundableNow(game, parcels) >= q.total;
          return (
            <>
              <div className="grid" style={{ marginTop: 8 }}>
                <Row k="Buyout price" v={`${usd(q.price)}${q.premium ? `, incl. ${usd(q.premium)} fairness premium` : ""}${q.transferTax ? `, plus ${usd(q.transferTax)} transfer tax` : ""}`} />
                <Row k="Appraisal basis" v={usd(q.appraisal)} />
              </div>
              <div className="hint">Resale over 15% above appraisal within 2 yr hurts your investor record.</div>
              <div className="btn-row">
                <button className="btn" disabled={!can} onClick={() => useStore.getState().recapBuyout(bbl)}>Buy out investors {usd(q.total)}</button>
                <ShortBy need={q.total} have={fundableNow(game, parcels)} />
              </div>
            </>
          );
        })()}
      </div>
    );
  }
  // CO-OWNED WITH THE FUND (coinvest): the split, and what it means.
  if (h.fundShare && game.fund && !game.fund.settled) {
    const fp = Math.round(h.fundShare * 100);
    return (
      <div className="deal">
        <div className="deal-head">Ownership: fund {fp}%, you {100 - fp}%</div>
        <div className="hint">
          Fund takes {fp}% of cash flow, costs and sale proceeds. You pay tax on your share.
          No land sale, portfolio facility or 1031 exchange. When the fund ends, buy its share at appraised value or it passes to a trust for its investors.
        </div>
      </div>
    );
  }
  if (h.jv) {
    const cost = buyoutCost(game, parcels, h);
    return (
      <div className="deal">
        <div className="deal-head">Partner: {h.jv.partner}, {Math.round(h.jv.share * 100)}%</div>
        <div className="hint">
          Takes its share of cash flow, costs and sale proceeds. Buy out before you borrow, pay down, renovate, convert or sell the land.
        </div>
        <div className="grid">
          <Row k="Partner paid" v={`${usd(h.jv.price)}, ${monthLabel(h.jv.sinceM)}`} />
          <Row k="Buyout price" v={`${usd(cost)}, incl. legal and transfer tax`} />
        </div>
        <div className="btn-row">
          <button className="btn" disabled={fundableNow(game, parcels) < cost} onClick={() => useStore.getState().buyOutPartner(bbl)}>
            Buy out partner
          </button>
          <ShortBy need={cost} have={fundableNow(game, parcels)} />
        </div>
      </div>
    );
  }
  return null;
}

