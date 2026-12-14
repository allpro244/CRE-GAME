/**
 * THE SCORE, EXPLAINED (BUILDING_QUALITY_PLAN.md §4.1): the one number
 * tenants shop on, and every line under it out of 100 beside its weight.
 * Read off engine/value.ts scoreCard; this file does no arithmetic of its own
 * beyond showing the weights.
 */
import type { ParcelRecord } from "@/data/types";
import type { Holding, GameState } from "@/engine/types";
import { OPS_SERVICE, SVC_START } from "@/engine/types";
import { scoreCard, buildTier, BUILDING_WEIGHTS } from "@/engine/value";

const pct = (w: number) => `${Math.round(w * 100)}%`;

function Line({ k, v, w, note, sub }: { k: string; v: number; w?: number; note?: string; sub?: boolean }) {
  return (
    <div className={"pf-sc-line" + (sub ? " pf-sc-sub" : "")} title={note}>
      <span className="pf-sc-k">{k}</span>
      <div className="pf-meter"><div className="pf-meter-fill pf-meter-ink" style={{ width: `${Math.max(0, Math.min(100, v)).toFixed(0)}%` }} /></div>
      <b className="pf-sc-v">{v}</b>
      <span className="pf-sc-w">{w !== undefined ? `× ${pct(w)}` : ""}</span>
      {note && <span className="pf-sc-note">{note}</span>}
    </div>
  );
}

export function ScoreBreakdown({ rec, h, game }: { rec: ParcelRecord; h: Holding; game: GameState }) {
  const c = scoreCard(rec, game.econ, undefined, h.condIdx);
  const b = c.building;
  const svc = OPS_SERVICE.find((o) => o.key === (h.service ?? 0))!;
  const useWord = rec.class === "multifamily" ? "block of flats" : rec.class === "industrial" ? "industrial building" : rec.class === "retail" ? "shop" : "office";
  return (
    <div className="pf-scorecard">
      <div className="pf-sc-head">
        Overall <b>{c.overall}</b>
        <span className="pf-sc-hint">what tenants shop on</span>
      </div>
      <Line k="Location" v={c.location} w={c.locWeight} note="the address" />
      {b && <>
        <Line k="Building" v={b.score} w={1 - c.locWeight} note={b.grade === "Trophy" ? "a Trophy building" : `a Class ${b.grade} building`} />
        <Line sub k="Bones" v={b.bones} w={BUILDING_WEIGHTS.bones} note={`${buildTier(rec.buildSpec).label} build: plates, height, structure (permanent)`} />
        <Line sub k="Condition" v={b.condition} w={BUILDING_WEIGHTS.condition} note={h.condition ? `${h.condition}; wears every month, the capital plan and works put it back` : undefined} />
        <Line sub k="Newness" v={b.newness} w={BUILDING_WEIGHTS.newness}
          note={b.stockYear !== null ? `built ${b.built}; the city's average ${useWord} ${b.stockYear}` : `built ${b.built}`} />
      </>}
      <div className="pf-sc-svc">
        Service <b>{svc.label}</b> · {Math.round(100 * (h.svcIdx ?? SVC_START))}/100
        <span className="pf-sc-hint">your tenants feel it at renewal; not in the score</span>
      </div>
    </div>
  );
}
