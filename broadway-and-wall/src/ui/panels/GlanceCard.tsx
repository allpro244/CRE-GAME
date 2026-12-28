/**
 * THE MAP CARD, AS A GLANCE (owner, 2026-11: "too much information … keep it
 * simpler for understanding properties"). Clicking a building on the map is a
 * question — what is this, is it worth a look — and the card used to answer it
 * with the whole file: twenty rows, the neighbourhood, the tax basis, the
 * adjoining lots. It now answers with a few numbers, a short table of facts, at most
 * one thing that needs you, and the door into the full file, where everything
 * that left the card still is.
 *
 * Every figure is the one the property page's own header prints (same
 * appraisal, same in-place NOI, same lettable-feet occupancy, same DSCR of last month), so
 * the card and the file cannot disagree.
 */
import type { ReactNode } from "react";
import { WalkHere } from "@/ui/WalkDrop";
import type { GameState, Holding } from "@/shared/engineTypes";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import { monthLabel } from "@/shared/types";
import { cityAppraisal, inPlace } from "@/iface/gen/value";
import { maxBuildable } from "@/iface/gen/dev";
import { dscrNow, dscrNowLabel, lastNoi, lenderTest, uncovered } from "@/ui/dscrNow";
import { walt } from "@/iface/gen/leasing";
import { ownerAt } from "@/iface/gen/ownership";
import { useStore } from "@/state/store";
import { FirmLink } from "@/ui/FirmLink";
import { cover, usd, sf } from "@/ui/format";
import { apMid, appraisedLabel, band, useLabel, occRead, occLabel } from "@/ui/panels/shared";
import { readMemo } from "@/ui/panels/PropertyOverview";
import { useNativeReads } from "@/state/nativeReads";
import { Facts, type Fact } from "@/ui/Facts";
import { Gloss } from "@/ui/Glossary";

function Fig({ k, v, bad, warn }: { k: ReactNode; v: string; bad?: boolean; warn?: boolean }) {
  return (
    <div className="glance-fig">
      <div className="glance-k">{k}</div>
      <div className={"glance-v mono" + (bad ? " neg" : warn ? " warn" : "")}>{v}</div>
    </div>
  );
}

/** The one thing on this deed that needs the owner, if any — most urgent first. */
function needsYou(game: GameState, rec: ParcelRecord, h: Holding): { text: string; tab: "leasing" | "money" | "build" } | null {
  const m = game.month;
  const dev = game.developments[h.bbl];
  if (dev) return { text: `Under construction, completes ${monthLabel(dev.deliverM)}`, tab: "build" };
  if (h.loan?.sweep) return { text: "Covenant breach, cash sweep on", tab: "money" };
  if (h.loan && h.loan.maturityM - m <= 12) return { text: `Loan due ${monthLabel(h.loan.maturityM)}, ${usd(h.loan.balance)}`, tab: "money" };
  const soon = h.tenants.filter((t) => t.endM - m <= 12).sort((a, b) => a.endM - b.endM);
  if (soon.length) {
    const feet = soon.reduce((a, t) => a + t.sf, 0);
    return { text: `${soon.length} lease${soon.length === 1 ? " expires" : "s expire"} by ${monthLabel(soon[soon.length - 1].endM)}, ${sf(feet)}`, tab: "leasing" };
  }
  const r = rec.class !== "land" && rec.bldgArea > 0 ? occRead(rec, h) : null;
  if (r && r.lettableOcc < 0.6) return { text: `${occLabel(r)} leased`, tab: "leasing" };
  return null;
}

