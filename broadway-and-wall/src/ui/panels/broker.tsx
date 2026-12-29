import { cityAppraisal, marketAppraisal } from "@/iface/gen/value";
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
import { apMid, useLabel } from "@/ui/panels/shared";
import { ColumnsMenu, useColumns, type Choice } from "@/ui/kit/Columns";
import { Menu, type MenuItem } from "@/ui/kit/Menu";
import { Gloss } from "@/ui/Glossary";
import { derive } from "@/ui/derive";
import { useNativeReads } from "@/state/nativeReads";

/** What a building you do not own is appraised at, as its own page says it (Buy.tsx), once per game state. */
/** What a lender's appraiser makes of a deed today, for a loan or a price struck today; the city's figure is January's (appraisedAt). */
export function worthToday(game: GameState, parcels: ParcelTable, bbl: string): number {
  const rec = resolveRec(parcels, game, bbl);
  return rec ? marketAppraisal(game, rec, bbl, gradeOf(game, rec), parcels) : 0;
}
export function appraisedAt(game: GameState, parcels: ParcelTable, bbl: string): number {
  return derive(game, `appraised.${bbl}`, () => {
    const rec = resolveRec(parcels, game, bbl);
    return rec ? apMid(bbl, cityAppraisal(game, bbl).v) : 0;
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
export function liveBrokerCalls(game: GameState): { bbl: string; a: Pick<Approach, "ask">; lapseM: number; firm?: string }[] {
  const calls: ReturnType<typeof liveBrokerCalls> = Object.entries(game.approaches)
    .filter(([bbl, a]) => a.inbound && !a.refused && !!a.ask && !game.holdings[bbl])
    .map(([bbl, a]) => ({ bbl, a, lapseM: approachLastM(a) }));
  // (a firm short of cash offers you a building before it lists it: the page said "None this month". Its own price takes the
  // place of an earlier broker's call about the same building)
  const own = game.listings.filter((l) => l.quietFrom && l.earlyUntilM !== undefined && game.month < l.earlyUntilM && !game.holdings[l.bbl]);
  return [...calls.filter((c) => !own.some((l) => l.bbl === c.bbl)), ...own.map((l) => ({ bbl: l.bbl, a: { ask: l.ask }, lapseM: l.earlyUntilM! - 1, firm: l.quietFrom }))]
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

/** What a buyer scans for, and the clock; the rest in the Columns menu. */
const CALL_COLS: readonly (Choice & { head?: React.ReactNode; tip?: string })[] = [
  { id: "ask", label: "Asking" },
  { id: "vs", label: "vs appraisal", tip: "Asking price against January's appraised value" },
  { id: "cap", label: "Going-in cap", head: <Gloss term="going-in cap">Going-in cap</Gloss> },
  { id: "occ", label: "Leased" },
  { id: "ends", label: "Expires" },
  { id: "noi", label: "NOI", head: <Gloss term="NOI">NOI</Gloss>, off: true },
  { id: "stab", label: "Stabilized NOI", off: true },
  { id: "yield", label: "Stabilized yield at asking", off: true },
  { id: "dmd", label: "Demand, of 100", off: true },
];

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
  const off = !!game.brokersOff;
  const cols = useColumns("broker-calls", CALL_COLS), draws = CALL_COLS.filter((c) => cols.has(c.id));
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
      <div className="mkt-bar">
        <div className="page-section-head mkt-calls-head">{`Off market offers, ${calls.length}${freshCount ? `, ${freshCount} new` : ""}`}</div>
        <span className="controls-end">
          {calls.length > 0 && <ColumnsMenu of={cols} />}
          <Menu label="More" items={[{ label: "Broker calls", tick: true, on: !off, act: () => useStore.getState().changeGame({ brokersOff: !off }) }]} />
        </span>
      </div>
      {game.brokersOff
        ? <div>Calls are off: no new off market offers or early listings.{calls.length ? " Offers below stay open until they expire." : ""}</div>
        : calls.length === 0 && <div>None this month.</div>}
      {calls.length > 0 && (
        <div className="tb-scroll"><table className="tb">
          <thead>
            <tr>
              <th>Property</th>{draws.map((c) => <th key={c.id} className="n" title={c.tip}>{c.head ?? c.label}</th>)}<th />
            </tr>
          </thead>
          <tbody>
            {calls.map(({ bbl, a, lapseM, firm }) => {
              const rec = resolveRec(parcels, game, bbl);
              if (!rec || !a.ask) return null;
              const cond = gradeOf(game, rec);
              const v = appraisedAt(game, parcels, bbl);
              // A broker with a file has the file: the roll came over when the call
              // did (Approach.roll). So this is in-place income off the actual
              // leases, not the class model's opinion of a building like this one.
              const ip = inPlace(rec, game, bbl, a.ask);
              const noi = ip.noi;
              const goingInPct = a.ask > 0 ? (noi / a.ask) * 100 : 0;
              const stab = proFormaNOIYr(rec, game.econ, ip.h?.condition ?? cond, a.ask);
              const over = v > 0 ? (a.ask / v - 1) * 100 : 0;
              const monthsLeft = lapseM - game.month;
              const aside = brokerCallsAside.has(bbl);
              const cells: Record<string, () => React.ReactNode> = {
                ask: () => <td key="ask" className="n"><b>{usd(a.ask!)}</b></td>,
                vs: () => <td key="vs" className="n" style={over <= -3 ? { color: "var(--pos)" } : undefined} title={v > 0 ? `Appraised at ${usd(v)}` : undefined}>{over.toFixed(0) === "0" || over.toFixed(0) === "-0" ? "At" : `${Math.abs(over).toFixed(0)}% ${over > 0 ? "over" : "under"}`}</td>,
                cap: () => <td key="cap" className="n">{noi > 0 ? `${goingInPct.toFixed(2)}%` : "No income"}</td>,
                occ: () => <td key="occ" className="n">{(ip.occ * 100).toFixed(0)}%{ip.disclosed ? "" : ", est."}</td>,
                // the engine's own sweep date, counted down
                ends: () => <td key="ends" className={"n" + (monthsLeft <= 3 ? " warn" : "")}>{monthsLeft <= 0 ? "This month" : `${monthLabel(lapseM)}, ${monthsLeft} mo`}</td>,
                noi: () => <td key="noi" className="n">{usd(noi)}</td>,
                stab: () => <td key="stab" className="n">{usd(stab)}</td>,
                yield: () => <td key="yield" className="n">{((stab / a.ask!) * 100).toFixed(2)}%</td>,
                dmd: () => <td key="dmd" className="n">{Math.round(demandNow(game, rec))}</td>,
              };
              const acts: MenuItem[] = [
                // the row dims and stops reading as new; the clock keeps running and the offer stays open until it lapses
                { label: aside ? "Set aside" : "Decide later", why: aside ? "The offer stays open until it expires" : undefined, act: () => { brokerCallsAside.add(bbl); bump((n) => n + 1); } },
                // The engine's own lapse, taken early: see `hangUpOnCall` in sim.ts. It deliberately does NOT write
                // `refused`: that flag means the OWNER turned YOU away.
                ...(firm ? [] : [{ label: "Decline", act: () => useStore.getState().hangUpCall(bbl) }]),
              ];
              return (
                <tr key={bbl} style={aside ? { opacity: 0.62 } : undefined}>
                  <td style={{ minWidth: 180 }}>
                    <b>{rec.address}</b>{isFresh(bbl) ? ", new" : ""}
                    <div className="dim">{useLabel(rec)}, {rec.bldgArea > 0 ? `${sf(rec.bldgArea)}, ${rec.floors} floor${rec.floors === 1 ? "" : "s"}, built ${rec.yearBuilt}` : sf(rec.lotArea)}</div>
                    {firm && <div>From {firm}, needs cash</div>}
                  </td>
                  {draws.map((c) => cells[c.id]?.())}
                  <td className="n nowrap">
                    <button className="btn btn-sm" onClick={() => useStore.getState().openProperty(bbl, "summary")}>Open</button>{" "}
                    <Menu quiet items={acts} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      )}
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
