/**
 * THE SCORE, EXPLAINED (BUILDING_QUALITY_PLAN.md §4.1): the one number
 * tenants shop on, and every line under it out of 100 beside its weight.
 * Read off engine/value.ts scoreCard; this file does no arithmetic of its own
 * beyond showing the weights.
 */
import type { ParcelRecord, ParcelTable } from "@/data/types";
import { useStore } from "@/state/store";
import type { Holding, GameState } from "@/shared/engineTypes";
import { OPS_SERVICE, SVC_START } from "@/shared/types";
import { uses as usesOf } from "@/iface/gen/mix";
import { scoreCard, buildTier, condScore100, partDueM, partEffAgeM, roofLeaking, newerStock } from "@/iface/gen/value";
import { BUILDING_WEIGHTS, PART_IDS, PART_LABEL, PART_WEIGHT } from "@/shared/value";
import type { PartId } from "@/shared/types/engine/value";
import type { BuildingParts } from "@/shared/types/engine/types";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import { useNativeReads } from "@/state/nativeReads";
import { programEffect } from "@/iface/gen/dev";
import { PROGRAMS } from "@/shared/dev";

const pct = (w: number) => `${Math.round(w * 100)}%`;

export function Line({ k, v, w, of = "wt", note, sub, sub2, warn }: { k: string; v: number; w?: number; of?: string; note?: string; sub?: boolean; sub2?: boolean; warn?: boolean }) {
  return (
    <div className={"pf-sc-line" + (sub ? " pf-sc-sub" : "") + (sub2 ? " pf-sc-sub2" : "") + (warn ? " pf-sc-warn" : "")}>
      <span className="pf-sc-k">{k}</span>
      <div className="pf-meter"><div className="pf-meter-fill pf-meter-ink" style={{ width: `${Math.max(0, Math.min(100, v)).toFixed(0)}%` }} /></div>
      <b className="pf-sc-v">{v}</b>
      <span className="pf-sc-w">{w !== undefined ? `${pct(w)} ${of}` : ""}</span>
      {note && <span className="pf-sc-note">{note}</span>}
    </div>
  );
}

/** ". 4 newer office buildings since 2031: 12 Pine (2034), 40 Water (2033)" — what lowered newness (value.ts newerStock). */
function newerNote(game: GameState, parcels: ParcelTable | null, rec: ParcelRecord, h: Holding, useWord: string): string {
  if (!parcels) return "";
  const since = START_YEAR + Math.floor((h.boughtM ?? game.month) / 12);
  const nw = newerStock(game, parcels, rec, since);
  if (!nw.n) return "";
  const more = nw.n - nw.latest.length;
  return `. ${nw.n} newer ${useWord} building${nw.n === 1 ? "" : "s"} since ${since}: ${nw.latest.map((x) => `${x.address} (${x.year})`).join(", ")}${more > 0 ? `, ${more} more` : ""}`;
}

/** The lowest of the building's own parts, for the closed row. */
export function lowestPart(rec: ParcelRecord, h: Holding, game: GameState): string | null {
  const b = scoreCard(rec, game.econ, undefined, h.condIdx).building;
  if (!b) return null;
  const [k, v] = ([["structure", b.bones], ["condition", b.condition], ["newness", b.newness]] as const).reduce((a, x) => (x[1] < a[1] ? x : a));
  return `Lowest: ${k} ${v}`;
}

/** The parts as they stand. In the month a building is bought they are not on its record yet: the engine works them out from its
 *  condition, the figures its replacement jobs are priced on. Null until it has answered. */
function partsNow(rec: ParcelRecord, h: Holding, game: GameState): BuildingParts | null {
  if (h.parts) return h.parts;
  const out = Object.fromEntries(PROGRAMS.map((p) => [p.part, programEffect(game, rec, h, p).partFrom])) as unknown as BuildingParts;
  return PART_IDS.every((k) => out[k] > 0) ? out : null;
}

/** One part of the building: its condition out of 100, its age against its life, and when it is due. Score by part and Parts due both draw it. */
export function PartLine({ part, rec, h, game }: { part: PartId; rec: ParcelRecord; h: Holding; game: GameState }) {
  const parts = partsNow(rec, h, game);
  if (!parts) return null;
  const q = parts[part], due = partDueM(rec, part, q, game.month), late = due <= game.month;
  // (the life left and the age together are this part's own life, at its own grade)
  const eff = partEffAgeM(rec, part, q, game.month), age = Math.round(eff / 12), life = Math.round((due - game.month + eff) / 12);
  return <Line sub2 k={PART_LABEL[part]} v={Math.round(condScore100(q))} w={PART_WEIGHT[part]} warn={late}
    note={part === "roof" && roofLeaking(parts) ? "Past its life and leaking. Speeds wear on facade, systems and lobby."
      : `${age} of ${life} yr, ${late ? "due now" : `due ${monthLabel(due)}`}`} />;
}

/** The two halves of the score, `top`; the building's own parts under them otherwise. */
export function ScoreBreakdown({ rec, h, game, top }: { rec: ParcelRecord; h: Holding; game: GameState; top?: boolean }) {
  useNativeReads();
  const parcels = useStore((st) => st.parcels);
  const c = scoreCard(rec, game.econ, undefined, h.condIdx);
  const b = c.building;
  const svc = OPS_SERVICE.find((o) => o.key === (h.service ?? 0))!, uses = usesOf(rec);
  const useWord = rec.class === "multifamily" ? "apartment" : rec.class === "industrial" ? "industrial" : rec.class === "retail" ? "retail" : "office";
  if (top) return (
    <div className="pf-scorecard pf-sc-top">
      <Line k="Location" v={c.location} w={c.locWeight} />
      {b && <Line k="Building" v={b.score} w={1 - c.locWeight} />}
    </div>
  );
  return (
    <div className="pf-scorecard">
      {b && <>
        <Line sub k="Structure" v={b.bones} w={BUILDING_WEIGHTS.bones} note={`${buildTier(rec.buildSpec).label} build, fixed`} />
        <Line sub k="Condition" v={b.condition} w={BUILDING_WEIGHTS.condition} />
        {PART_IDS.map((k) => <PartLine key={k} part={k} rec={rec} h={h} game={game} />)}
        <Line sub k="Newness" v={b.newness} w={BUILDING_WEIGHTS.newness}
          note={(b.stockYear !== null ? `Built ${b.built}, city ${useWord} average ${b.stockYear}` : `Built ${b.built}`) + newerNote(game, parcels, rec, h, useWord)} />
      </>}
      <div className="pf-sc-svc">
        Service <b>{svc.label}</b> {Math.round(100 * (h.svcIdx ?? SVC_START))}/100
        <span className="pf-sc-hint">{!uses.includes("multifamily") ? "Affects renewals only" : uses.length > 1 ? "Affects commercial renewals only" : "No effect on apartments"}</span>
      </div>
    </div>
  );
}
