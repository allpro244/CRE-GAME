/**
 * THE MAP CARD, AS A GLANCE (owner, 2026-11: "too much information … keep it
 * simpler for understanding properties"). Clicking a building on the map is a
 * question — what is this, is it worth a look — and the card used to answer it
 * with the whole file: twenty rows, the neighbourhood, the tax basis, the
 * adjoining lots. It now answers with four numbers, one line of facts, at most
 * one thing that needs you, and the door into the full file, where everything
 * that left the card still is.
 *
 * Every figure is the one the property page's own header prints (same
 * appraisal, same in-place NOI, same lettable-feet occupancy, same DSCR), so
 * the card and the file cannot disagree.
 */
import type { GameState, Holding } from "@/shared/engineTypes";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import { monthLabel } from "@/shared/types";
import { inPlace, landRead } from "@/iface/gen/value";
import { maxBuildable } from "@/iface/gen/dev";
import { dscr } from "@/iface/gen/debt";
import { walt } from "@/iface/gen/leasing";
import { ownerAt } from "@/iface/gen/ownership";
import { useStore } from "@/state/store";
import { FirmLink } from "@/ui/FirmLink";
import { usd, sf, cover, coverTitle } from "@/ui/format";
import { moneyInJob } from "@/ui/deedMarks";
import { band, useLabel, occRead, occLabel, occTitle, lenderSells } from "@/ui/panels/shared";
import { readMemo } from "@/ui/panels/PropertyOverview";
import { useNativeReads } from "@/state/nativeReads";
import { whyNoSale } from "@/ui/panels/file/read";

function Fig({ k, v, bad, warn, title }: { k: string; v: string; bad?: boolean; warn?: boolean; title?: string }) {
  return (
    <div className="glance-fig" title={title}>
      <div className="glance-k">{k}</div>
      <div className={"glance-v mono" + (bad ? " neg" : warn ? " warn" : "")}>{v}</div>
    </div>
  );
}

