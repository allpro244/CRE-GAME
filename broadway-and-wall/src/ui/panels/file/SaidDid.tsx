/**
 * "YOU SAID / IT DID", DRAWN (BUILD_DESK_PLAN 5.2). One tile a pair: what the
 * player wrote when the ground broke over what the building did, and the
 * difference in a few words. The figures are `said.ts`'s; this only lays them
 * out. Shown on the file of a building the player built, for as long as they
 * hold it.
 */
import { nativeReadsVersion } from "@/iface/runtime";
import { useMemo } from "react";
import type { BuiltRecord, GameState } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { builderRecord, saidDid, saidLines } from "./said";
import { useStore } from "@/state/store";
import { useNativeReads } from "@/state/nativeReads";

export function SaidDidStrip({ game, parcels, r }: { game: GameState; parcels: ParcelTable; r: BuiltRecord }) {
  useNativeReads();
  const lines = useMemo(() => saidLines(saidDid(game, parcels, r), monthLabel), [nativeReadsVersion(), game, parcels, r]);
  return (
    <div className="pf-card pf-said">
      <div className="pf-h">You said, it did<span className="pf-h-note">what you wrote when ground broke in {monthLabel(r.said.startM)}, against the building since it opened in {monthLabel(r.openedM)}</span></div>
      <div className="pf-said-row">
        {lines.map((l) => (
          <div key={l.k} className="pf-said-t">
            <span className="pf-said-k">{l.k}</span>
            <span className="pf-said-a"><em>you said</em> {l.said}</span>
            <b className={"pf-said-b" + (l.tone ? ` pf-${l.tone}` : "")}>{l.did}</b>
            {l.note && <small>{l.note}</small>}
          </div>
        ))}
      </div>
      {!r.said.study && <div className="pf-dim pf-tipline">You wrote no market study for this job, so only its cost and its programme can be set against what happened.</div>}
    </div>
  );
}

const pct = (x: number) => `${Math.abs(Math.round(x * 100))}%`;

/**
 * YOUR RECORD AS A BUILDER (5.3), for the firm's Record page: every building
 * you built, what you said against what it did, and the sums once there are
 * two. Nothing shows until a building has opened.
 */
export function BuilderRecordSection({ game, parcels }: { game: GameState; parcels: ParcelTable }) {
  useNativeReads();
  const rec = useMemo(() => builderRecord(game, parcels, monthLabel), [nativeReadsVersion(), game, parcels]);
  if (rec.rows.length === 0) return null;
  const s = rec.sum;
  const heads = ["Cost", "Time to build", "Rent", "95% let", "Worth"];
  const cell = (lines: { k: string; said: string; did: string; note?: string; tone?: "bad" | "good" }[], head: string) => {
    const ls = lines.filter((l) => (head === "Rent" ? l.k.startsWith("Rent") : l.k === head));
    if (ls.length === 0) return <td key={head} className="br-dim">—</td>;
    return (
      <td key={head}>
        {ls.map((l) => (
          <div key={l.k} className="br-cell" title={l.note}>
            <em>{ls.length > 1 ? `${l.k.replace("Rent, ", "")} ` : ""}{l.said}</em>
            <b className={l.tone ? `br-${l.tone}` : ""}>{l.did}</b>
          </div>
        ))}
      </td>
    );
  };
  return (
    <div className="page-section br">
      <div className="page-section-head" title="Each building you built: what you wrote when the ground broke, against what the job and the building did. Nothing here is estimated: a pair with no answer yet is blank.">
        What you built · you said, it did
      </div>
      {s.n >= 2 && (
        <div className="br-sum">
          <div><span>Cost</span><b className={s.cost > 0.005 ? "br-bad" : s.cost < -0.005 ? "br-good" : ""}>{Math.abs(s.cost) < 0.005 ? "on budget" : `${pct(s.cost)} ${s.cost > 0 ? "over" : "under"}`}</b><em>all {s.n} jobs against their budgets</em></div>
          <div><span>Time</span><b className={s.late > 0 ? "br-bad" : ""}>{s.late} of {s.n} late</b><em>{s.late > 0 ? `${s.lateMonths} month${s.lateMonths === 1 ? "" : "s"} lost in all` : "every one on its programme"}</em></div>
          {s.rent && <div><span>Rent</span><b className={s.rent.pct < -0.005 ? "br-bad" : s.rent.pct > 0.005 ? "br-good" : ""}>{Math.abs(s.rent.pct) < 0.005 ? "as you said" : `${pct(s.rent.pct)} ${s.rent.pct > 0 ? "above" : "below"}`}</b><em>the leases signed against your rents, by feet, in {s.rent.n} building{s.rent.n === 1 ? "" : "s"}</em></div>}
          {s.letUp && <div><span>Lease-up</span><b className={s.letUp.made < s.letUp.n ? "br-bad" : "br-good"}>{s.letUp.made} of {s.letUp.n} on time</b><em>95% let inside the months you said</em></div>}
          {s.worth && <div><span>Worth</span><b className={s.worth.pct < -0.005 ? "br-bad" : s.worth.pct > 0.005 ? "br-good" : ""}>{Math.abs(s.worth.pct) < 0.005 ? "as you said" : `${pct(s.worth.pct)} ${s.worth.pct > 0 ? "above" : "below"}`}</b><em>the appraiser or the sale, against your worth, in {s.worth.n} building{s.worth.n === 1 ? "" : "s"}</em></div>}
        </div>
      )}
      <div className="table-wrap">
        <table className="tbl br-tbl">
          <thead><tr><th>Building</th><th>Opened</th>{heads.map((h) => <th key={h}>{h}<small>said · did</small></th>)}</tr></thead>
          <tbody>
            {rec.rows.map(({ x, address, lines }) => (
              <tr key={x.r.bbl + ":" + x.r.openedM} className="br-row" onClick={() => { if (x.owned) useStore.getState().openProperty(x.r.bbl, "summary"); }}
                title={x.owned ? "Open the building" : "No longer on your books"}>
                <td><b>{address}</b><small>{x.r.floors} floor{x.r.floors === 1 ? "" : "s"} · {Math.round(x.r.sf).toLocaleString()} sf{x.owned ? "" : " · sold or gone"}</small></td>
                <td>{monthLabel(x.r.openedM)}</td>
                {heads.map((h) => cell(lines, h))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
