// THE BUILDING'S OWN RENT, READ FROM ITS OWN LEASES (2026-12-12).
//
// The market rent every appraiser, buyer and lender reads for a building
// (value.ts useRentPsfYr) is a model: the town's rent index for the class,
// moved by the building's address, plate, quality and condition. Measured
// (tools/playtest/rent-components.mjs, new leases only, 2 seeds x 15 years),
// it is right on the class: new leases sign a mean of -2% to +3.5% off it in
// logs. It is not right on the building. Buildings differ from it in ways
// that last, and by more than one deal differs from the next in the same
// building:
//
//   log(signed effective / model)   between buildings   within a building
//   retail                          sd 0.16-0.17        sd 0.11-0.13
//   office                          sd 0.14-0.15        sd 0.15-0.17
//   industrial                      sd 0.08             sd 0.09
//
// and a building's premium in one three-year window correlates with the
// next 0.56-0.66 on shops, 0.44-0.47 on sheds and 0.21-0.26 on offices.
// Some of it is a shop's walk-ins, which tenants pay for (tenantMarket.ts
// footFactor) and the model's market rent does not carry; measured, that is
// 30-50% of a shop's premium and the rest is the building's too.
//
// So the appraiser does what the Appraisal Institute says an appraiser does
// with a subject's own recent leases: reads them as the best comparables
// there are, weighted by how much evidence they are against what the model
// already says (The Appraisal of Real Estate, the income approach's market
// rent analysis: recent arm's-length leases in the subject itself are among
// the best comparables, adjusted for their terms) [S, paraphrased].
// A credibility read, the land comps' and the rent index's own method
// (tenantMarket.ts filteredReadOut): the building's premium y, in logs, with
// its uncertainty P; a new lease moves it by K = P / (P + R), R the deal's own
// noise; between leases it fades toward the model at the class's measured
// persistence and its uncertainty grows back toward the between-building
// spread. No lease, no read: the model stands.
//
// RENEWALS ARE NOT EVIDENCE: a sitting tenant is priced off the market it is
// offered (tenantMarket.ts readOut sets them apart for the same reason).

import type { Econ } from "./types";
import type { Comm } from "./tenantMarket";

/**
 * The read's terms by class, measured on the engine's own leases
 * (tools/playtest/rent-components.mjs; seeds 4242, 12007; 180 months)
 * [M: measured; re-measure with that probe when the letting changes]:
 * - `pb`: the between-building variance of the premium (its spread when
 *   nothing is known about the building), log units squared;
 * - `r`: one new lease's own noise about the building's premium;
 * - `rho`: the premium's persistence a year (AR(1)); from the three- and
 *   six-year window correlations, divided by the window means' reliability
 *   (pb / (pb + r) at about one lease a window).
 */
export const SUBJECT_TERMS: Record<Comm, { pb: number; r: number; rho: number }> = {
  retail: { pb: 0.168 * 0.168, r: 0.118 * 0.118, rho: 0.93 },
  office: { pb: 0.146 * 0.146, r: 0.160 * 0.160, rho: 0.875 },
  industrial: { pb: 0.078 * 0.078, r: 0.094 * 0.094, rho: 0.95 },
};

/** One building's read on one use: the premium in logs, its variance, the month it was last moved. */
export interface SubjectRead { y: number; P: number; m: number }

/** The read carried forward `dm` months: the premium fades toward the model, its variance back toward the spread. */
function carry(t: { pb: number; rho: number }, y: number, P: number, dm: number): { y: number; P: number } {
  const a = Math.pow(t.rho, Math.max(0, dm) / 12);
  return { y: y * a, P: P * a * a + t.pb * (1 - a * a) };
}

/**
 * A NEW LEASE SIGNED: `eff` the effective rent it signed at (face over the
 * paid share, tenantMarket.ts paidShare), `mkt` the model's effective market
 * rent for that building and use the month it signed (useRentPsfYr). Moves
 * the building's read by how much evidence one lease is.
 */
export function noteSubjectRent(e: Econ, bbl: string, k: Comm, m: number, eff: number, mkt: number): void {
  if (!(eff > 0) || !(mkt > 0)) return;
  const t = SUBJECT_TERMS[k];
  const by = ((e.subjRent ??= {})[bbl] ??= {});
  const was = by[k];
  const c = was ? carry(t, was.y, was.P, m - was.m) : { y: 0, P: t.pb };
  const K = c.P / (c.P + t.r);
  const y = c.y + K * (Math.log(eff / mkt) - c.y);
  by[k] = { y: +y.toFixed(5), P: +((1 - K) * c.P).toFixed(6), m };
}

/** The building's rent against the model's for this use, today: exp(premium), 1 with no lease on record. */
export function subjectRentMult(e: Econ, bbl: string, k: string, m: number): number {
  const was = e.subjRent?.[bbl]?.[k as Comm];
  if (!was) return 1;
  const t = SUBJECT_TERMS[k as Comm];
  if (!t) return 1;
  return Math.exp(carry(t, was.y, was.P, m - was.m).y);
}
