// THE DEVELOPMENT TEAM (step 7, PR 7.02; COMPETITORS_REBUILD_PLAN.md step 7,
// design D1). Read only: nothing in the engine reads it yet. It sits beside
// step 6's `teamOf` (rivals.ts), which staffs a firm's acquisitions; this one
// staffs its development: how many schemes it can carry at once (slots), how
// many it can start in a year (N_dev) and how many sites it can look at in a
// month (L_dev), from its own money, its own deal flow and the months a scheme
// ties its people up. Every term is read off what the engine already records
// (positionOf, the jobs and plans, the cause ledger's dev.commit rows); it
// writes nothing to the state and draws nothing. Step 7.09 stores it on the
// firm (r.devTeam) and makes the builders' room read it.
import type { ParcelTable } from "@/data/types";
import type { BuiltClass, DevUse, GameState, Rival } from "./types";
import { memoCheck } from "./types";
import { mindOf } from "./firmMind";
import { positionOf, sponsorShareOf, streetSaleCost, LOOKS_PER_CLOSE } from "./rivals";
import { BUILD_MONTHS } from "./market";
import { devMix, dominantOf } from "./proforma";
import { PLAN_LEAD_M } from "./dev";
import { statutoryDollars } from "./holderFloor";

/**
 * Concurrent projects one development manager carries [S~: practitioners
 * quote 2-4 live projects per development manager, from pre-development
 * through delivery (ULI / NAIOP job descriptions and development-manager
 * staffing guides); D: the middle of that range].
 */
export const PROJECTS_PER_PM = 3;

/**
 * WHAT ONE DEVELOPMENT MANAGER COSTS A YEAR (step 7 PR 7.16, design D6).
 * The wage: BLS Occupational Employment and Wage Statistics, May 2023,
 * 11-9021 Construction Managers, mean annual wage $116,960 [S]. The wage is
 * not the cost: BLS Employer Costs for Employee Compensation, December 2023,
 * private industry, wages and salaries were 70.3% of total compensation (the
 * rest benefits and payroll taxes) [S]. Carried in this town's money as a
 * 2023 dollar amount (holderFloor.ts statutoryDollars: real value in the
 * opening year's dollars, at the town's price level today).
 */
export const PM_WAGE_2023 = 116_960;
export const PM_WAGE_YEAR = 2023;
export const WAGE_SHARE_OF_COMP = 0.703;
/**
 * THE DEVELOPMENT TEAM'S PAYROLL, BY THE MONTH (step 7 PR 7.16): P managers
 * at the wage over the wage share, a twelfth of a year. Charged beside the
 * office (types.ts firmOverheadAnnual) through the same overhead line, for a
 * firm (rivals.ts tickRivals, billsOf) and for the player (sim.ts
 * firmOverheadMonthly) alike. No double count: a scheme's SOFT_COST leaves
 * out the developer's fee (value.ts), so the people who run it are paid here
 * and only here.
 */
export function devTeamCostMonthly(s: Pick<GameState, "econ">, P: number): number {
  if (!(P > 0)) return 0;
  return Math.round(P * statutoryDollars(PM_WAGE_2023, PM_WAGE_YEAR, s) / WAGE_SHARE_OF_COMP / 12);
}
/**
 * THE PLAYER'S DEVELOPMENT MANAGERS (7.16, parity): the same rule a firm's
 * team is staffed by, one manager per PROJECTS_PER_PM live developments
 * (ceil) [D]. A player with nothing under development employs none.
 */
export function playerDevManagers(s: Pick<GameState, "developments">): number {
  const n = Object.keys(s.developments ?? {}).length;
  return n > 0 ? Math.ceil(n / PROJECTS_PER_PM) : 0;
}

/** A firm's development team (design D1), and what it was sized from. */
export interface DevTeam {
  /** Months a slot is held: lead to the start plus the build (D). */
  D: number;
  /** The firm's own equity in one scheme (E_proj): cost less the desk's loan, times its share of the equity. */
  E: number;
  /** Money it could put out now (positionOf deployable) and equity coming back to it within D. */
  deployable: number;
  returning: number;
  /** Schemes its money can carry: (deployable + returning) / E. Zero when no scheme on record prices E (the team is its one manager). */
  moneyCap: number;
  /** Distinct sites that passed its own test in the last twelve months, funded or not. */
  pencils12: number;
  /** Schemes its deal flow keeps in hand at once: pencils12 x D / 12. */
  pencilCap: number;
  /** Development managers (P_dev), at least one for a living development firm. */
  P: number;
  /** Schemes it can hold at once, from commitment to delivery. */
  slots: number;
  /** Schemes it holds now: its plans not yet started and its jobs not yet delivered. */
  used: number;
  /** Starts a year the team can make (N_dev). */
  N: number;
  /** Sites it can look at in a month (L_dev). */
  L: number;
  /** Where D and E came from: its own record, the town's, or the default. */
  srcD: "own" | "town" | "default";
  srcE: "own" | "town" | "opening" | "none";
}

