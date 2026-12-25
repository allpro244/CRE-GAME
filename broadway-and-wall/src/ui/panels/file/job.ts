/**
 * ONE READ OF A RUNNING JOB (ui-revamp/BUILD_DESK_PLAN.md row 4.1).
 *
 * The property file's job bench and Deals' "Building" table both show a
 * construction job, and they read it here so they cannot disagree. Every
 * figure is a field the engine keeps on the `Development` record (types.ts)
 * or a difference of two of them; nothing is estimated and nothing looks
 * ahead. A read of the game; it changes nothing.
 */
import type { Development, DevSetback, GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { resolveRec } from "@/iface/gen/value";
import { MINI_PERM_IO_M, MINI_PERM_TERM_M } from "@/shared/dev";
import { contractorName } from "@/iface/gen/contractors";

export interface JobRead {
  d: Development;
  bbl: string;
  address: string;
  /** the budget as it stands today, overruns and escalation included */
  budget: number;
  /** paid to the builder so far */
  spent: number;
  /** your equity paid in, of your share of the budget */
  equityIn: number; equityOf: number;
  /** of what you paid in, the part still held for the builder */
  waiting: number;
  /** the construction loan: what is owed on it (draws and the interest added to it) of what the lender promised; null when you build with your own money */
  loan: { owed: number; of: number; ratePct: number; lender: string | null } | null;
  /** the lender was closed mid-job and has stopped funding; `replaceM` is when another bank could close in its place */
  stalled: boolean; replaceM: number | null;
  /** interest paid out of the reserve inside the loan, of the reserve */
  reserveUsed: number; reserveOf: number;
  /** change orders paid out of the contingency, of the contingency held */
  contingencyUsed: number; contingencyOf: number;
  startM: number;
  deliverM: number;
  /** the delivery month promised when ground broke */
  promisedM: number;
  /** months the delivery has slipped since (0 when on programme) */
  slipM: number;
  /** how many things have gone wrong on site */
  setbacks: number;
  /** Each setback, dated, newest first. Null on a job begun before the engine kept the list: the count is all there is. */
  setbackList: DevSetback[] | null;
  /** share of the schedule behind it, 0-1 */
  done: number;
  /** the general contractor's name, and its bid's markup over direct cost (a share) */
  gc: string | null; gcBid: number | null;
  /** feet let before it opens, and each deal */
  preletSf: number;
  prelets: NonNullable<Development["signed"]>;
  /** the last time the job asked you for more money than planned */
  lastCall: { amount: number; m: number } | null;
  /** with a loan: when the takeout stops being interest-only, and when it falls due (dev.ts deliver) */
  ioEndsM: number | null; dueM: number | null;
  /** 95% leased, as your study had it when ground broke, counted from the delivery month as it stands */
  leasedM: number | null;
}

export function jobRead(game: GameState, parcels: ParcelTable, d: Development): JobRead {
  const promisedM = d.startM + d.baseMonths;
  const signed = d.signed ?? [];
  const borrowed = d.commitment > 0;
  return {
    d, bbl: d.bbl,
    address: resolveRec(parcels, game, d.bbl)?.address ?? parcels[d.bbl]?.address ?? d.bbl,
    budget: d.costTotal,
    // on day one your opening cash is counted as put in, but it is still held for the builder, not paid
    spent: d.buildSpent ?? Math.max(0, d.equitySpent - (d.equityPrefunded ?? 0) + d.drawn),
    equityIn: d.equitySpent, equityOf: Math.max(d.equitySpent, d.equityBudget), waiting: d.equityPrefunded ?? 0,
    loan: borrowed ? { owed: d.loanBalance, of: d.commitment, ratePct: d.ratePct, lender: d.lender ?? null } : null,
    stalled: d.repudiatedM !== undefined, replaceM: d.replaceM ?? null,
    reserveUsed: d.reserveUsed, reserveOf: d.interestReserve,
    contingencyUsed: d.contingencyUsed, contingencyOf: d.contingency,
    startM: d.startM, deliverM: d.deliverM, promisedM, slipM: Math.max(0, d.deliverM - promisedM),
    setbacks: d.events,
    setbackList: d.setbackLog ? [...d.setbackLog].reverse() : null,
    done: Math.max(0, Math.min(1, (game.month - d.startM) / Math.max(1, d.deliverM - d.startM))),
    gc: contractorName(game.econ, d.gc),
    gcBid: d.gcBid ?? null,
    preletSf: signed.reduce((a, x) => a + x.sf, 0), prelets: signed,
    lastCall: (d.lastCapitalCall ?? 0) > 0 && d.lastCapitalCallM !== undefined ? { amount: d.lastCapitalCall!, m: d.lastCapitalCallM } : null,
    ioEndsM: borrowed ? d.deliverM + MINI_PERM_IO_M : null,
    dueM: borrowed ? d.deliverM + MINI_PERM_TERM_M : null,
    leasedM: d.said?.study?.leaseUpM !== undefined ? d.deliverM + d.said.study.leaseUpM : null,
  };
}

/** A share as a whole percent, or None where there is nothing to take a share of. */
export const shareOf = (n: number, of: number) => (of > 0 ? `${Math.round((n / of) * 100)}%` : "None");

/** Whether a job has commercial space to pre-let: the engine's own test (devlease.rs job_lets). */
export const jobLets = (d: Development) => !d.bts && ((d.mix.office ?? 0) > 0 || (d.mix.retail ?? 0) > 0 || (d.mix.industrial ?? 0) > 0);
