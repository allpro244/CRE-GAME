import { chargeWords, fileDueOn } from "@/ui/loanCharges";
import { useMemo, useRef, useState } from "react";
import type { DevUse, GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { useStore } from "@/state/store";
import { DEV_MARGIN } from "@/shared/value";
import { fundableNow } from "@/iface/gen/credit";
import { groundbreakPurse } from "@/iface/gen/dev";
import { bestFloors } from "@/iface/gen/proforma";
import { heldByRaises } from "@/iface/gen/investors";
import { resolveRec } from "@/iface/gen/value";
import { CONSTRUCTION_LENDER } from "@/shared/types";
import { useClosingCheck } from "@/ui/closingCheck";
import { coverFor, legalUses, topFloors } from "@/ui/kit/scheme";
import { whyNoRaze } from "@/ui/panels/file/read";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion, withReadStatus } from "@/iface/runtime";
import { neverRebuilt, readRebuilds, rebuildAsk, rebuildOf, type Rebuild } from "@/ui/rebuild";
import { lateTitle, useReadInTurns } from "@/ui/readInTurns";
import { devUseLabel, standsAs } from "@/ui/panels/shared";
import { Facts } from "@/ui/Facts";
import { sf, usd } from "@/ui/format";

const SHOW = 8;
/** A question that opens under the fold is brought up. */
const intoView = (e: HTMLElement | null) => e?.scrollIntoView({ block: "nearest" });
const schemeOf = (r: Rebuild) => `${devUseLabel(r.use)}, ${r.floors} floor${r.floors === 1 ? "" : "s"}, ${sf(r.plan.sf)}`;

/** On a standing building's Build tab: the best building for the lot or the one you choose, whether it beats the one there, and
 *  one button that takes this one down and starts it. */
export function RebuildStudy({ bbl, game, parcels }: { bbl: string; game: GameState; parcels: ParcelTable }) {
  useNativeReads();
  const h = game.holdings[bbl];
  // (kept with what you try on lots you are buying: the Build desk opens on it once the lot is empty)
  const own = useStore((s) => s.buyDraft[bbl]?.design), use = own?.use, floors = own?.floors;
  const [sure, setSure] = useState(false);
  const { value: r, pending } = useMemo(() => withReadStatus(() => (h ? rebuildOf(game, parcels, h, use && floors ? { use, floors } : undefined) : null)), [nativeReadsVersion(), game, parcels, h, use, floors]);
  const purse = groundbreakPurse(game, parcels, bbl), have = purse.closed ? 0 : Math.max(0, purse.total - (purse.fund ? 0 : heldByRaises(game, bbl)));
  const no = h ? whyNoRaze(game, bbl, h) : null, args = r && !no && r.cash <= have ? ([r.use, r.floors, r.coverage, "gmp", undefined, rebuildAsk(r), CONSTRUCTION_LENDER, 0.5] as const) : null;
  // the whole press, run on a copy: what it takes today, and what would still stop it
  const { err, spent } = useClosingCheck(game, parcels, "clearAndBuild", args ? [bbl, ...args] : null);
  if (!h || neverRebuilt(game, h)) return null;
  const rec = resolveRec(parcels, game, bbl);
  const pick = (u: DevUse, f?: number) => { const n = rec && Math.max(1, Math.min(topFloors(rec, u), f ?? bestFloors(rec, u) ?? 1)); if (rec && n) useStore.getState().setBuyDraft(bbl, { design: { use: u, floors: n, cov: coverFor(rec, u, n) } }); setSure(false); };
  const at = r?.use ?? use, n = floors ?? r?.floors ?? 1, top = rec && at ? topFloors(rec, at) : 1;
  const choose = rec && <>
    <div className="tb-h">New building{own && <button type="button" className="tb-link" onClick={() => { useStore.getState().setBuyDraft(bbl, { design: undefined }); setSure(false); }}>Reset</button>}</div>
    <div className="seg" role="group" aria-label="Use">{legalUses(rec, game.econ).map((u) => (
      <button key={u} type="button" className={"seg-btn" + (u === at ? " on" : "")} aria-pressed={u === at} onClick={() => pick(u)}>{devUseLabel(u)}</button>
    ))}</div>
    {at && top > 1 && !r?.product && <div className="pf-fin-lev"><span>Floors</span>
      <input className="pf-range" type="range" min={1} max={top} step={1} value={n} aria-label="Floors" onChange={(e) => pick(at, Number(e.target.value))} /><b>{n}</b></div>}
  </>;
  if (pending) return <>{choose}<div className="pf-lever-text pf-dim">Loading</div></>;
  if (!r) return <>{choose}<div className="pf-lever-text pf-dim">{own ? "Nothing can be built here as drawn." : "No new building pays for itself here."}</div></>;
  const today = usd(spent ?? r.cash), stop = no ?? purse.closed ?? err;
  return (
    <>
      {choose}
      <Facts head={["New building at today's rents", schemeOf(r)]} rows={[
        ["Value once leased", usd(r.worth)],
        ["Construction and demolition", usd(r.build)],
        r.lease > 0 && ["Income lost while leasing up", usd(r.lease)],
        ["Today's building, at value", usd(r.today)],
        r.rent > 0 && [`NOI lost over ${r.plan.months} mo of construction`, usd(r.rent)],
        r.buyouts > 0 && ["Lease buyouts", usd(r.buyouts)],
        r.penalty > 0 && [r.release > 0 ? "Release price over its share of the facility" : `Loan ${chargeWords(r.penalty, h ? fileDueOn(h) : 0)}`, usd(r.penalty)],
      ]} foot={[r.gain >= 0 ? "Gain" : "Loss", usd(Math.abs(r.gain)), r.gain < 0 ? "neg" : r.ratio >= 1 ? "pos" : "warn"]} />
      {r.gain >= 0 && r.ratio < 1 && <div className="pf-lever-text pf-warn">Under the {Math.round(DEV_MARGIN * 100)}% margin builders want.</div>}
      <Facts head={["Cash to do it", `Cash and credit ${usd(have)}`]} rows={[
        r.payoff - r.release > 0 && ["Loan payoff", usd(r.payoff - r.release)],
        r.release > 0 && ["Portfolio facility release", usd(r.release)],
        r.clear > 0 && ["Leases and deposits", usd(r.clear)],
        ["Demolition and equity in the new building", usd(r.equity)],
      ]} foot={["Total", usd(r.cash), r.cash > have ? "neg" : ""]} />
      {stop && <div className="pf-lever-text pf-bad">{stop}</div>}
      {sure && args ? (
        <div className="pf-confirm" ref={intoView}>
          <div className="pf-confirm-h">Demolish and break ground</div>
          <div className="pf-lever-text">Every lease ends and the building comes down this month. {schemeOf(r)}, standard quality, opens in {r.plan.months} mo. Cannot be undone.</div>
          <div className="pf-lever-acts">
            <button type="button" className="btn btn-sm btn-sell" disabled={!!stop} onClick={() => { setSure(false); useStore.getState().develop(bbl, ...args, true); }}>Demolish and break ground, {today} today</button>
            <button type="button" className="btn btn-sm" onClick={() => setSure(false)}>Cancel</button>
          </div>
        </div>
      ) : <div className="pf-lever-acts"><button type="button" className="btn btn-sm btn-sell" disabled={!args || !!stop} onClick={() => setSure(true)}>
        {!no && r.cash > have ? `Short ${usd(r.cash - have)}` : `Demolish and break ground, ${today} today`}</button></div>}
    </>
  );
}