const median = (a: number[]): number => {
  if (!a.length) return NaN;
  const b = [...a].sort((x, y) => x - y);
  return (b[(b.length - 1) >> 1] + b[b.length >> 1]) / 2;
};
const midBuild = (k: BuiltClass): number => (BUILD_MONTHS[k][0] + BUILD_MONTHS[k][1]) / 2;
type Job = NonNullable<GameState["cityJobs"]>[number];
const jobClass = (j: Job): BuiltClass => dominantOf(j.mix ?? devMix(j.use as DevUse));

/**
 * The month each firm committed to each site, as the cause ledger recorded it
 * (dev.ts developerLook's "dev.commit" row). A job with no row was started the
 * month it was decided (a teardown or the opening's history): lead 0.
 */
function commitMonths(s: GameState): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of s.why?.ev ?? []) if (e.k === "dev.commit" && e.aid && e.bbl) out.set(`${e.aid}|${e.bbl}`, e.m);
  return out;
}

/**
 * THE DEVELOPMENT TEAM A FIRM CAN FIELD (design D1). Every living firm whose
 * mind builds (mind.build is not "none"); undefined otherwise.
 *
 *  - D [D]: months a slot is held, lead plus build. The median of its own last
 *    three commitments; else the town's over 24 months in its box classes;
 *    else today's lead to a start (dev.ts PLAN_LEAD_M) plus the middle of
 *    BUILD_MONTHS, over its box classes.
 *  - E [D]: (cost - the desk's sized loan) x sponsorShareOf. The median of its
 *    own last three jobs; else the town's jobs started in 24 months; else the
 *    opening's jobs.
 *  - moneyCap [D]: (deployable + equity returning within D) / E; 0 when no job prices E. A seller
 *    counts net sale proceeds less the loan on jobs delivering within D; a
 *    holder counts the cash-out at its takeout, at its target leverage. Both
 *    at its share of the equity. The building's value is its cost at the
 *    yield on cost it broke ground on, over the class's cap rate.
 *  - pencils12 [D]: distinct sites in the last twelve months that passed its
 *    own test: its plans decided, its jobs started and its dev.commit rows;
 *    at least one when its last pencil (lastPencilM, funded or not) or its
 *    founding is inside the year.
 *  - P [D] = max(1, ceil(min(moneyCap, pencils12 x D / 12) / PROJECTS_PER_PM));
 *    slots = P x PROJECTS_PER_PM; N = slots x 12 / D;
 *    L = ceil(N x LOOKS_PER_CLOSE / 12) [S: GKM 2016, rivals.ts].
 */
