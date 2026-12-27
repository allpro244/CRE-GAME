/**
 * "YOU SAID / IT DID", DRAWN (BUILD_DESK_PLAN 5.2). One tile a pair: what the
 * player wrote when the ground broke over what the building did, and the
 * difference in a few words. The figures are `said.ts`'s; this only lays them
 * out. Shown on the file of a building the player built, for as long as they
 * hold it.
 */
import { nativeReadsVersion } from "@/iface/runtime";
import { useMemo, useState } from "react";
import type { BuiltRecord, GameState } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { builderRecord, saidDid, saidLines } from "./said";
import { useStore } from "@/state/store";
import { ownedHoldingValue, resolveRec } from "@/iface/gen/value";
import { ownerOf } from "@/iface/gen/rivals";
import { holderOf } from "@/iface/gen/owners";
import { FirmLink } from "@/ui/FirmLink";
import { usd } from "@/ui/format";
import { useNativeReads } from "@/state/nativeReads";

/** The pairs' names on screen, where the trade's word differs from said.ts's key. */
const NAME: Record<string, string> = { Cost: "Job cost", "Time to build": "Construction", "95% let": "95% leased", Worth: "Value", "Rent, shops": "Rent, retail", "nothing let yet": "None leased" };

export function SaidDidStrip({ game, parcels, r }: { game: GameState; parcels: ParcelTable; r: BuiltRecord }) {
  useNativeReads();
  const lines = useMemo(() => saidLines(saidDid(game, parcels, r), monthLabel), [nativeReadsVersion(), game, parcels, r]);
  return (
    <div className="pf-card pf-said">
      <div className="pf-h">Plan vs actual<span className="pf-h-note">Started {monthLabel(r.said.startM)}, opened {monthLabel(r.openedM)}</span></div>
      <div className="pf-said-row">
        {lines.map((l) => (
          <div key={l.k} className="pf-said-t">
            <span className="pf-said-k">{NAME[l.k] ?? l.k}</span>
            <span className="pf-said-a"><em>plan</em> {l.said}</span>
            <b className={"pf-said-b" + (l.tone ? ` pf-${l.tone}` : "")}>{NAME[l.did] ?? l.did}</b>
            {l.note && <small>{l.note}</small>}
          </div>
        ))}
      </div>
    </div>
  );
}

const pct = (x: number) => `${Math.abs(Math.round(x * 100))}%`;

const FIRST_BUILT = 8;
/** What became of it: yours and what it is worth, whose it is now, or gone. */
function Today({ game, parcels, r, owned }: { game: GameState; parcels: ParcelTable; r: BuiltRecord; owned: boolean }) {
  const rec = resolveRec(parcels, game, r.bbl), h = game.holdings[r.bbl];
  if (!rec || !(rec.bldgArea > 0)) return <td className="br-dim">Gone</td>;
  if (owned && h) return <td><b>{usd(ownedHoldingValue(game, parcels, h))}</b><small>Yours</small></td>;
  const firm = ownerOf(game, r.bbl), who = firm ? null : holderOf(game, parcels, r.bbl);
  return <td>Standing<small>{firm ? <FirmLink name={firm.name} id={firm.id} /> : who?.name}</small></td>;
}

/**
 * YOUR RECORD AS A BUILDER (5.3), for the firm's Record page: every building
 * you built, what you said against what it did, and the sums once there are
 * two. Nothing shows until a building has opened.
 */
export function BuilderRecordSection({ game, parcels }: { game: GameState; parcels: ParcelTable }) {
  useNativeReads();
  const rec = useMemo(() => builderRecord(game, parcels, monthLabel), [nativeReadsVersion(), game, parcels]);
  const [all, setAll] = useState(false);
  if (rec.rows.length === 0) return null;
  const shown = all ? rec.rows : rec.rows.slice(0, FIRST_BUILT);
  const s = rec.sum;
  const heads = ["Cost", "Time to build", "Rent", "95% let", "Worth"];
  const cell = (lines: { k: string; said: string; did: string; note?: string; tone?: "bad" | "good" }[], head: string) => {
    const ls = lines.filter((l) => (head === "Rent" ? l.k.startsWith("Rent") : l.k === head));
    if (ls.length === 0) return <td key={head} className="br-dim" />;
    return (
      <td key={head}>
        {ls.map((l) => (
          <div key={l.k} className="br-cell">
            <em>{ls.length > 1 ? `${(NAME[l.k] ?? l.k).replace("Rent, ", "")} ` : ""}{l.said}</em>
            <b className={l.tone ? `br-${l.tone}` : ""}>{NAME[l.did] ?? l.did}</b>
          </div>
        ))}
      </td>
    );
  };
  return (
    <div className="page-section br">
      <div className="page-section-head">Completed projects</div>
      {s.n >= 2 && (
        <div className="br-sum">
          <div><span>Cost</span><b className={s.cost > 0.005 ? "br-bad" : s.cost < -0.005 ? "br-good" : ""}>{Math.abs(s.cost) < 0.005 ? "On budget" : `${pct(s.cost)} ${s.cost > 0 ? "over" : "under"}`}</b><em>{s.n} projects</em></div>
          <div><span>Construction</span><b className={s.late > 0 ? "br-bad" : ""}>{s.late} of {s.n} late</b>{s.late > 0 && <em>{s.lateMonths} mo total</em>}</div>
          {s.rent && <div><span>Rent</span><b className={s.rent.pct < -0.005 ? "br-bad" : s.rent.pct > 0.005 ? "br-good" : ""}>{Math.abs(s.rent.pct) < 0.005 ? "On plan" : `${pct(s.rent.pct)} ${s.rent.pct > 0 ? "above" : "below"}`}</b><em>{s.rent.n} building{s.rent.n === 1 ? "" : "s"}</em></div>}
          {s.letUp && <div><span>95% leased</span><b className={s.letUp.made < s.letUp.n ? "br-bad" : "br-good"}>{s.letUp.made} of {s.letUp.n} on time</b></div>}
          {s.worth && <div><span>Value</span><b className={s.worth.pct < -0.005 ? "br-bad" : s.worth.pct > 0.005 ? "br-good" : ""}>{Math.abs(s.worth.pct) < 0.005 ? "On plan" : `${pct(s.worth.pct)} ${s.worth.pct > 0 ? "above" : "below"}`}</b><em>Appraisal or sale price, {s.worth.n} building{s.worth.n === 1 ? "" : "s"}</em></div>}
        </div>
      )}
      <div className="table-wrap">
        <table className="tbl br-tbl">
          <thead><tr><th>Building</th><th>Opened</th>{heads.map((h) => <th key={h}>{NAME[h] ?? h}<small>plan, actual</small></th>)}<th>Today</th></tr></thead>
          <tbody>
            {shown.map(({ x, address, lines }) => (
              <tr key={x.r.bbl + ":" + x.r.openedM} className="br-row" onClick={() => { if (x.owned) useStore.getState().openProperty(x.r.bbl, "summary"); }}>
                <td><b>{address}</b><small>{x.r.floors} floor{x.r.floors === 1 ? "" : "s"}, {Math.round(x.r.sf).toLocaleString()} sf</small></td>
                <td>{monthLabel(x.r.openedM)}</td>
                {heads.map((h) => cell(lines, h))}
                <Today game={game} parcels={parcels} r={x.r} owned={x.owned} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown.length < rec.rows.length && <button type="button" className="linkish cap-gap" onClick={() => setAll(true)}>Show {rec.rows.length - shown.length} earlier</button>}
    </div>
  );
}
