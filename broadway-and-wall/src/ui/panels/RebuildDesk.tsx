import { chargeWords, fileDueOn } from "@/ui/loanCharges";
import { useMemo, useRef, useState } from "react";
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { useStore } from "@/state/store";
import { DEV_MARGIN } from "@/shared/value";
import { fundableNow } from "@/iface/gen/credit";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion, withReadStatus } from "@/iface/runtime";
import { readRebuilds, rebuildOf, type Rebuild } from "@/ui/rebuild";
import { lateTitle, useReadInTurns } from "@/ui/readInTurns";
import { devUseLabel, standsAs } from "@/ui/panels/shared";
import { Facts } from "@/ui/Facts";
import { sf, usd } from "@/ui/format";

const SHOW = 8;
const schemeOf = (r: Rebuild) => `${devUseLabel(r.use)}, ${r.floors} floor${r.floors === 1 ? "" : "s"}, ${sf(r.plan.sf)}`;

/** On a standing building's Build tab: the best building for the lot, and whether it beats the one there. */
export function RebuildStudy({ bbl, game, parcels }: { bbl: string; game: GameState; parcels: ParcelTable }) {
  useNativeReads();
  const h = game.holdings[bbl];
  const { value: r, pending } = useMemo(() => withReadStatus(() => (h ? rebuildOf(game, parcels, h) : null)), [nativeReadsVersion(), game, parcels, h]);
  if (pending) return <div className="pf-lever-text pf-dim">Loading</div>;
  if (!r) return <div className="pf-lever-text pf-dim">No new building pays for itself here.</div>;
  const have = Math.max(0, fundableNow(game, parcels, { bbl }));
  return (
    <>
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
    <div className={"page-section" + (read.got ? "" : " mt-late")} style={{ marginTop: 14 }} title={lateTitle(read, "buildings")}>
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