export function devTeamOf(s: GameState, parcels: ParcelTable | null | undefined, r: Rival): DevTeam | undefined {
  if (r.failedM !== undefined || r.retiredM !== undefined) return undefined;
  const m = mindOf(s, r);
  if (m.build === "none") return undefined;
  const month = s.month;
  const box = m.box.classes;
  const inBox = (k: BuiltClass) => !box || box.includes(k);
  const committedAt = commitMonths(s);
  // Every commitment on record: its month, the months it holds a slot, and whose it is.
  const held: { firm: string | undefined; at: number; D: number; k: BuiltClass }[] = [];
  for (const p of s.cityPlans ?? []) {
    const k = p.lead ?? dominantOf(devMix(p.use as DevUse));
    held.push({ firm: p.firmId, at: p.decidedM, D: (p.breakM - p.decidedM) + midBuild(k), k });
  }
  for (const j of s.cityJobs ?? []) {
    if (j.orphaned) continue;
    const k = jobClass(j);
    const at = committedAt.get(`${j.firmId}|${j.bbl}`) ?? j.startM;
    held.push({ firm: j.firmId, at: Math.min(at, j.startM), D: Math.max(1, j.deliverM - Math.min(at, j.startM)), k });
  }
  const own = held.filter((h) => h.firm === r.id).sort((a, b) => b.at - a.at).slice(0, 3);
  const town = held.filter((h) => h.at >= month - 24 && inBox(h.k));
  let D: number, srcD: DevTeam["srcD"];
  if (own.length) { D = median(own.map((h) => h.D)); srcD = "own"; }
  else if (town.length) { D = median(town.map((h) => h.D)); srcD = "town"; }
  else {
    const ks = (box ?? ["multifamily"]) as BuiltClass[];
    D = median(ks.map((k) => PLAN_LEAD_M[k] + midBuild(k))); srcD = "default";
  }
  D = Math.max(1, D);

  // One scheme's equity: the firm's own cheque at its share of the equity.
  const share = sponsorShareOf(s, r);
  const eqOf = (j: Job) => Math.max(0, (j.cost ?? 0) - (j.commitment ?? 0)) * share;
  const priced = (s.cityJobs ?? []).filter((j) => (j.cost ?? 0) > 0 && !j.orphaned);
  const ownJ = priced.filter((j) => j.firmId === r.id).sort((a, b) => b.startM - a.startM).slice(0, 3);
  const townJ = priced.filter((j) => j.startM >= month - 24 && inBox(jobClass(j)));
  let E: number, srcE: DevTeam["srcE"];
  if (ownJ.length) { E = median(ownJ.map(eqOf)); srcE = "own"; }
  else if (townJ.length) { E = median(townJ.map(eqOf)); srcE = "town"; }
  else if (priced.length) { E = median(priced.map(eqOf)); srcE = "opening"; }
  else { E = NaN; srcE = "none"; }

  // the position reads the team's room (rivals.ts dealRoom); while the team is
  // being sized that read is the one before it (teamFor: none, as before 7.09)
  sizing.add(r.id);
  let pos: ReturnType<typeof positionOf>;
  try { pos = positionOf(s, parcels, r); } finally { sizing.delete(r.id); }
  // Equity coming back within D, at the firm's share.
  let returning = 0;
  for (const j of s.cityJobs ?? []) {
    if (j.firmId !== r.id || j.orphaned || j.repudiatedM !== undefined || j.deliverM > month + D) continue;
    const cost = j.cost ?? 0;
    if (!(cost > 0)) continue;
    const cap = s.econ.capRate?.[jobClass(j)] ?? 0;
    const value = j.yoc && cap > 0 ? cost * (j.yoc / 100) / (cap / 100) : cost;
    const loan = Math.max(j.debt ?? 0, j.commitment ?? 0);
    const back = m.build === "to_sell" ? value - streetSaleCost(value, s) - loan : value * m.ltvTarget - loan;
    returning += Math.max(0, back) * share;
  }
  const deployable = pos.deployable;
  // NO PRICE, NO HIRING (2026-12-05). With no job anywhere to price a
  // scheme's equity this read Infinity, and the team was then sized on its
  // deal flow alone: sites that passed its test whether or not it could fund
  // them. Seed 550991, months 125-159: Desmond & Partners, $365K raised and
  // spent on two sites it never built, went from one manager to three to
  // seven while its account ran from $151K to -$549K on the payroll, and
  // handed both sites back. A shop that cannot say what a scheme will cost
  // it does not staff for more schemes than the one manager it has [D: the
  // floor of P below].
  const moneyCap = E > 0 ? (deployable + returning) / E : 0;

  // The firm's deal flow: sites that passed its own test in the year.
  const since = month - 12;
  const sites = new Set<string>();
  for (const p of s.cityPlans ?? []) if (p.firmId === r.id && p.decidedM > since) sites.add(p.bbl);
  for (const j of s.cityJobs ?? []) if (j.firmId === r.id && j.startM > since) sites.add(j.bbl);
  for (const [key, at] of committedAt) if (at > since && key.startsWith(`${r.id}|`)) sites.add(key.slice(r.id.length + 1));
  for (const x of r.pencils ?? []) if (x.m > since) sites.add(x.bbl);
  let pencils12 = sites.size;
  if (!pencils12 && ((r.lastPencilM ?? -Infinity) > since || (r.bornM ?? -Infinity) > since)) pencils12 = 1;
  const pencilCap = pencils12 * D / 12;

  const P = Math.max(1, Math.ceil(Math.min(moneyCap, pencilCap) / PROJECTS_PER_PM));
  const slots = P * PROJECTS_PER_PM;
  const N = slots * 12 / D;
  const used = (s.cityPlans ?? []).filter((p) => p.firmId === r.id).length
    + (s.cityJobs ?? []).filter((j) => j.firmId === r.id && !j.orphaned).length;
  return {
    D, E, deployable, returning, moneyCap, pencils12, pencilCap, P, slots, used, N,
    L: Math.ceil(N * LOOKS_PER_CLOSE / 12),
    srcD, srcE,
  };
}

/** Firms whose team is being sized right now (devTeamOf reads their position, which asks their room). */
const sizing = new Set<string>();
/** The team as stored on the firm (Rival.devTeam). */
export type StoredDevTeam = NonNullable<Rival["devTeam"]>;
/**
 * SIZE THE TEAM AND KEEP IT (step 7 PR 7.09): at founding, each January and
 * when one of its jobs is taken out or sold — the hiring lag is the year,
 * with no constant for it. Mutates the firm; draws nothing. A firm whose mind
 * does not build has no team.
 */