/** Market, Land: your own buildings that a new one would beat. Nothing where there is none. */
export function RebuildList() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const [all, setAll] = useState(false);
  const read = useReadInTurns("rebuilds", game, () => readRebuilds(game, parcels), [game, parcels]);
  // the last whole list stays up, dimmed, while the next month's is read
  const kept = useRef<{ seed: number; list: Rebuild[] }>({ seed: game.seed, list: [] });
  if (read.got) kept.current = { seed: game.seed, list: read.got };
  const list = kept.current.seed === game.seed ? kept.current.list : [];
  if (!list.length) return null;
  const purse = fundableNow(game, parcels);
  return (
    <div className={"page-section" + (read.got ? "" : " mt-late")} title={lateTitle(read, "buildings")}>
      <div className="page-section-head">Your buildings to replace</div>
      <table className="tbl">
        <thead><tr>
          <th>Building</th><th>Today</th><th className="num">Value</th><th>New building</th><th className="num" title="Once leased">New value</th>
          <th className="num" title="Construction, today's value, lost income, lease buyouts and prepayment penalty">All costs</th><th className="num">Gain</th><th className="num">Cash needed</th>
        </tr></thead>
        <tbody>
          {(all ? list : list.slice(0, SHOW)).map((r) => (
            <tr key={r.bbl} style={{ cursor: "pointer" }} onClick={() => useStore.getState().openProperty(r.bbl, "build")}>
              <td>{r.rec.address}</td>
              <td className="dim nowrap">{standsAs(game, parcels, r.bbl)}, {sf(r.rec.bldgArea)}</td>
              <td className="num">{usd(r.today)}</td>
              <td className="dim nowrap">{devUseLabel(r.use)}, {r.floors} floor{r.floors === 1 ? "" : "s"}</td>
              <td className="num">{usd(r.worth)}</td>
              <td className="num">{usd(r.cost)}</td>
              <td className="num pos">{usd(r.gain)}</td>
              <td className={"num" + (r.cash > purse ? " neg" : "")}>{usd(r.cash)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {list.length > SHOW && <button type="button" className="btn btn-sm" style={{ marginTop: 4 }} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${list.length}`}</button>}
    </div>
  );
}
