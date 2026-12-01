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
export function jobTrouble(g: GameState, j: Job): { label: string; why: string } | null {
  const firm = j.firmId ? (g.rivals ?? []).find((r) => r.id === j.firmId) : undefined;
  if (j.orphaned || firm?.failedM !== undefined) {
    return j.listedM !== undefined
      ? { label: "Stalled · for sale", why: "The developer failed. Work stopped, and the receiver has put the half-built frame on the market. A buyer takes it as it stands and pays to finish it." }
      : { label: "Stalled", why: "The developer failed. Work stopped and the frame is standing empty until a buyer takes it over." };
  }
  if (j.repudiatedM !== undefined) {
    return { label: "Loan cut off", why: `The construction lender${j.lender ? ` (${j.lender})` : ""} was seized and stopped funding draws. The developer has to carry the work from its own cash or the contractor walks off.` };
  }
  if (j.slipCash !== undefined) {
    return { label: "Behind on draws", why: `${firm ? firm.name : "The developer"} missed a construction draw or an interest payment. The lender is letting the schedule slip while it catches up; if it falls further behind, work stops.` };
  }
  if (firm?.stressMs) {
    return { label: "Developer in trouble", why: `${firm.name} is ${firm.stressMs} month${firm.stressMs === 1 ? "" : "s"} behind on its debt. The job is still going, but the firm may not be able to finish it.` };
  }
  const q = (g.econ.deliveryQueue ?? []).find((p) => p.bbl === j.bbl && p.status === "stalled");
  if (q) return { label: "Stalled", why: "Work on site has stopped and the opening date is on hold." };
  if (j.deliverM <= g.month) return { label: "Overdue", why: "It was due to open and has not." };
  return null;
}
