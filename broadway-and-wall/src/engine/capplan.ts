/**
 * THE CAPITAL PLAN, FORWARD. What the monthly tick in leasing.ts will do to a
 * building's condition under each plan, year by year, and what that condition
 * is worth in rent, tenant pull and value at today's market.
 *
 * Nothing here is a new number. The step is the tick's own: condWear off,
 * part by part on Maintain the rated pace instead (value.ts stepParts, a leaking roof included), clamped to
 * [0.20, condCeiling] — and the bill is capPlanBillMo at the building's value
 * today (the tick re-reads value monthly; holding it fixed is the one
 * simplification, and it is stated on screen as "at today's value"). A
 * job (dev.ts) makes its part new on completion, as tickPrograms does.
 * Rent, draw and value are the engine's own readers at the projected index:
 * marketRentPsfYr, scoreDraw(overallScore), assetValue.
 */
import type { ParcelRecord } from "@/data/types";
import type { BuildingParts, BuiltClass, GameState, Holding } from "./types";
import { OPS_PLAN, planSpec } from "./types";
import { assetValue, stepParts, partsMean, partNew, partDueM, PART_IDS, type PartId, capPlanBillMo, condCeiling, condGrade, condWear, initialCondIdx, marketRentPsfYr, overallScore } from "./value";
import { PROGRAMS, programCost, programEffect, replacementCost } from "./dev";
import { scoreDraw } from "./bands";
import { dominantUse } from "./mix";

export interface CapYear { yr: number; spend: number; condIdx: number }
export interface CapRead { condIdx: number; grade: string; rentPsf: number; draw: number; value: number }
export interface CapPath {
  plan: 0 | 1;
  label: string;
  years: CapYear[];
  total: number;
  end: CapRead;
}

/** What a building at this condition index reads as, at today's market. */
export function capRead(s: GameState, rec: ParcelRecord, condIdx: number): CapRead {
  const grade = condGrade(condIdx);
  const use = dominantUse(rec) as BuiltClass;
  return {
    condIdx,
    grade,
    rentPsf: marketRentPsfYr(rec, s.econ, grade, condIdx),
    draw: scoreDraw(s.econ, use, overallScore(rec, s.econ, use, condIdx)),
    value: assetValue(rec, s.econ, grade, condIdx),
  };
}

/** Month by month, as the tick runs it; one row per year. `bump` replaces one part, `atM` months out (a job). */
export function capPath(
  s: GameState, rec: ParcelRecord, h: Holding, gav: number, plan: 0 | 1, years = 10,
  bump?: { atM: number; part: PartId },
): CapPath {
  const spec = planSpec(plan);
  // the plan is billed on the plant (value.ts capPlanBillMo); `gav` is kept for callers that quote value beside it
  void gav;
  const repl = replacementCost(rec, s.econ);
  const idx0 = h.condIdx ?? initialCondIdx(rec, h.boughtM, h.condition);
  // the four parts, as the tick carries them (an older holding without parts: all four at its condition)
  const p: BuildingParts = h.parts ? { ...h.parts } : { roof: idx0, facade: idx0, mech: idx0, lobby: idx0 };
  let idx = idx0;
  const out: CapYear[] = [];
  let total = 0;
  for (let y = 0; y < years; y++) {
    let spend = 0;
    for (let m = 0; m < 12; m++) {
      const k = y * 12 + m;
      const q = s.month + k + 1;
      const wear = condWear(rec, q);
      const ceil = condCeiling(rec, q);
      const bill = capPlanBillMo(repl, wear, spec.mult);
      if (bill > 0) spend += bill;
      stepParts(rec, p, wear, q, bill > 0, ceil);
      if (bump && k + 1 === bump.atM) p[bump.part] = Math.max(p[bump.part], partNew(rec, q));
      idx = partsMean(p);
    }
    total += spend;
    out.push({ yr: y + 1, spend, condIdx: idx });
  }
  return { plan, label: spec.label, years: out, total, end: capRead(s, rec, idx) };
}

export function capPaths(s: GameState, rec: ParcelRecord, h: Holding, gav: number, years = 10): CapPath[] {
  return OPS_PLAN.map((o) => capPath(s, rec, h, gav, o.key, years));
}

export interface ProgRow { id: string; label: string; cost: number; months: number; /** condition the job adds today (0-1) */ lift: number; end: CapRead; /** the month its part falls due */ dueM: number; running: boolean }

/** Each job on the upkeep in force: its cost, and the building ten years on if it is started now. */
export function programRows(s: GameState, rec: ParcelRecord, h: Holding, gav: number, years = 10): ProgRow[] {
  return PROGRAMS.map((p) => {
    const fx = programEffect(s, rec, h, p);
    const end = capPath(s, rec, h, gav, h.plan ?? 1, years, { atM: p.months, part: p.part }).end;
    return { id: p.id, label: p.label, cost: programCost(rec, s, p), months: p.months, lift: fx.condTo - fx.condFrom, end, dueM: fx.dueM, running: fx.state === "running" };
  });
}

/**
 * THE NEXT TEN YEARS, PART BY PART (BUILDING_QUALITY_PLAN.md §4.6, PR 9): the
 * reserve study. Each part runs forward on the upkeep in force (stepParts,
 * the tick's own step); the month it falls due it is listed at today's price
 * for its job and assumed replaced (new again, value.ts partNew), so a lobby
 * can come round twice. A part due already is listed now. Nothing here is a
 * new number: lives, wear and prices are the engine's.
 */
export interface DueRow { part: PartId; label: string; m: number; cost: number }
export function partSchedule(s: GameState, rec: ParcelRecord, h: Holding, gav: number, years = 10): DueRow[] {
  const spec = planSpec(h.plan);
  void gav; // billed on the plant (replacementCost), as the tick bills it
  const repl = replacementCost(rec, s.econ);
  const idx0 = h.condIdx ?? initialCondIdx(rec, h.boughtM, h.condition);
  const p: BuildingParts = h.parts ? { ...h.parts } : { roof: idx0, facade: idx0, mech: idx0, lobby: idx0 };
  const rows: DueRow[] = [];
  const job = (k: PartId) => PROGRAMS.find((x) => x.part === k)!;
  const running = h.program?.id;
  for (let m = 0; m <= years * 12; m++) {
    const q = s.month + m;
    if (m > 0) {
      const wear = condWear(rec, q);
      stepParts(rec, p, wear, q, capPlanBillMo(repl, wear, spec.mult) > 0, condCeiling(rec, q));
    }
    for (const k of PART_IDS) {
      if (m === 0 && running === job(k).id) continue;
      if (partDueM(rec, k, p[k], q) <= q && partNew(rec, q) - p[k] >= 0.005) {
        rows.push({ part: k, label: job(k).label, m: q, cost: programCost(rec, s, job(k)) });
        p[k] = partNew(rec, q);
      }
    }
  }
  return rows;
}
