// Moved from src/engine/dev.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.
import type { CapProgram } from "@/shared/engineTypes";

/**
 * THE TERM YOU SHOP. Build-to-suit paper runs long because the building is
 * drawn around one occupier: 15 years is the short end a lender will treat as
 * a credit lease, and 50 is the long end of ground-up net lease (big-box,
 * distribution, headquarters with the options folded in). The developer names
 * it on the listing; the anchor who signs, signs for it.
 * [S~] BTS net leases run 10-20 years, most often 15-20 (W. P. Carey, "Commercial
 * lease types explained"; Lev, "Build-to-suit"); ground leases 50-99 years
 * (Holland & Knight, "Ground Leases", 2025), so 50 is the short end of those.
 */
export const BTS_TERM_MIN_Y = 15;

export const BTS_TERM_MAX_Y = 50;

/**
 * THE TAKEOUT'S CLOCK (deliver, below): the construction loan rolls into a
 * mini-perm that is interest-only for two years and falls due in five, the
 * three-plus-two or five-year construction takeout of the term sheets [S~:
 * construction and mini-perm term sheets, as TAKEOUT_LEASE_M in proforma.ts].
 * Named so the job's calendar reads the same months the delivery writes.
 */
export const MINI_PERM_IO_M = 24;
/** What the takeout loan costs over its index, points a year (the engine's: engine-rs devmonth.rs). Closed commercial
 *  mortgage spreads averaged 183 bp in Q2 2024 (CBRE, Q2 2024 lending momentum release); a mini-perm on a fresh building
 *  prices a little over [S~]. */
export const MINI_PERM_SPREAD = 2.1;

export const MINI_PERM_TERM_M = 60;

/**
 * ONE JOB PER PART (BUILDING_QUALITY_PLAN.md PR 8). A job replaces its part:
 * when it is done the part is new (value.ts partNew), whatever state it was in.
 * Prices stay as they were, a foot of building at the cost index (owner,
 * 2026-12-14: keep it simple); the roof is new and is priced a foot of ROOF,
 * the building's footprint, so it is cheap on a tower and a big share of a
 * warehouse. The id "systems" stays for the mechanicals (saves and plantSave
 * read it).
 * Roof: commercial low-slope re-roofing, tear-off with new membrane and
 * insulation, runs about $10-18 a foot of roof in 2020s US cost guides
 * (RSMeans; NRCA) [S~]; the other three as before.
 */
export type PartJob = { id: string; untilM: number; grade?: number };
/** The parts being replaced on a building, side by side (engine-rs parts.rs jobs_on). */
export const jobsOn = (h: { program?: PartJob; programsAlso?: PartJob[] } | undefined): PartJob[] => [...(h?.program ? [h.program] : []), ...(h?.programsAlso ?? [])];
export const PROGRAMS: CapProgram[] = [
  // What each job does to a building is computed, not written here: programEffect.
  { id: "roof", label: "Roof", part: "roof", costPsf: 14, months: 3, blurb: "a new roof: membrane, insulation, drains" },
  { id: "facade", label: "Facade", part: "facade", costPsf: 30, months: 6, blurb: "the building's skin: masonry, windows, sealants" },
  { id: "systems", label: "Systems", part: "mech", costPsf: 22, months: 6, blurb: "heating, cooling, lifts and wiring" },
  { id: "lobby", label: "Lobby", part: "lobby", costPsf: 14, months: 3, blurb: "lobby and common areas" },
];
