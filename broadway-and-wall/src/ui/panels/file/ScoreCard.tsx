/**
 * THE SCORE, EXPLAINED (BUILDING_QUALITY_PLAN.md §4.1): the one number
 * tenants shop on, and every line under it out of 100 beside its weight.
 * Read off engine/value.ts scoreCard; this file does no arithmetic of its own
 * beyond showing the weights.
 */
import { demandNow } from "@/iface/gen/demand";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import { useStore } from "@/state/store";
import type { Holding, GameState } from "@/shared/engineTypes";
import { OPS_SERVICE, SVC_START } from "@/shared/types";
import { scoreCard, buildTier, condScore100, partDueM, partLifeM, partEffAgeM, roofLeaking, newerStock } from "@/iface/gen/value";
import { BUILDING_WEIGHTS, PART_IDS, PART_LABEL, PART_WEIGHT } from "@/shared/value";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import { useNativeReads } from "@/state/nativeReads";

const pct = (w: number) => `${Math.round(w * 100)}%`;

function Line({ k, v, w, note, sub, sub2, warn }: { k: string; v: number; w?: number; note?: string; sub?: boolean; sub2?: boolean; warn?: boolean }) {
  return (
    <div className={"pf-sc-line" + (sub ? " pf-sc-sub" : "") + (sub2 ? " pf-sc-sub2" : "") + (warn ? " pf-sc-warn" : "")} title={note}>
      <span className="pf-sc-k">{k}</span>
      <div className="pf-meter"><div className="pf-meter-fill pf-meter-ink" style={{ width: `${Math.max(0, Math.min(100, v)).toFixed(0)}%` }} /></div>
      <b className="pf-sc-v">{v}</b>
      <span className="pf-sc-w">{w !== undefined ? `× ${pct(w)}` : ""}</span>
      {note && <span className="pf-sc-note">{note}</span>}
    </div>
  );
}

/** "; since 2031, 4 newer offices opened: 12 Pine (2034), 40 Water (2033)" — what lowered newness (value.ts newerStock). */
function newerNote(game: GameState, parcels: ParcelTable | null, rec: ParcelRecord, h: Holding, useWord: string): string {
  if (!parcels) return "";
  const since = START_YEAR + Math.floor((h.boughtM ?? game.month) / 12);
  const nw = newerStock(game, parcels, rec, since);
  if (!nw.n) return "";
  const plural = nw.n === 1 ? useWord : useWord === "block of flats" ? "blocks of flats" : `${useWord}s`;
  return `; since ${since}, ${nw.n} newer ${plural} opened in the city: ${nw.latest.map((x) => `${x.address} (${x.year})`).join(", ")}${nw.n > nw.latest.length ? ", …" : ""}`;
}

export function ScoreBreakdown({ rec, h, game }: { rec: ParcelRecord; h: Holding; game: GameState }) {
  useNativeReads();
  const parcels = useStore((st) => st.parcels);
  const c = scoreCard(rec, game.econ, undefined, h.condIdx);
  const b = c.building;
  const svc = OPS_SERVICE.find((o) => o.key === (h.service ?? 0))!;
  const useWord = rec.class === "multifamily" ? "block of flats" : rec.class === "industrial" ? "industrial building" : rec.class === "retail" ? "shop" : "office";
  return (
    <div className="pf-scorecard">
      <div className="pf-sc-head">
        Overall <b>{c.overall}</b>
        <span className="pf-sc-hint">what tenants compare buildings by</span>
      </div>
      <Line k="Location" v={c.location} w={c.locWeight} note={`how tenants rank the address${rec.class === "retail" ? " (who walks past)" : ""}; demand here today is ${Math.round(demandNow(game, rec))} of 100, as on the map`} />
      {b && <>
        <Line k="Building" v={b.score} w={1 - c.locWeight} note={b.grade === "Trophy" ? "a Trophy building" : `a Class ${b.grade} building`} />
        <Line sub k="Structure" v={b.bones} w={BUILDING_WEIGHTS.bones} note={`${buildTier(rec.buildSpec).label} build: floor size, ceiling height and frame, which never change`} />
        <Line sub k="Condition" v={b.condition} w={BUILDING_WEIGHTS.condition} note={h.parts ? "the four parts below" : h.condition ? `${h.condition}; it wears every month, upkeep slows that and works put it back` : undefined} />
        {h.parts && PART_IDS.map((k) => {
          const q = h.parts![k];
          const due = partDueM(rec, k, q, game.month);
          const age = Math.round(partEffAgeM(rec, k, q, game.month) / 12);
          const life = Math.round(partLifeM(k, rec.buildSpec) / 12);
          const late = due <= game.month;
          const leak = k === "roof" && roofLeaking(h.parts!);
          return <Line key={k} sub2 k={PART_LABEL[k]} v={Math.round(condScore100(q))} w={PART_WEIGHT[k]}
            note={leak
              ? `past its life and leaking: the facade, mechanical systems and lobby wear as if nobody looked after them`
              : `like ${age} of ${life} years old · ${late ? "due now" : `due ${monthLabel(due)}`}`} warn={late} />;
        })}
        <Line sub k="Newness" v={b.newness} w={BUILDING_WEIGHTS.newness}
          note={(b.stockYear !== null ? `built ${b.built}; the city's average ${useWord} ${b.stockYear}` : `built ${b.built}`) + newerNote(game, parcels, rec, h, useWord)} />
      </>}
      <div className="pf-sc-svc">
        Service <b>{svc.label}</b> · {Math.round(100 * (h.svcIdx ?? SVC_START))}/100
        <span className="pf-sc-hint">tenants weigh it when they decide to renew; it is not in the score</span>
      </div>
    </div>
  );
}