export function sizeDevTeam(s: GameState, parcels: ParcelTable | null | undefined, r: Rival): StoredDevTeam | undefined {
  const t = devTeamOf(s, parcels, r);
  if (!t) { delete r.devTeam; return undefined; }
  slotMemo.m = -1;
  r.devTeam = { P: t.P, slots: t.slots, L: t.L, D: Math.round(t.D * 10) / 10, E: Number.isFinite(t.E) ? Math.round(t.E) : 0, sizedM: s.month };
  return r.devTeam;
}
/**
 * The month's sizing for every building firm: each January, and any firm not
 * yet sized (a save from before 7.09, a firm coined since). Called once a month
 * before the firms review their sites (dev.ts tickCityGrowth).
 */
export function tickDevTeams(s: GameState, parcels: ParcelTable): void {
  for (const r of s.rivals ?? []) {
    if (r.failedM !== undefined || r.retiredM !== undefined) continue;
    if (!r.devTeam || s.month % 12 === 0) sizeDevTeam(s, parcels, r);
  }
}
/**
 * THE TEAM A READER SEES: the stored one, or — for a firm not yet sized this
 * session (a save, a firm founded since the month began) — the same sizing
 * read off the record without storing it, so a read writes nothing.
 */
export function teamFor(s: GameState, r: Rival): StoredDevTeam | undefined {
  if (r.failedM !== undefined || r.retiredM !== undefined || sizing.has(r.id)) return undefined;
  if (mindOf(s, r).build === "none") return undefined;
  if (r.devTeam) return r.devTeam;
  const t = devTeamOf(s, null, r);
  return t ? { P: t.P, slots: t.slots, L: t.L, D: t.D, E: Number.isFinite(t.E) ? t.E : 0, sizedM: s.month } : undefined;
}
/** A site passed the firm's own development test this month (funded or not): its deal flow (pencils12). Mutates the firm. */
export function notePencil(s: GameState, r: Rival, bbl: string): void {
  r.lastPencilM = s.month;
  const ring = (r.pencils ??= []).filter((x) => x.m > s.month - 12 && x.bbl !== bbl);
  ring.push({ m: s.month, bbl });
  r.pencils = ring;
}
/**
 * The schemes a firm's team holds in month `at` (D1: from commitment to
 * delivery): its plans not yet started and its jobs not yet delivered by
 * then. `exceptBbl` is the scheme being asked about.
 */
export function teamHeld(s: GameState, r: Rival, at = s.month, exceptBbl?: string): number {
  let n = 0;
  for (const p of s.cityPlans ?? []) if (p.firmId === r.id && p.bbl !== exceptBbl) n++;
  for (const j of s.cityJobs ?? []) if (j.firmId === r.id && !j.orphaned && j.bbl !== exceptBbl && j.deliverM > at) n++;
  return n;
}
/**
 * PLACES FREE IN THE DEVELOPMENT TEAM in month `at` (step 7 PR 7.09): slots
 * less the schemes it holds then. A builder's land room on the tape and its
 * starts read this, as an acquisition team's deals read rivals.ts dealRoom.
 * Infinity for a firm with no team is never returned: no team, no room.
 */
export function devRoom(s: GameState, r: Rival, at = s.month, exceptBbl?: string): number {
  const t = teamFor(s, r);
  if (!t) return 0;
  return t.slots - teamHeld(s, r, at, exceptBbl);
}

/**
 * WHETHER A FIRM HAS A FREE PLACE IN ITS DEVELOPMENT TEAM (step 7 PR 7.13):
 * used < slots. A firm with no development team (its mind does not build)
 * has none. The street's read of a scheme (rivals.ts streetRead, dev.ts
 * townBuilderRead) asks it of every firm, so it is kept per firm for the
 * month while the plans and jobs on file are the same arrays; it writes
 * nothing to the state. Since 7.09 the slots are the team as stored.
 */
let slotMemo: { s: GameState | null; m: number; plans: unknown; jobs: unknown; np: number; nj: number; at: Map<string, boolean> } = { s: null, m: -1, plans: null, jobs: null, np: -1, nj: -1, at: new Map() };
export function hasFreeSlot(s: GameState, r: Rival): boolean {
  const np = s.cityPlans?.length ?? 0, nj = s.cityJobs?.length ?? 0;
  if (slotMemo.s !== s || slotMemo.m !== s.month || slotMemo.plans !== s.cityPlans || slotMemo.jobs !== s.cityJobs || slotMemo.np !== np || slotMemo.nj !== nj) {
    slotMemo = { s, m: s.month, plans: s.cityPlans, jobs: s.cityJobs, np, nj, at: new Map() };
  }
  const hit = slotMemo.at.get(r.id);
  if (hit !== undefined && !memoCheck.on) return hit;
  const free = devRoom(s, r) > 0;
  if (hit !== undefined && hit !== free) throw new Error(`MEMO_CHECK hasFreeSlot ${r.id} month ${s.month}: memo ${hit}, fresh ${free}`);
  slotMemo.at.set(r.id, free);
  return free;
}
