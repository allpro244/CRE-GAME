import { marketAppraisal } from "@/iface/gen/value";
import { demandNow } from "@/iface/gen/demand";
import { useEffect, useState } from "react";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import type { Approach, GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { resolveRec, inPlace, proFormaNOIYr } from "@/iface/gen/value";
import { gradeOf } from "@/iface/gen/rivals";
import { approachLastM } from "@/iface/gen/acquire";
import { usd, sf } from "@/ui/format";
import { apMid, useLabel, Row } from "@/ui/panels/shared";
import { derive } from "@/ui/derive";
import { useNativeReads } from "@/state/nativeReads";

/** What a building you do not own is appraised at, as its own page says it (Buy.tsx), once per game state. */
export function appraisedAt(game: GameState, parcels: ParcelTable, bbl: string): number {
  return derive(game, `appraised.${bbl}`, () => {
    const rec = resolveRec(parcels, game, bbl);
    return rec ? apMid(bbl, marketAppraisal(game, rec, bbl, gradeOf(game, rec), parcels)) : 0;
  }, [parcels]);
}

/**
 * EVERY OFF-MARKET FILE A BROKER IS CURRENTLY SHOPPING TO YOU, soonest to
 * lapse first — which is the order a principal works them in, because the one
 * with two months left is the only one on this list that is actually a
 * decision this quarter.
 *
 * Exported because the Market tab carries the count and the tab lives in
 * TopBar. One expression, two readers: a badge that disagreed with the list
 * under it would be worse than no badge.
 */
export function liveBrokerCalls(game: GameState): { bbl: string; a: Approach; lapseM: number }[] {
  return Object.entries(game.approaches)
    .filter(([bbl, a]) => a.inbound && !a.refused && !!a.ask && !game.holdings[bbl])
    .map(([bbl, a]) => ({ bbl, a, lapseM: approachLastM(a) }))
    .sort((x, y) => x.lapseM - y.lapseM || (y.a.ask ?? 0) - (x.a.ask ?? 0));
}

/**
 * WHAT THE PLAYER HAD ALREADY SEEN WHEN THEY OPENED THIS PAGE.
 *
 * The modal marked itself read by existing — you had it in front of you, so
 * you had seen it. A list does not, so the "new since you last looked" mark has
 * to be kept somewhere. It is module scope rather than game state on purpose:
 * whether a card has been glanced at is a fact about this sitting at this
 * browser, exactly like `popupsOff` and the auction card's `seenM`, and it has
 * no business travelling inside a save that another machine will load. The cost
 * is that a page reload re-marks everything live as new, which is the harmless
 * direction to be wrong in — it shows you too much, not too little.
 */
export const brokerCallsSeen = new Set<string>();
/** Files the player has explicitly put down. Same scope, same reasoning. */
export const brokerCallsAside = new Set<string>();

/** Broker calls on or off, where they are read about: beside the list for sale, and at the head of the Brokers tab. */
export function BrokerSwitch() {
  const off = useStore((s) => !!s.game!.brokersOff);
  return (
    <button type="button" className={"btn btn-sm" + (off ? "" : " btn-on")} aria-pressed={!off}
      title={off ? "Brokers do not call, and show you no listings early. Click to turn calls on"
        : "Brokers call you about buildings that are not listed, and show you some listings early. Click to turn calls off"}
      onClick={() => useStore.getState().changeGame({ brokersOff: !off })}>
      Broker calls: {off ? "off" : "on"}
    </button>
  );
}

/**
 * A BROKER'S CALL, AS A ROW ON THE TAPE.
 *
 * This is the pop-up, whole. Every field the card printed is printed here —
 * the ask, the spread to appraisal, in-place NOI, the cap rate at the ask struck
 * on the disclosed roll, the stabilised pro-forma beside it, occupancy, demand
 * — and all three of its actions are here too, plus the fourth the card never
 * had room for. What the card could not do, and a page can, is show you the
 * four of them at once and tell you which one is about to go away.
 *
 * THE CLOCK IS THE WHOLE POINT. An off-market file is worth something because
 * it is not on the tape and it will not be here for long: sim.ts drops the
 * approach the month after its last good month (acquire.ts `approachLastM`,
 * imported at the top of this file rather than copied) — and it drops it whether
 * or not anybody read this page. A list you can ignore forever at no cost is
 * free optionality wearing a deal's clothes, so the count rides on the tab and
 * the countdown rides on the row, both of them the engine's own number.
 */
export function BrokerCalls() {
  useNativeReads();
  const parcels = useStore((s) => s.parcels)!;
  const game = useStore((s) => s.game)!;
  // A re-render hook for the two module-scope sets above — they are not store
  // state, so nothing else would notice when a row is set aside.
  const [, bump] = useState(0);
  const calls = liveBrokerCalls(game);
  // WHAT HAD ALREADY BEEN SEEN WHEN THIS PAGE OPENED — a copy, taken once, of
  // the set the effect below is about to fill in. Two things fall out of
  // snapshotting the SEEN side rather than the NEW side: the marks survive the
  // very render that clears them (otherwise the effect wipes every one before
  // the player's eye reaches the row), and a call that lands while the page is
  // sitting open is not in the snapshot either, so it arrives marked, which is
  // the moment a mark is worth the most.
  const [seenAtOpen] = useState(() => new Set(brokerCallsSeen));
  useEffect(() => {
    for (const c of calls) brokerCallsSeen.add(c.bbl);
    // A file that has lapsed is not coming back, and its bbl must not sit in
    // the seen set poisoning the mark if a broker ever rings about that same
    // building again years later.
    const liveNow = new Set(calls.map((c) => c.bbl));
    for (const b of [...brokerCallsSeen]) if (!liveNow.has(b)) brokerCallsSeen.delete(b);
    for (const b of [...brokerCallsAside]) if (!liveNow.has(b)) brokerCallsAside.delete(b);
  }, [calls]);

  // ONE PREDICATE, TWO READERS. The header count and the chip on the row have
  // to agree about what "new" means or the section says "2 new" over a list
  // with one chip in it — the same fault the tab badge was written to avoid.
  const isFresh = (bbl: string) => !seenAtOpen.has(bbl) && !brokerCallsAside.has(bbl);
  const freshCount = calls.filter((c) => isFresh(c.bbl)).length;
  return (
    <>
      <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
        <div className="page-section">{`Offers from brokers · ${calls.length}${freshCount ? ` · ${freshCount} new` : ""}`}</div>
        <BrokerSwitch />
      </div>
      {game.brokersOff
        ? <div className="hint">Broker calls are off. No new offers will come until you turn them on.{calls.length ? " The offers below stay open until their date." : ""}</div>
        : calls.length === 0 && <div className="hint">No offers this month. They are rare. Brokers ring buyers who own buildings and have closed the deals they agreed.</div>}
      {calls.map(({ bbl, a, lapseM }) => {
        const rec = resolveRec(parcels, game, bbl);
        if (!rec || !a.ask) return null;
        const cond = gradeOf(game, rec);
        const v = appraisedAt(game, parcels, bbl);
        // A broker with a file has the file — the roll came over when the call
        // did (Approach.roll). So this is in-place income off the actual
        // leases, not the class model's opinion of a building like this one.
        const ip = inPlace(rec, game, bbl, a.ask);
        const noi = ip.noi;
        const goingInPct = a.ask > 0 ? (noi / a.ask) * 100 : 0;
        const stab = proFormaNOIYr(rec, game.econ, ip.h?.condition ?? cond, a.ask);
        const over = v > 0 ? (a.ask / v - 1) * 100 : 0;
        const monthsLeft = lapseM - game.month;
        const aside = brokerCallsAside.has(bbl);
        // A FILE YOU PUT DOWN IS NOT A FILE YOU HAVE NOT SEEN. The comment on
        // "Decide later" below said the row "stops reading as new", and it did not:
        // `seenAtOpen` is a snapshot taken when the page mounted, so setting a
        // row aside left the NEW chip on it for the whole sitting. A prose
        // claim about a chip is exactly the sort of thing nobody re-reads, so
        // the code is the half that moved.
        const isNew = isFresh(bbl);
        return (
          <div key={bbl} className="deal" style={{ marginBottom: 10, opacity: aside ? 0.62 : 1 }}>
            <div className="deal-head">
              {isNew && <span className="chip chip-distress" style={{ marginRight: 6 }}>NEW</span>}
              ☎ {rec.address}
              <span className="dim" style={{ fontWeight: 400 }}>
                {" "}· {useLabel(rec)} · {sf(rec.bldgArea)} · {rec.floors} floor{rec.floors === 1 ? "" : "s"} · built {rec.yearBuilt}. Not listed for sale.
              </span>
            </div>
            <div className="grid">
              <Row k="Ask" v={usd(a.ask)} strong title="The price the owner wants" />
              <Row k="Against appraisal" v={over >= 0 ? `${over.toFixed(0)}% above` : `${Math.abs(over).toFixed(0)}% below`} bad={over > 8} title={`Appraised at ${usd(v)}`} />
              <Row k="NOI / yr" v={usd(noi)} title="Net operating income: rent collected less running costs and property tax, a year, before any loan payment" />
              <Row k="Cap rate at ask" v={noi > 0 ? `${goingInPct.toFixed(2)}%` : "no income"} bad={goingInPct < game.econ.indexRate + 1.6}
                title="This year's income (NOI) divided by the ask, before repairs" />
              {/* THE OTHER HALF OF AN OFFERING MEMORANDUM, labelled so the two
                  cannot be read as one number. The spread between them is the
                  value-add trade: what it earns today, and what it would earn
                  full — which is a forecast, and the seller's forecast at that. */}
              <Row k="NOI at usual vacancy" v={`${usd(stab)} · ${a.ask > 0 ? ((stab / a.ask) * 100).toFixed(2) : "—"}% of ask`}
                title="What it could earn a year at market rent with the usual share of its space empty. A forecast. It can be less than today's NOI when the building is fuller than usual" />
              <Row k={ip.disclosed ? "Occupancy" : "Occupancy (estimate)"} v={`${(ip.occ * 100).toFixed(0)}%`}
                title={ip.disclosed ? "Share of the space that is rented today, from its leases" : "Typical for this type of building. The leases have not been shown"} />
              {/* demandScore carries the generator's fractional score; the card
                  printed it raw and produced "Demand 14.870000000000001 / 100". */}
              <Row k="Demand" v={`${Math.round(demandNow(game, rec))} / 100`} title="How much tenants want this area, 0 to 100" />
              {/* THE FIELD THE CARD DID NOT HAVE TO PRINT, because a card that
                  is in your face cannot be forgotten and a row can. This is the
                  engine's own sweep date, counted down. */}
              <Row
                k="Offer open"
                v={monthsLeft <= 0 ? "ends this month" : `${monthsLeft} more month${monthsLeft === 1 ? "" : "s"}, to ${monthLabel(lapseM)}`}
                bad={monthsLeft <= 3}
              />
            </div>
            <div className="modal-actions">
              <button className="btn btn-buy" onClick={() => useStore.getState().openProperty(bbl, "summary")}>
                Open building
              </button>
              {/* "DECIDE LATER" IS NOT "NEVER", AND IT NEVER WAS. On the card this
                  button dismissed the interruption and did nothing to the
                  approach — the file stayed live on the desk until it lapsed,
                  which is what the Deals page comment about set-aside calls has
                  always said. It means exactly the same thing here: the row
                  dims and stops reading as new, the clock keeps running, and
                  the offer is still openable until the month it dies. */}
              <button
                className="btn"
                disabled={aside}
                title="The offer stays here until its last month"
                onClick={() => { brokerCallsAside.add(bbl); bump((n) => n + 1); }}
              >
                {aside ? "Set aside" : "Decide later"}
              </button>
              {/* AND THE MOVE THAT WAS MISSING BETWEEN THEM. There were two
                  buttons and three answers: "decide later" changes nothing, the
                  switch above stops every call, and the ordinary reply —
                  this building is not for me, ring me about the next one — had
                  nowhere to go. So a file you had already decided against sat on
                  this page for up to a year and went on stopping auto-advance
                  through `attentionItems` every month it lived.

                  It is the engine's own lapse, taken early: see `hangUpOnCall`
                  in sim.ts, which deletes the record exactly as the twelve-month
                  sweep does and deliberately does NOT write `refused` — that
                  flag means the OWNER turned YOU away, and acquire.ts reads it
                  as such, so setting it from here would put a refusal on a
                  conversation the owner never had. */}
              <button
                className="btn"
                title="Removes this offer. Brokers still call about other buildings"
                onClick={() => useStore.getState().hangUpCall(bbl)}
              >
                Not for me
              </button>
              {!game.brokersOff && (
                <button className="btn" title="No broker calls again, about any building, until you turn calls back on"
                  onClick={() => useStore.getState().changeGame({ brokersOff: true })}>
                  Turn off all calls
                </button>
              )}
            </div>
          </div>
        );
      })}
    </>
  );
}

/**
 * ADDRESSES IN THE PAPER ARE PLACES YOU CAN GO.
 *
 * `NewsItem.bbl` has existed all along, with a comment saying "a story about a
 * place can put the camera on the place" — and nothing ever set it. Measured:
 * 143 places in the engine push news and zero of them pass a bbl, so the whole
 * feature was a field, a cursor style and a plane symbol that could never fire.
 *
 * Setting it at 143 call sites is the wrong repair. Every one of those lines
 * already contains the address, spelled exactly the way the parcel record
 * spells it, because that is where the string came from — so the link can be
 * recovered at render time from the text itself, once, for every line the
 * engine has ever written and every line it will write later.
 *
 * The match is longest-first: "30 Broad St" wins over "30 Broad" so a street
 * with a shorter neighbour cannot swallow it, and a candidate that is not a
 * real address in this town simply stays plain text.
 */