/** The one thing on this deed that needs the owner, if any — most urgent first. */
function needsYou(game: GameState, rec: ParcelRecord, h: Holding): { text: string; tab: "leasing" | "money" | "build" } | null {
  const m = game.month;
  const dev = game.developments[h.bbl];
  if (dev) return { text: `Under construction · opens ${monthLabel(dev.deliverM)}`, tab: "build" };
  if (h.loan?.sweep) return { text: "Loan covenant broken · the lender keeps the cash", tab: "money" };
  if (h.loan && h.loan.maturityM - m <= 12) return { text: `Loan due ${monthLabel(h.loan.maturityM)} · ${usd(h.loan.balance)}`, tab: "money" };
  const soon = h.tenants.filter((t) => t.endM - m <= 12).sort((a, b) => a.endM - b.endM);
  if (soon.length) {
    const feet = soon.reduce((a, t) => a + t.sf, 0);
    return { text: `${soon.length} lease${soon.length === 1 ? " ends" : "s end"} by ${monthLabel(soon[soon.length - 1].endM)} · ${sf(feet)}`, tab: "leasing" };
  }
  const r = rec.class !== "land" && rec.bldgArea > 0 ? occRead(rec, h) : null;
  if (r && r.lettableOcc < 0.6) return { text: `${occLabel(r)} let`, tab: "leasing" };   // the lettable read is "let"; "occupied" is the physical (appraisal) basis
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
  const listing = game.listings.find((l) => l.bbl === bbl);
  const dirt = rec.class === "land" || !rec.bldgArea;
  const ip = inPlace(rec, game, bbl, value);
  const occ = ip.h ? occRead(rec, ip.h) : null;
  // a lender sells it: the register still names the borrower who lost it
  const lender = !h && lenderSells(listing) ? listing!.receiverFor : undefined;
  const owner = h || lender ? null : ownerAt(game, parcels, bbl);
  const noSale = h ? whyNoSale(game, bbl, h) : null;
  const open = (tab?: "leasing" | "money" | "build" | "deal") => (tab ? st.openProperty(bbl, tab) : st.setPage("property"));

  // THE AVERAGE RENT A FOOT, off the roll in place (yours, or the one the
  // seller disclosed), against the market for this corner.
  // The file header's own read (readMemo), so the flats count: averaging the
  // lease roll alone priced an apartment building at its shop's rent
  // (playtest 2026-12-17: header $16.11/sf, this line $11.70/sf).
  const memo = !dirt ? readMemo(game, parcels, rec, bbl) : null;
  const avgRent = memo?.inPlaceRent ?? null;
  const mktRent = memo ? (memo.marketOnLet ?? memo.marketRent) : 0;

  const facts: string[] = [];
  if (!dirt) facts.push(`${sf(rec.bldgArea)} · ${rec.floors} floor${rec.floors === 1 ? "" : "s"} · built ${rec.yearBuilt}`);
  facts.push(`lot ${sf(rec.lotArea)}`);
  if (avgRent !== null) facts.push(`average rent $${avgRent.toFixed(2)}/sf, market $${mktRent.toFixed(2)}`);
  if (h && h.tenants.length) facts.push(`leases average ${walt(h, game.month).toFixed(1)} years left`);
  if (dirt) facts.push(`room to build ${sf(maxBuildable(rec).gsf)}`);
  // what the building trades at a foot: the ask when it is listed, else the mark
  const pricePsf = !dirt ? (listing && !h ? listing.ask : value) / rec.bldgArea : null;

  const alert = h ? needsYou(game, rec, h) : null;
  // yours: the one figure its file and net worth carry. A range is for a building you can only guess at.
  const inJob = moneyInJob(game, bbl);
  const worth = h ? <Fig k="Value" v={usd(value + inJob)} title={`Appraised value, as net worth counts it${inJob > 0 ? `: ${usd(value)} of land and ${usd(inJob)} already in the job` : ""}`} /> : <Fig k="Value" v={band(bbl, value)} />;
  const noiYr = ip.noi;
  const dsYr = (h?.loan?.monthlyPmt ?? 0) * 12;
  const d = h?.loan ? dscr(rec, game, h) : null;

  return (
    <div className="glance">
      <div className="glance-figs">
        {dirt ? (
          <>
            <Fig k="Land" v={`$${landRead(rec, game.econ).psf.toFixed(0)}/sf`} title="Land value per sf of lot, as the market reads it today" />
            {worth}
            {listing && !h && <Fig k="Ask" v={usd(listing.ask)} />}
          </>
        ) : (
          <>
            {listing && !h
              ? <Fig k="Ask" v={usd(listing.ask)} title={`Appraisal ${band(bbl, value)}`} />
              : worth}
            <Fig k={listing && !h ? "Cap at ask" : "NOI / yr"}
              v={listing && !h
                ? (() => { const g = inPlace(rec, game, bbl, listing.ask); return g.noi > 0 ? `${((g.noi / listing.ask) * 100).toFixed(2)}%` : "—"; })()
                : usd(noiYr)}
              title={listing && !h ? `In-place NOI ${usd(inPlace(rec, game, bbl, listing.ask).noi)} / yr` : undefined}
              bad={noiYr < 0} />
            <Fig k="Occupancy" v={occ ? occLabel(occ) : `${(ip.occ * 100).toFixed(0)}%`} title={occ ? occTitle(occ) : undefined}
              warn={(occ ? occ.lettableOcc : ip.occ) < 0.75} />
            {pricePsf !== null && <Fig k={listing && !h ? "Ask / sf" : "Value / sf"} v={`$${pricePsf.toFixed(0)}`}
              title={`${listing && !h ? "Ask" : "Appraisal"} ÷ ${sf(rec.bldgArea)} gross`} />}
            {h
              ? (d !== null
                ? <Fig k="DSCR (last 12 months)" v={cover(d)} bad={d < (h.loan?.minDSCR ?? 1.2)} title={`${coverTitle(d) ? `${coverTitle(d)}. ` : ""}The last 12 months of NOI divided by a year of loan payments. The lender asks for at least ${(h.loan?.minDSCR ?? 0).toFixed(2)}×, tested each quarter. After loan payments the building keeps ${usd(noiYr - dsYr)} a year.`} />
                : <Fig k="Cash flow / yr" v={usd(noiYr - dsYr)} bad={noiYr - dsYr < 0} />)
              : listing ? <Fig k="NOI / yr" v={usd(inPlace(rec, game, bbl, listing.ask).noi)} /> : null}
          </>
        )}
      </div>
      <div className="glance-facts">{game.developments[bbl] && dirt ? "Building site" : useLabel(rec)} · {facts.join(" · ")}{lender && <> · for sale by {lender}</>}{owner && <> · {owner.operator
        ? <FirmLink name={owner.name} id={owner.id} />
        : <button type="button" className="glance-owner" title="Who they are and how they sell: on the property's file"
            onClick={() => { st.openProperty(bbl, "deal"); }}>{owner.name}</button>}</>}</div>
      {alert && (
        <button type="button" className="glance-alert" onClick={() => open(alert.tab)}>{alert.text} →</button>
      )}
      <div className="btn-row glance-acts">
        <button type="button" className="btn btn-sm" onClick={() => open()}>Open building</button>
        {h && <button type="button" className="btn btn-sm" disabled={!!noSale} title={noSale ?? undefined} onClick={() => open("deal")}>{h.sale ? "See bids" : "Sell"}</button>}
        {!h && (
          <button type="button" className={"btn btn-sm" + (starred ? " btn-on" : "")}
            onClick={() => st.toggleWatch(bbl)} title={starred ? "Take it off your shortlist" : listing ? "Keep it on your shortlist, on the Market page" : "Keep it on your shortlist. You are told when it comes up for sale."}>
            {starred ? "★ On your shortlist" : "☆ Shortlist"}
          </button>
        )}
      </div>
    </div>
  );
}
