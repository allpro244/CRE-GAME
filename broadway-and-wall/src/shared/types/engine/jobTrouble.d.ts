import type { GameState } from "./types";
type Job = NonNullable<GameState["cityJobs"]>[number];
/**
 * WHAT IS WRONG WITH A CONSTRUCTION JOB, IN WORDS (owner, 2026-12-01: "when a
 * construction project stops, when you hover over it and click on it, make it
 * tell you that it's in trouble"). Read off the job's own record and its
 * sponsor's: the sponsor gone (an orphaned frame, and whether the receiver
 * has it on the market), the construction lender seized and draws stopped,
 * a missed draw or interest payment (the lender letting it slip while the
 * sponsor catches up), the sponsor itself behind on its debt, the delivery
 * queue marking it stalled, or the opening date passed. Null when the job is
 * running.
 */
export declare function jobTrouble(g: GameState, j: Job): {
    label: string;
    why: string;
} | null;
export {};
