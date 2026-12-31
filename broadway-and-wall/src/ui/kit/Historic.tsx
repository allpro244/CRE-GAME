/**
 * A HISTORIC LANDMARK, SAID THE SAME WAY EVERYWHERE (owner, 2026-12-31: "extremely obvious when you are approaching the owner or
 * anything ... in every aspect"). One tag, one banner and one attorney's desk, on the map card, the hover card, the buying and
 * owning pages, the lists and the Build desk. Every figure is the engine's own (landmarkHardship): the odds on the slider are
 * the odds the city rules on.
 */
import { useState } from "react";
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { monthLabel } from "@/shared/types";
import { landmarkHardship } from "@/iface/gen/zoning";
import { useNativeReads } from "@/state/nativeReads";
import { useStore } from "@/state/store";
import { Facts } from "@/ui/Facts";
import { shortNow } from "@/ui/kit/scheme";
import { usd } from "@/ui/format";
import "./historic.css";

type G = Pick<GameState, "landmarks" | "landmarkCalendar">;
/** "yes" once named, "vote" while the city is about to vote on it, else null. */
export const historicOf = (g: G, bbl: string): "yes" | "vote" | null =>
  g.landmarks?.[bbl] !== undefined ? "yes" : g.landmarkCalendar?.[bbl] ? "vote" : null;
export const HISTORIC = "Historic landmark";
export const historicWord = (g: G, bbl: string): string | null => {
  const k = historicOf(g, bbl);
  return k === "yes" ? HISTORIC : k ? "Historic landmark vote" : null;
};
/** What it stops, for a hover or a line under the tag. */
export const HISTORIC_STOPS = "Cannot be demolished, enlarged, converted or joined to another lot.";
const oddsWord = (p: number) => (p <= 0 ? "0%" : p < 0.01 ? "under 1%" : p > 0.99 ? "over 99%" : `${Math.round(p * 100)}%`);

export function HistoricChip({ game, bbl }: { game: G; bbl: string }) {
  const word = historicWord(game, bbl);
  return word && <span className="chip chip-landmark" title={HISTORIC_STOPS}>{word}</span>;
}

/** The banner: what it is, what it stops, and the way out. On a building of yours the attorney's desk opens inside it. */
export function HistoricBanner({ game, parcels, bbl, brief }: {
  game: GameState; parcels: ParcelTable; bbl: string;
  /** At a button or on the map card: the two lines that matter. */
  brief?: boolean;
}) {
  useNativeReads();
  const [open, setOpen] = useState(false);
  const kind = historicOf(game, bbl);
  if (!kind) return null;
  const cal = game.landmarkCalendar?.[bbl], mine = !!game.holdings[bbl];
  const c = brief || cal?.contest ? null : landmarkHardship(game, parcels, bbl);
  const lo = c?.stops[0], hi = c?.stops.at(-1);
  return (
    <div className="historic" role={brief ? undefined : "alert"}>
      <b>{kind === "yes" ? HISTORIC : `Historic landmark vote, ${monthLabel(cal!.voteM)}`}</b>
      <span>{kind === "yes" ? HISTORIC_STOPS : "No demolition before the vote. If it passes, no demolition, enlargement, conversion or assembly."}</span>
      {!brief && kind === "yes" && <span>Rents about 7% above market.</span>}
      {cal?.contest ? <span>Your attorney is on the case. Ruling {monthLabel(cal.voteM)}.</span>
        : !open && lo && hi && <span>{hi.odds < 0.005 ? "It earns too much for an attorney to win today."
          : `${mine ? "An attorney can fight it" : "Once you own it, an attorney can fight it"}. Odds today: ${oddsWord(lo.odds)} for ${usd(lo.spend)}, up to ${oddsWord(hi.odds)} for ${usd(hi.spend)}.`}</span>}
      {mine && !brief && <button type="button" className="btn btn-sm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Close" : cal?.contest ? "View the case" : "Hire an attorney"}</button>}
      {open && !brief && <div className="historic-desk"><AttorneyCase game={game} parcels={parcels} bbl={bbl} /></div>}
    </div>
  );
}

/** The two lines at a button on the map card's desks, which hold only the lot. */
export function HistoricHere({ bbl }: { bbl: string }) {
  const game = useStore((s) => s.game), parcels = useStore((s) => s.parcels);
  return game && parcels ? <HistoricBanner brief bbl={bbl} game={game} parcels={parcels} /> : null;
}

/** THE ATTORNEY'S DESK: what to pay on a slider, and the odds it buys. */
export function AttorneyCase({ game, parcels, bbl }: { game: GameState; parcels: ParcelTable; bbl: string }) {
  useNativeReads();
  const [at, setAt] = useState<number | null>(null);
  const kind = historicOf(game, bbl), cal = game.landmarkCalendar?.[bbl];
  const c = kind && game.holdings[bbl] ? landmarkHardship(game, parcels, bbl) : null;
  if (!c?.stops.length) return null;
  const earns = [
    ["Building could earn, fully leased", `${usd(c.earns)}/yr`],
    ["Counts as hardship under", `${usd(c.needed)}/yr`],
  ] as [string, string][];
  if (cal?.contest) return (
    <Facts rows={[
      ["Attorney paid", usd(cal.contest.cost)],
      c.filed !== null && ["Odds today", <b key="o">{oddsWord(c.filed)}</b>],
      ["City rules", monthLabel(cal.voteM)], ...earns,
    ]} />
  );
  // opens on what the other side spends: the point where money neither helps nor hurts
  const even = c.stops.reduce((b, s, i) => (Math.abs(s.spend - c.against) < Math.abs(c.stops[b].spend - c.against) ? i : b), 0);
  const i = Math.min(at ?? even, c.stops.length - 1), { spend, odds } = c.stops[i], best = c.stops.at(-1)!.odds;
  const short = shortNow(game, parcels, spend);
  return (
    <div className="attorney">
      <div className="attorney-top"><span>Pay your attorney <b>{usd(spend)}</b></span><span>Chance to win <b className={odds > 0 ? "" : "neg"}>{oddsWord(odds)}</b></span></div>
      <input type="range" className="pf-range" min={0} max={c.stops.length - 1} step={1} value={i} aria-label="Attorney fee" aria-valuetext={`${usd(spend)}, ${oddsWord(odds)} chance`}
        onChange={(e) => setAt(Number(e.target.value))} />
      <Facts rows={[...earns, ["City spends against you", usd(c.against)], ["City rules", monthLabel(cal?.voteM ?? game.month + c.months)]]} />
      <div className="attorney-say">
        {best < 0.005 ? (c.refused ? "The city already refused this case. It has to get stronger to win." : "It earns too much to win at any fee.")
          : `Win and ${kind === "yes" ? "the landmark is lifted, so you can demolish it" : "it does not become a landmark"}. The fee is not refunded. Vacancy does not help your case.${c.refused ? " These odds count the case you lost here." : ""}`}
      </div>
      <button type="button" className={"btn btn-sm" + (odds > 0 ? " btn-buy" : "")} disabled={short > 0 || odds <= 0} onClick={() => useStore.getState().contestLandmark(bbl, spend)}>
        Hire attorney, {usd(spend)}{short > 0 ? `, ${usd(short)} short` : ""}
      </button>
    </div>
  );
}
