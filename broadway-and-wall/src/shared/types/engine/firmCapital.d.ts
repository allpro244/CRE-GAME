/**
 * FIRM CAPITAL — what the firm has earned as an institution.
 *
 * Not XP. Not a skill tree. A readout of institutional standing already earned
 * in lender relationships, clean exits, the book, and whether a vehicle is
 * live. It is a readout only: nothing in the economy reads it. There are no
 * people in this game (owner decision, ECONOMY.md "Firms only"), so standing
 * belongs to the firm.
 */
import type { GameState } from "./types";
/** Labels only — keep in sync with MILESTONES in sim.ts (avoids an import cycle with sim.ts). */
export declare const MILESTONE_LABELS: Record<string, string>;
export interface FirmPillar {
    id: string;
    label: string;
    /** 0..1 contribution toward maturity. */
    score: number;
    detail: string;
}
export interface FirmCapital {
    /** Integer 0–5 for UI. */
    tier: number;
    label: string;
    /** 0..1 continuous maturity. */
    score: number;
    pillars: FirmPillar[];
    milestonesHit: number;
    milestonesTotal: number;
}
export declare const TIER_LABEL: readonly ["Startup shop", "Known locally", "Established firm", "Institutional name", "City fixture", "Legacy house"];
/**
 * Pure readout — no RNG, no mutation. Safe on every render.
 */
export declare function firmCapital(s: GameState): FirmCapital;
/** Named milestones already struck — for the firm's standing panel. */
export declare function firmMilestonesHit(s: GameState): {
    id: string;
    label: string;
    atM: number;
}[];
/** Next milestone label not yet stamped (coaching line). */
export declare function nextFirmMilestone(s: GameState): {
    id: string;
    label: string;
} | null;