export function GlanceCard({ game, parcels, rec, bbl, value }: {
  game: GameState; parcels: ParcelTable; rec: ParcelRecord; bbl: string; value: number;
}) {
  useNativeReads();
  const st = useStore.getState();
  // read live: the card redraws once a month, so the button did not answer the click
  const starred = useStore((s) => !!s.game?.watch?.includes(bbl));
  const h = game.holdings[bbl];
  // a building that is not yours is read at its appraisal's middle, as its own page reads it
  const at = h ? value : apMid(bbl, value), appr = cityAppraisal(game, bbl), worth = appr.cost ? usd(value) : band(bbl, value);
  const listing = game.listings.find((l) => l.bbl === bbl);
  const dirt = rec.class === "land" || !rec.bldgArea;
  const ip = inPlace(rec, game, bbl, at);
  const occ = ip.h ? occRead(rec, ip.h) : null;
  const owner = h ? null : ownerAt(game, parcels, bbl);
  const open = (tab?: "leasing" | "money" | "build" | "deal") => (tab ? st.openProperty(bbl, tab) : st.setPage("property"));

  // THE AVERAGE RENT A FOOT, off the roll in place (yours, or the one the
  // seller disclosed), against the market for this corner.
  // The file header's own read (readMemo), so the flats count: averaging the
  // lease roll alone priced an apartment building at its shop's rent
  // (playtest 2026-12-17: header $16.11/sf, this line $11.70/sf).
  const memo = !dirt ? readMemo(game, parcels, rec, bbl) : null;
  const avgRent = memo?.inPlaceRent ?? null;
  const mktRent = memo ? (memo.marketOnLet ?? memo.marketRent) : 0;

  const noiYr = ip.noi;
  const dsYr = (h?.loan?.monthlyPmt ?? 0) * 12;
  const d = h ? dscrNow(rec, game, h) : null, test = h ? lenderTest(rec, game, h) : null;
  const facts: Fact[] = [["Type", useLabel(rec)]];
  // a building's asking price is on the card above: the appraisal it is read against goes here
  if (listing && !h && !dirt) facts.push([appraisedLabel(game, bbl), band(bbl, value)]);
  if (!dirt) facts.push(["Building", `${sf(rec.bldgArea)}, ${rec.floors} floor${rec.floors === 1 ? "" : "s"}, built ${rec.yearBuilt}`]);
  facts.push(["Lot", sf(rec.lotArea)]);
  const job = game.developments[bbl];
  if (job) facts.push(["Building", `${sf(job.sf)}, ${job.floors} floor${job.floors === 1 ? "" : "s"}`]);
  else if (dirt) facts.push(["Buildable", sf(maxBuildable(rec).gsf)]);
  if (avgRent !== null) facts.push(["In-place rent", `$${avgRent.toFixed(2)}/sf, market $${mktRent.toFixed(2)}`]);
  if (h && h.tenants.length) facts.push([<Gloss key="w" term="WALT" />, `${walt(h, game.month).toFixed(1)} yr`]);
  if (d !== null) facts.push(["Cash flow after debt service", `${usd(noiYr - dsYr)}/yr`, noiYr - dsYr < 0 ? "neg" : ""]);
  // the lender's test only where it wants looking at; the loan's own pages always have it
  if (test?.close) facts.push([test.label, `${test.words}${test.failing ? "" : `, ${test.when}`}`, test.failing ? "neg" : "warn"]);
  // NOI/yr is the leases at full rent; the DSCR is what last month brought. Where they are apart the month is shown, and the free rent in it.
  // (5% apart is a display threshold, about 0.05x on a loan at 1x: the line explains the figure above, it decides nothing)
  const month = h && d !== null ? lastNoi(h) : null;
  if (h && month !== null && Math.abs(month - noiYr / 12) > Math.abs(noiYr / 12) * 0.05) {
    const free = Math.max(0, ...h.tenants.map((t) => t.freeUntilM ?? 0));
    facts.push([<Gloss key="n" term="NOI">NOI last month</Gloss>, `${usd(month)}${free > game.month ? `, free rent to ${monthLabel(free)}` : ""}`]);
  }
  if (occ && !occ.fullyLet && occ.remainderSf > 0) facts.push(["Too small to lease", sf(occ.remainderSf)]);
  if (owner) facts.push(["Owner", owner.operator
    ? <FirmLink key="o" name={owner.name} id={owner.id} />
    : <button key="o" type="button" className="tb-link" onClick={() => { st.openProperty(bbl, "deal"); }}>{owner.name}</button>]);
  // what the building trades at a foot: the ask when it is listed, else the mark
  const pricePsf = !dirt ? (listing && !h ? listing.ask : at) / rec.bldgArea : null;

  const alert = h ? needsYou(game, rec, h) : null;

  return (
    <div className="glance">
      <div className="glance-figs">
        {dirt ? (
          <>
            <Fig k="Land" v={`$${appr.land.toFixed(0)}/sf`} />
            <Fig k={appraisedLabel(game, bbl)} v={worth} />
            {listing && !h && <Fig k="Asking price" v={usd(listing.ask)} />}
          </>
        ) : (
          <>
            {listing && !h
              ? <Fig k="Asking price" v={usd(listing.ask)} />
              : <Fig k={appraisedLabel(game, bbl)} v={worth} />}
            <Fig k={listing && !h ? <Gloss term="going-in cap">Going-in cap</Gloss> : "NOI/yr"}
              v={listing && !h
                ? (() => { const g = inPlace(rec, game, bbl, listing.ask); return g.noi > 0 ? `${((g.noi / listing.ask) * 100).toFixed(2)}%` : "None"; })()
                : usd(noiYr)}
              bad={noiYr < 0} />
            <Fig k="Occupancy" v={occ ? occLabel(occ) : `${(ip.occ * 100).toFixed(0)}%`}
              warn={(occ ? occ.lettableOcc : ip.occ) < 0.75} />
            {pricePsf !== null && <Fig k={listing && !h ? "Asking/GSF" : "Value/GSF"} v={`$${Math.round(pricePsf).toLocaleString("en-US")}`} />}
            {h
              ? (d !== null
                ? <Fig k={<><Gloss term="DSCR" />{dscrNowLabel(h).slice(4)}</>} v={cover(d)} bad={uncovered(d)} />
                : <Fig k="Cash flow/yr" v={usd(noiYr - dsYr)} bad={noiYr - dsYr < 0} />)
              : listing ? <Fig k="NOI/yr" v={usd(inPlace(rec, game, bbl, listing.ask).noi)} /> : null}
          </>
        )}
      </div>
      <div className="glance-facts"><Facts rows={facts} /></div>
      {alert && (
        <button type="button" className="glance-alert" onClick={() => open(alert.tab)}>{alert.text}</button>
      )}
      <div className="btn-row glance-acts">
        <button type="button" className="btn btn-sm" onClick={() => open()}>Open building</button>
        {h && <button type="button" className="btn btn-sm" onClick={() => open("deal")}>{h.sale ? "Bids" : "Sell"}</button>}
        {!h && (
          <button type="button" className={"btn btn-sm" + (starred ? " btn-on" : "")}
            onClick={() => st.toggleWatch(bbl)}>
            {starred ? "Shortlisted" : "Shortlist"}
          </button>
        )}
        <WalkHere bbl={bbl} />
      </div>
    </div>
  );
}
