/**
 * WHAT MAKES A BUILDING'S SCORE, BEFORE YOU BUY IT (owner, 2026-12-31: "show the breakdown of the buildings score, what makes the
 * score, the condition of the building ... what affects it and what you may need to fix or what could be improved"). The score's
 * four lines and what moves each, then every part: its condition, what to do about it, and what a new one costs and earns. The
 * figures are the ones the building's own page shows once it is yours (ScoreCard.tsx, Bench.tsx WorksLever).
 */
import type { ReactNode } from "react";
import type { ParcelRecord } from "@/data/types";
import type { GameState, Holding } from "@/shared/engineTypes";
import { PROGRAMS } from "@/shared/dev";
import { monthLabel } from "@/shared/types";
import { BUILDING_WEIGHTS } from "@/shared/value";
import { programCost, programEffect } from "@/iface/gen/dev";
import { buildTier, scoreCard } from "@/iface/gen/value";
import { useNativeReads } from "@/state/nativeReads";
import { withReadStatus } from "@/iface/runtime";
import { usd, usdSigned } from "@/ui/format";
import { Line } from "./ScoreCard";

const SOON_M = 24;

export function BuyScore({ rec, game, condIdx, h }: { rec: ParcelRecord; game: GameState; condIdx?: number; /** as it would convey; none until the owner opens the books */ h: Holding | null }) {
  useNativeReads();
  const { value: c, placeholder } = withReadStatus(() => scoreCard(rec, game.econ, undefined, condIdx));
  const b = c?.building;
  if (placeholder || !b) return null;
  const w = 1 - c.locWeight;
  const use = rec.class === "multifamily" ? "apartment" : rec.class;
  return (
    <div className="pf-card pf-buy-col buy-score">
      <div className="buy-score-h"><span>Building score</span><b>{c.overall}/100, {b.grade === "Trophy" ? "Trophy" : `Class ${b.grade}`}</b></div>
      <div className="pf-scorecard">
        <Line k="Location" v={c.location} w={c.locWeight} of="of score" note="The address. You cannot change it." />
        <Line k="Structure" v={b.bones} w={w * BUILDING_WEIGHTS.bones} of="of score" note={`${buildTier(rec.buildSpec).label} build. Changes only if you rebuild.`} />
        <Line k="Condition" v={b.condition} w={w * BUILDING_WEIGHTS.condition} of="of score" note="Falls as parts wear. Rises when you replace them." />
        <Line k="Newness" v={b.newness} w={w * BUILDING_WEIGHTS.newness} of="of score"
          note={`Built ${b.built}${b.stockYear !== null ? `, city ${use} average ${b.stockYear}` : ""}. Falls as newer buildings open.`} />
      </div>
      {h ? <Parts rec={rec} game={game} h={h} w={w} /> : <div className="pf-buy-small">Each part's condition shows once the owner opens the books.</div>}
    </div>
  );
}

function Parts({ rec, game, h, w }: { rec: ParcelRecord; game: GameState; h: Holding; /** the building's share of the score */ w: number }) {
  const { value: rows, placeholder } = withReadStatus(() => PROGRAMS.map((p) => ({ p, e: programEffect(game, rec, h, p), cost: programCost(rec, game, p) })));
  if (placeholder) return <div className="pf-dim" role="status">Pricing parts</div>;
  const now = game.month, soon = rows.filter((r) => r.e.dueM <= now + SOON_M), sum = soon.reduce((a, r) => a + r.cost, 0);
  // one part alone can lose its whole cost and pay beside another (Bench.tsx WorksLever says the same)
  const counted = rows[0]?.e.counted, best = rows.filter(({ p }) => counted?.ids.includes(p.id));
  // (already as good as a new one: nothing to pay for)
  const isNew = (r: (typeof rows)[number]) => r.e.partTo - r.e.partFrom < 0.005;
  const todo = (r: (typeof rows)[number]): [ReactNode, string] => isNew(r) ? [`Like new, due ${monthLabel(r.e.dueM)}`, ""] : r.e.dueM <= now ? ["Replace now", "pf-bad"]
    : r.e.dueM <= now + SOON_M ? [`Replace by ${monthLabel(r.e.dueM)}`, "pf-warn"]
    : best.includes(r) || r.e.left > 0 ? ["Worth improving", "pf-good"] : [`Fine until ${monthLabel(r.e.dueM)}`, ""];
  return (
    <table className="tb">
      <thead><tr><th>Part</th><th className="n">Condition</th><th>What to do</th><th className="n">Cost</th><th className="n">Score</th><th className="n">Market rent</th></tr></thead>
      <tbody>{rows.map((r) => {
        const { p, e, cost } = r, [say, tone] = todo(r), up = Math.round(w * (e.buildingAfter - e.buildingBefore));
        return (
          <tr key={p.id}>
            <td>{p.label}</td>
            <td className={"n" + (tone === "pf-good" ? "" : ` ${tone}`)}>{Math.round(e.partBefore)}/100</td>
            <td className={tone}>{say}</td>
            {isNew(r) ? <td colSpan={3} /> : <><td className="n">{usd(cost)}</td>
            <td className="n">{up > 0 ? `+${up}` : "+0"}</td>
            <td className="n">{Math.abs(e.rent - e.rentNow) >= 500 ? `${usdSigned(e.rent - e.rentNow)}/yr` : "No change"}{e.opexPct <= -0.005 ? <div className="pf-dim">OpEx −{Math.round(-e.opexPct * 100)}%</div> : null}</td></>}
          </tr>
        );
      })}</tbody>
      {(sum > 0 || best.length > 0) && <tfoot>
        {sum > 0 && <tr><td colSpan={3}>To replace within 2 yr</td><td className="n">{usd(sum)}</td><td colSpan={2} /></tr>}
        {best.length > 0 && counted && <tr><td colSpan={3}>Best to improve{best.length > 1 ? " together" : ""}: {best.map(({ p }, i) => (i ? p.label.toLowerCase() : p.label)).join(", ")}</td><td className="n">{usd(counted.cost)}</td><td className="n" colSpan={2}>Value {usdSigned(counted.gain)} after cost</td></tr>}
      </tfoot>}
    </table>
  );
}
