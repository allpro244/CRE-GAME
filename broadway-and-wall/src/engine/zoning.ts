// ZONING IS NOT A CONSTANT.
//
// `farMaxComm` and `farMaxRes` were stamped on at generation and never moved
// again, for a hundred years, in a city that grew from half-empty to built
// out. That is the least realistic thing left in the model: a rezoning is the
// largest single value event that can happen to a piece of dirt — larger than
// any building you would put on it — and there was no such thing.
//
// USE is free: any lot may host any use (value.ts zonePermits), outside the
// region's R-1/R-2 plats. DENSITY is zoned: every lot carries an FAR limit
// (farMaxComm / farMaxRes), and the variance desk below hears applications
// for more.
//
// Three mechanisms, and they are deliberately different in who drives them:
//
//   REZONING   — the CITY acts, on districts, over years. Not modelled on
//                the island: the plan commission that upzoned districts was
//                the region map's (removed from the game 2026-12-08), and the
//                district walk that used to live in this file is gone too.
//   VARIANCE   — YOU act, on one site. Lawyers, hearings, months of waiting
//                and a board that refuses unless the findings are made (need,
//                character, minimum relief — decideVariance, no dice). This is the natural partner to
//                assembling a site: you put the lots together, then you go
//                and ask for the envelope that makes them worth putting
//                together.
//   LANDMARK   — the city acts, on ONE BUILDING, and it is not a gift. The
//                redevelopment option is gone permanently; what you get back
//                is a building people care about, at a rent premium, that you
//                are no longer allowed to knock down.
import type { ParcelTable } from "@/data/types";
import type { GameState, VarianceApplication } from "./types";
import { monthLabel, cloneState} from "./types";
import { hash01 } from "./hash";
import { resolveRec, resolveRecBare, nearbyLots, landValue, demandLinear, landRead, landReadAsIf, residualScheme, envelopeRealisation, marketAppraisal, initialCondition, holdingNOIYr, noiYr, assessedValue, ASSESS_RATIO } from "./value";
import { ownerOf } from "./rivals";
import { mleg, rk } from "./types";
import { recordPropertyEvent } from "./history";
import { spendable, fundAndBook } from "./credit";
import { money } from "./money";
import { deskRiskView } from "./debt";
import { normCdf } from "./negotiation";

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** How far a district's envelope can be moved, either way, over a century. */
// A district can be held down but not gutted: repeated downzonings were
// taking whole neighbourhoods to 57% of their original envelope, which is not
// planning, it is demolition by paperwork.
export const FAR_FLOOR = 0.72;
/** District envelope can reach ~gen cap as the city densifies — was 2.6× (~year 50 plateau). */
// EXPORTED BECAUSE TWO OTHER FILES BOUND THIS QUANTITY AND BOTH HAD GONE
// STALE. When the ceiling moved 2.6 -> 3.8 the invariant in invariants.ts went
// on refusing anything over 3 — so the engine could legally reach a state its
// own gate called impossible, and only a run longer than the gate's 120-month
// horizon would have found it — and test/zoning.mjs went on asserting a 2.6
// band that the engine had stopped promising. A bound restated in three places
// is the same number with three answers; there is one now, and it lives here
// with the process that enforces it.
export const FAR_CEIL = 3.8;

// ------------------------------------------------------------------ rezoning

/**
 * NOTHING TO DO HERE. Use is unzoned (value.ts zonePermits); density is not —
 * every lot carries an FAR limit. District rezoning is not modelled (it was
 * the removed region map's plan commission); the walk, the manufacturing map
 * and its reverse that lived here are gone. This no-op stays because the
 * planning tick below calls it. resolveRec still applies an old save's
 * `zoneAdj` and `zoneUse`.
 */
export function tickZoning(s: GameState, parcels: ParcelTable, bbls: string[]) {
  void s; void parcels; void bbls;
}

// ------------------------------------------------------------------ variance

function pendingVariances(s: GameState): Record<string, VarianceApplication> {
  if (s.varianceApps) return s.varianceApps;
  return s.varianceApp ? { [s.varianceApp.bbl]: s.varianceApp } : {};
}

/** What an application costs, how long it takes, and what it asks for (no findings: see varianceQuote). */
function quoteCore(s: GameState, parcels: ParcelTable, bbl: string, targetFar?: number) {
  const rec = resolveRec(parcels, s, bbl);
  if (!rec || !rec.lotArea) return null;
  if (s.landmarks?.[bbl] !== undefined) return null;
  const land = landValue(rec, s.econ);
  // the envelope the site has; the application's bounds start from at least 2 FAR
  const env = Math.max(rec.farMaxComm, rec.farMaxRes);
  const current = Math.max(env, 2);
  // ONE APPLICATION ASKS FOR A TENTH MORE AT LEAST AND THREE TIMES THE
  // CURRENT ENVELOPE AT MOST. Returned with the quote so the panel's slider
  // reads these bounds instead of restating them.
  const minTarget = current * 1.10;
  const maxTarget = current * 3;
  if (maxTarget <= current + 0.05) return null;
  const target = clamp(
    Number.isFinite(targetFar as number) ? (targetFar as number) : current * 1.34,
    minTarget,
    maxTarget,
  );
  const askShare = target / current - 1;
  const baseCost = hearingCounsel(s, land);
  // Bigger asks draw more design work, opposition and hearing time, but not
  // linearly: the same survey, counsel and environmental record serve the
  // whole application. The old +34% request is the pivot and prices exactly as
  // before.
  const scale = Math.sqrt(askShare / 0.34);
  // Prior relief is allowed — the board can bend again — but each FAR already
  // won makes the next hearing longer and more expensive. There is no absolute
  // city ceiling on the envelope since 2026-10-12 (value.ts resolveRec, NO
  // CEILING ON THE ENVELOPE): one application may ask up to three times the
  // current envelope (maxTarget; current already includes past variances).
  // What stops a patient refile loop now is the board's own findings
  // (varianceFindings): relief only to the scheme that needs it, only to the
  // density the block already carries, and none while earlier relief sits
  // unbuilt.
  const already = s.variance?.[bbl] ?? 0;
  const priorCost = already > 0 ? 1.35 + 0.12 * already : 1;
  const cost = Math.round(baseCost * scale * priorCost);
  const months = Math.round(9 + 6 * scale + (already > 0 ? 3 : 0));
  // WHAT IS ASKED IS THE STEP FROM THE ENVELOPE THE SITE HAS to the target —
  // the additive grant resolveRec applies once won (s.variance). It was
  // measured from `current`, floored at 2, so on a lot under 2 FAR a grant
  // fell short of its own target by the difference (no lot of the opening
  // towns is under 2 FAR; a downzoned one can be).
  const grant = +(target - env).toFixed(2);
  return { rec, cost, months, grant, envFar: env, targetFar: +target.toFixed(2), currentFar: current, minFar: minTarget, maxFar: maxTarget };
}

/** The builder's read of a site at its envelope and at the envelope asked for (varianceUse), with the scheme the asked envelope buys. */
/**
 * The builder's read at today's rents, or — with `rentMult` — at rents that
 * many times today's (approvalChance: the market the board may hear the case
 * in). The residuals are the same pro forma at those rents (value.ts
 * residualScheme, which at 1 is landRead's builder figure); what stands moves
 * with its income, so its appraisal scales with the rent.
 */
function useCore(s: GameState, parcels: ParcelTable, bbl: string, q: NonNullable<ReturnType<typeof quoteCore>>, rentMult = 1, standing?: number) {
  const rec = q.rec;
  // the same additive grant resolveRec applies once it is won (s.variance)
  const recAt = { ...rec, farMaxComm: +(rec.farMaxComm + q.grant).toFixed(2), farMaxRes: +(rec.farMaxRes + q.grant).toFixed(2) };
  const usable = (r: typeof rec) => envelopeRealisation(r) * Math.max(r.farMaxComm, r.farMaxRes);
  const dirt = rec.class === "land" || !rec.bldgArea;
  const today = rentMult === 1;
  const residualNowPsf = today ? landRead(rec, s.econ).builder : residualScheme(rec, s.econ, rentMult)?.psf ?? 0;
  const readAt = today ? landReadAsIf(recAt, s.econ) : { scheme: residualScheme(recAt, s.econ, rentMult) };
  const residualAtPsf = today ? (readAt as ReturnType<typeof landReadAsIf>).builder : readAt.scheme?.psf ?? 0;
  const standingPsf = dirt ? 0
    : (standing ?? marketAppraisal(s, rec, bbl, s.holdings[bbl]?.condition ?? initialCondition(rec), parcels) / Math.max(1, rec.lotArea)) * rentMult;
  return {
    builtFar: rec.lotArea > 0 ? rec.bldgArea / rec.lotArea : 0,
    usableNow: usable(rec), usableAt: usable(recAt),
    residualNowPsf, residualAtPsf, standingPsf, dirt,
    adds: residualAtPsf > Math.max(residualNowPsf, standingPsf),
    schemeAt: readAt.scheme,
  };
}

/**
 * Lawyers, an architect, an expediter, and a year of hearings. It scales
 * with what is at stake, because so do the objectors. One figure for every
 * land-use hearing the city holds: a variance before the board, and a
 * landmark designation contested before the commission.
 */
export function hearingCounsel(s: GameState, land: number): number {
  return Math.max(120_000, land * 0.035) * s.econ.costIdx;
}

/** What it costs to try, how long the board takes, and what counsel reads the board's findings to be today (varianceFindings). */
export function varianceQuote(
  s: GameState, parcels: ParcelTable, bbl: string, targetFar?: number,
) {
  const q = quoteCore(s, parcels, bbl, targetFar);
  if (!q) return null;
  const { rec: _rec, ...out } = q;
  void _rec;
  return { ...out, findings: findingsOf(s, parcels, bbl, q, useCore(s, parcels, bbl, q)) };
}

/**
 * WHETHER A GRANT WOULD CHANGE WHAT ANYONE BUILDS HERE (playtest F17,
 * 2026-11-27). The desk offered a variance on every owned lot, including a
 * building using 18% of a 31-FAR envelope whose builder's residual was the same
 * $24/sf of lot at three times that envelope, against $1,012/sf of lot for
 * what stands (seed 12007, month 0, 1 Concord Ave) — a fee for an entitlement
 * nobody would use. At month 0 no lot of that seed gains from one at 1.5x or
 * 3x (0 of 400 built, 0 of 417 vacant): the best schemes are held to a few
 * storeys by the skyline (value.ts residualCore, heightCapFloors) far under
 * envelopes of 2-37 FAR. Where the envelope does bind, it says so.
 * This is a read, not a rule: the player may still file.
 *
 * A grant adds something TODAY only if, at the envelope asked for, a builder
 * would pay more for the site than it is worth now — as dirt (the builder's
 * residual at the envelope it has) or with what stands on it (the appraisal
 * per foot of lot, the same comparison the property file's rebuild card makes,
 * ParcelDesk). No threshold. The builder's residual, not the reconciled land
 * price: the price also weighs comps and the opening seed per unit of usable
 * envelope, so it is not a read of what the extra FAR would let someone build.
 */
export function varianceUse(s: GameState, parcels: ParcelTable, bbl: string, targetFar?: number) {
  const q = quoteCore(s, parcels, bbl, targetFar);
  if (!q) return null;
  const { schemeAt: _scheme, ...u } = useCore(s, parcels, bbl, q);
  void _scheme;
  return u;
}

/** Why the board decided as it did (varianceFindings). */
export type VarianceWhy = "granted" | "need" | "neighbourhood" | "prior" | "nil";

function findingsOf(
  s: GameState, parcels: ParcelTable, bbl: string,
  q: NonNullable<ReturnType<typeof quoteCore>>, use: ReturnType<typeof useCore>,
  area?: { areaBuiltFar: number; areaZonedFar: number },
) {
  const rec = q.rec;
  const current = q.currentFar, env = q.envFar;
  // (a)/(b) NEED: no reasonable return at the envelope the site has — the
  // builder would pay more for it at the envelope asked for (varianceUse).
  const need = use.adds;
  // (e) MINIMUM RELIEF: the board grants what the best scheme at the asked
  // envelope builds (its floor area over the lot), not the ask.
  const grantTo = +Math.min(q.targetFar, Math.max(env, use.schemeAt?.usable ?? env)).toFixed(2);
  // (c) CHARACTER: the relief would not alter the neighbourhood — the area
  // already carries that density, built or zoned. The context is every other
  // lot within a few streets (the cornice datum's neighbourhood, value.ts
  // nearbyLots), each weighted by its distance, and on each the denser of
  // what stands (floor area over lot) and what it may build as of right (its
  // envelope without any variance of its own).
  //
  // IT READ ONLY THE DENSEST OTHER BUILDING ON THE BLOCK, AND NO PRIME LOT
  // COULD EVER PASS (2026-12-11). A grant is at least the site's own
  // envelope, and nothing can be built over an envelope without a variance,
  // so the block's densest building sat under it for good: the core is zoned
  // 33-37.5 FAR, the densest building in the city was 12.6, and on seed 12007
  // 0 of 1,473 lots had a block that carried even 1.1x their envelope. The
  // test could pass only where a neighbour stood over this lot's own
  // envelope. The board's question [S: NYC Zoning Resolution §72-21(c)] is the
  // neighbourhood's character, and a district's zoning is part of it: a lot
  // zoned under the district across the street asks to be what is allowed a
  // few doors down — the classic case for relief. Above everything the area
  // allows, only what already stands there can make the case.
  let areaBuiltFar = area?.areaBuiltFar ?? 0, areaZonedFar = area?.areaZonedFar ?? 0;
  if (!area) for (const { bbl: b, w } of nearbyLots(parcels, rec.block)) {
    if (b === bbl) continue;
    const r = resolveRecBare(parcels, s, b);
    if (!r || !(r.lotArea > 0)) continue;
    if (r.class !== "land" && r.bldgArea > 0) areaBuiltFar = Math.max(areaBuiltFar, (r.bldgArea / r.lotArea) * w);
    if (s.landmarks?.[b] === undefined) {
      const own = s.variance?.[b] ?? 0;
      areaZonedFar = Math.max(areaZonedFar, Math.max(r.farMaxComm, r.farMaxRes, 0) * w - own * w);
    }
  }
  const areaFar = Math.max(areaBuiltFar, areaZonedFar);
  const character = grantTo <= areaFar;
  // (d) NOT SELF-CREATED: relief already won here and not built.
  const priorUnused = (s.variance?.[bbl] ?? 0) > 0 && use.builtFar < current * envelopeRealisation(rec);
  const grant = +Math.max(0, grantTo - env).toFixed(2);
  // A scheme that needs no more than the envelope has is refused for that,
  // not for the block's character (the read would name a density nobody asked for).
  const why: VarianceWhy = !need ? "need" : priorUnused ? "prior" : !(grant > 0) ? "nil" : !character ? "neighbourhood" : "granted";
  const granted = why === "granted";
  return { need, grantTo, grant: granted ? grant : 0, areaFar: +areaFar.toFixed(2), areaBuiltFar: +areaBuiltFar.toFixed(2), areaZonedFar: +areaZonedFar.toFixed(2), character, priorUnused, granted, why };
}

/**
 * THE BOARD DECIDES ON FINDINGS (2026-11-28, playtest wave 2). The verdict
 * was a coin, `rng(s) < odds`, with odds a shape — 0.30 plus the street's
 * demand, times exp(-1.1) per unit of ask over a third, times exp(-0.55) per
 * FAR already won — drawn on the economy's own random stream, so a planning
 * hearing moved the macro path. The same application on the same record went
 * true/false/true/true/false/false under six stream states (seed 12007).
 * A board of standards and appeals is quasi-judicial: it grants a variance
 * when the applicant proves the statutory findings, and denies it otherwise
 * [S: NYC Zoning Resolution §72-21, findings (a)-(e); NY Town Law §267-b and
 * Village Law §7-712-b(3), the area-variance balancing test]. Everything those
 * findings ask is already in the model, so the board computes them:
 *  - need (a, b): without relief no reasonable return — at the envelope asked
 *    for a builder would pay more for the site than it is worth now
 *    (varianceUse);
 *  - character (c): the relief would not alter the neighbourhood — the area
 *    within a few streets already carries the density, built or zoned as of
 *    right (findingsOf);
 *  - not self-created (d): no relief already won here and left unbuilt;
 *  - minimum relief (e): the board grants what the best scheme at the asked
 *    envelope builds, which may be less than the ask.
 * Politics is not modelled here, and on purpose: the political channel is the
 * plan commission's district rezoning (not modelled on the island), not the
 * quasi-judicial board. No residual draw remains — nothing the board weighs is
 * something the model must leave to chance. Counsel's read at filing is the
 * same computation on today's record; the hearing recomputes it on the record
 * as heard.
 */
export function varianceFindings(s: GameState, parcels: ParcelTable, bbl: string, targetFar?: number) {
  const q = quoteCore(s, parcels, bbl, targetFar);
  if (!q) return null;
  return findingsOf(s, parcels, bbl, q, useCore(s, parcels, bbl, q));
}

/**
 * THE CHANCE THE BOARD GRANTS IT, IN PER CENT (owner, 2026-12-13: "a
 * probability of getting a zoning approved").
 *
 * The board draws nothing: it decides on its findings, on the record as it
 * stands on the day it sits (varianceFindings). So the chance is not a coin
 * the engine flips but counsel's uncertainty about that record. Of the four
 * findings, only need and minimum relief move with the market — whether a
 * builder would pay more for the site at the envelope asked for than at the
 * one it has, and what the best scheme there builds, both come out of a pro
 * forma whose rents will not be today's by the hearing. Character (what is
 * built and zoned around) and prior relief (what is won here and unbuilt)
 * are taken as they stand today: nothing in the model forecasts a
 * neighbour's building or a rezoning.
 *
 * So the chance is the share of the markets the board may sit in where it
 * grants. The market is the scheme's class's values over the wait, lognormal
 * with the volatility and drift a lending desk reads for that class (debt.ts
 * deskRiskView: the local tape weighted against the national record,
 * including the single property's own risk), carried as a factor on the
 * scheme's rents with today's cap rates. The grant is decided at each point
 * of that distribution by the same findings the board uses; where the
 * verdict changes between two points, the crossing is found by bisection, and
 * the granted stretches are integrated under the normal curve exactly. No
 * threshold, no constant but the grid's resolution [M: numerical method].
 *
 * A read, not a draw: the board at the hearing still decides on findings,
 * and the economy's stream is never touched.
 */
export function approvalChance(s: GameState, parcels: ParcelTable, bbl: string, targetFar?: number, monthsLeft?: number) {
  const q = quoteCore(s, parcels, bbl, targetFar);
  if (!q) return null;
  const base = useCore(s, parcels, bbl, q);
  const today = findingsOf(s, parcels, bbl, q, base);
  const area = { areaBuiltFar: today.areaBuiltFar, areaZonedFar: today.areaZonedFar };
  const months = Math.max(0, monthsLeft ?? q.months);
  const cls = base.schemeAt?.use ?? (q.rec.class === "land" ? "office" : q.rec.class);
  const { sigma, mu } = deskRiskView(s, cls);
  const yrs = months / 12;
  const drift = (mu - (sigma * sigma) / 2) * yrs;
  const sd = sigma * Math.sqrt(yrs);
  const standing = base.dirt ? 0 : base.standingPsf;
  const grantsAt = (z: number): boolean => {
    const f = Math.exp(drift + sd * z);
    return findingsOf(s, parcels, bbl, q, useCore(s, parcels, bbl, q, f, standing), area).granted;
  };
  // the grid: -4 to +4 standard deviations by halves; beyond it under 0.01%
  const Z = 4, STEP = 0.5;
  const zs: number[] = [];
  for (let z = -Z; z <= Z + 1e-9; z += STEP) zs.push(+z.toFixed(2));
  const at = zs.map(grantsAt);
  let p = 0;
  // the tails beyond the grid take the verdict at its ends
  if (at[0]) p += normCdf(-Z);
  if (at[at.length - 1]) p += 1 - normCdf(Z);
  for (let i = 0; i < zs.length - 1; i++) {
    const a = zs[i], b = zs[i + 1];
    if (at[i] === at[i + 1]) { if (at[i]) p += normCdf(b) - normCdf(a); continue; }
    // one crossing inside: bisect to 1/256 of a step
    let lo = a, hi = b;
    for (let k = 0; k < 8; k++) {
      const mid = (lo + hi) / 2;
      if (grantsAt(mid) === at[i]) lo = mid; else hi = mid;
    }
    const x = (lo + hi) / 2;
    p += at[i] ? normCdf(x) - normCdf(a) : normCdf(b) - normCdf(x);
  }
  const pct = Math.round(Math.max(0, Math.min(1, p)) * 100);
  return { pct, months, sigma: +sigma.toFixed(3), use: cls, today: today.granted };
}

/** Counsel's read in a line (the desk, the news). */
export function findingsLine(f: { why: VarianceWhy; grant: number; grantTo: number; areaFar: number; areaBuiltFar: number; areaZonedFar: number }): string {
  switch (f.why) {
    case "granted": return `granted +${f.grant.toFixed(1)} FAR (to ${f.grantTo.toFixed(1)}: what the best scheme builds)`;
    case "need": return "refused: no hardship — the site earns as much at the envelope it has";
    case "neighbourhood": return `refused: out of character — ${f.grantTo.toFixed(1)} FAR against ${f.areaFar > 0 ? `the area's densest ${f.areaFar.toFixed(1)} (${f.areaBuiltFar >= f.areaZonedFar ? "built" : "zoned"})` : "an area with nothing built or zoned"}`;
    case "prior": return "refused: relief already won here stands unbuilt";
    case "nil": return "refused: the best scheme needs no more than the envelope has";
  }
}

export function fileVariance(
  s: GameState, parcels: ParcelTable, bbl: string, targetFar?: number,
): { s: GameState; err?: string; msg?: string } {
  if (!s.holdings[bbl]) return { s, err: "You must own it to apply." };
  if (pendingVariances(s)[bbl]) return { s, err: "Application already pending for this site." };
  if (s.landmarks?.[bbl] !== undefined) return { s, err: "Landmarked; the envelope cannot change." };
  const q = varianceQuote(s, parcels, bbl, targetFar);
  if (!q) {
    // "NOTHING TO APPLY FOR HERE" WAS SEVERAL ANSWERS WEARING ONE SENTENCE.
    // varianceQuote returns null for an unknown parcel, a lot with no area, a
    // landmark, or a site already at the city FAR ceiling — and a refusal that
    // does not name its reason looks like a broken button.
    const rec = resolveRec(parcels, s, bbl);
    if (!rec) return { s, err: "There is no parcel there to apply about." };
    if (!rec.lotArea) {
      return {
        s,
        err: s.merged?.[bbl]
          ? `${rec.address} is part of an assemblage — its land has moved into the site it was folded into. `
            + "Apply on the parent lot, which is the one the board thinks exists."
          : `${rec.address} has no lot area on record, so there is no site to grant relief on. `
            + "That is a fault rather than a rule — please report the address.",
      };
    }
    return { s, err: "Nothing to apply for here." };
  }
  // Land-use counsel, the expediter and the hearing calendar are pre-development
  // spend on dirt you already own, and every sponsor funds that out of the
  // corporate line while the entitlement runs. The months and the fee are
  // unchanged — this only stops the filing deadline being missed for want of
  // cash on hand, and the draw accrues at index+400 the whole wait.
  const room = spendable(s, parcels);
  if (room.total < q.cost) {
    return {
      s,
      err: `Application fees ${money(q.cost)}; available `
        + `${money(room.total)} (${money(room.cash)} cash, `
        + `${money(room.line)} on the line).`,
    };
  }
  const next: GameState = cloneState(s);
  fundAndBook(next, parcels, q.cost, "dev", { bbl });
  next.varianceApps = {
    ...pendingVariances(next),
    [bbl]: { bbl, filedM: next.month, decideM: next.month + q.months, cost: q.cost, grant: q.grant, targetFar: q.targetFar },
  };
  delete next.varianceApp;
  const rec = resolveRec(parcels, next, bbl);
  next.news.unshift({
    q: next.month, kind: "info",
    text: `Application filed at ${rec?.address ?? bbl}: ${q.grant.toFixed(1)} FAR over the district maximum. `
      + `The board sits ${monthLabel(next.month + q.months)}; on today's record counsel reads it ${findingsLine(q.findings)}.`,
  });
  return { s: next, msg: "Filed." };
}

function decideVariance(s: GameState, parcels: ParcelTable) {
  const apps = pendingVariances(s);
  if (!Object.keys(apps).length) return;
  // Migrate the old singular field even when none of the hearings is due yet.
  s.varianceApps = { ...apps };
  delete s.varianceApp;
  const due = Object.values(apps)
    .filter((app) => s.month >= app.decideM)
    .sort((a, b) => a.decideM - b.decideM || a.bbl.localeCompare(b.bbl));
  for (const app of due) {
    const rec = resolveRec(parcels, s, app.bbl);
    delete s.varianceApps[app.bbl];
    if (!s.holdings[app.bbl]) continue;      // sold it while they deliberated
    // THE FINDINGS ON THE RECORD AS HEARD. An application filed before the
    // board decided on findings carries no target; it asked for its grant
    // over the envelope the site has.
    const target = app.targetFar ?? (rec ? Math.max(rec.farMaxComm, rec.farMaxRes, 2) + app.grant : undefined);
    const f = varianceFindings(s, parcels, app.bbl, target);
    const granted = !!f?.granted;
    const far = granted ? f!.grant : 0;
  // THE DECISION IS A FACT ABOUT THE SITE. Recorded on the parcel, not just
  // announced once and scrolled away — a refusal sits over a property for
  // years and everybody in the neighbourhood knows about it.
    if (!s.varianceLog) s.varianceLog = {};
    s.varianceLog[app.bbl] = { m: s.month, granted, far: granted ? far : app.grant, cost: app.cost, asked: app.grant, why: f?.why ?? "need" };
    recordPropertyEvent(s, app.bbl, {
      kind: "planning",
      amount: app.cost,
      outcome: granted
        ? `Variance granted: +${far.toFixed(1)} FAR${far < app.grant ? ` of +${app.grant.toFixed(1)} asked` : ""}`
        : `Variance refused: +${app.grant.toFixed(1)} FAR requested (${f ? findingsLine(f).replace(/^refused: /, "") : "no site to grant on"})`,
    });
    if (granted) {
      if (!s.variance) s.variance = {};
      s.variance[app.bbl] = +((s.variance[app.bbl] ?? 0) + far).toFixed(2);
      // (No land multiplier. This multiplied the lot's land by 1.22, capped at
      // x4, on top of the bigger envelope — which `resolveBase` already hands
      // the residual and the comps desk prices per foot of: the same grant
      // counted twice. The residual on the larger envelope is the value.)
      s.news.unshift({
        q: s.month, kind: "deal",
        text: `The board approved the variance at ${rec?.address ?? app.bbl}: `
          + `+${far.toFixed(1)} FAR${far < app.grant ? ` of the +${app.grant.toFixed(1)} asked — the relief the best scheme needs` : ""}; land value reprices.`,
      });
    } else {
      s.news.unshift({
        q: s.month, kind: "warn",
        text: `The board refused the variance at ${rec?.address ?? app.bbl}${f ? ` — ${findingsLine(f).replace(/^refused: /, "")}` : ""}. Fees lost; envelope unchanged.`,
      });
    }
  }
}

// ----------------------------------------------------------------- landmarks

/**
 * The city designates a building, and it is not a gift.
 *
 * You lose the redevelopment option permanently — no demolition, no bigger
 * building on that site, ever. What you get is a building people care about,
 * which lets a little better than the market and holds its tenants. Whether
 * that trade is good depends entirely on whether the site was worth more than
 * the building, which is the same question every preservation fight is about.
 */
/**
 * How often the commission designates: about one building in fourteen years
 * here [K: judgement — the old monthly 0.6%]. Designations are a flow, so the
 * commission sits on that schedule (each seed at its own hashed phase in the
 * count) rather than on a die each month (2026-11-11).
 */
const LANDMARK_RATE = 0.006;
/**
 * THE COMMISSION CALENDARS FIRST, AND THE OWNER MAY BE HEARD (owner,
 * 2026-12-12: landmarked buildings that can never come down, with no say).
 * In New York the commission votes to calendar a building, must hold its
 * hearing within 180 days, and designates at a vote after it (Local Law 103
 * of 2016) [S]. The owner testifies, and the law's own escape is hardship: a
 * building that cannot earn a reasonable return — a net annual return of six
 * per cent of the assessed valuation — may not be held to the designation
 * (NYC Admin. Code §25-309(a)(1)(a)) [S]. So a calendared building is held
 * (no demolition) until the vote; an owner who contests pays counsel for the
 * hearing (`hearingCounsel`, the same figure a variance costs); and the vote
 * goes the owner's way exactly when the hardship test does, read on the day
 * of the vote. An owner who does not contest is designated.
 */
const HEARING_M = 6;         // [S] LL 103/2016: hearing within 180 days of calendaring; the vote taken at it
const HARDSHIP_RETURN = 0.06; // [S] NYC Admin. Code §25-309(a)(1)(a): reasonable return = 6% of assessed valuation

/** The hardship test on one building today: its net operating income against six per cent of its assessed value. */
export function landmarkHardship(s: GameState, parcels: ParcelTable, bbl: string): { noi: number; assessed: number; needed: number; hardship: boolean; counsel: number } | null {
  const rec = resolveRec(parcels, s, bbl);
  if (!rec || rec.class === "land" || !rec.bldgArea) return null;
  const h = s.holdings[bbl];
  const noi = h ? holdingNOIYr(rec, s.econ, h, s.month) : noiYr(rec, s.econ, initialCondition(rec));
  // The ASSESSED valuation, not the price: the roll's value times the share of
  // it the assessor assesses (ASSESS_RATIO, the same ratio the tax bill uses).
  const assessed = (h ? (h.assessed ?? h.costBasis) : assessedValue(s, rec)) * ASSESS_RATIO;
  const needed = assessed * HARDSHIP_RETURN;
  return { noi, assessed, needed, hardship: noi < needed, counsel: Math.round(hearingCounsel(s, landValue(rec, s.econ))) };
}

/** The player contests a calendared building of theirs: counsel is paid now, and the vote reads the hardship test when it sits. */
export function contestLandmark(s: GameState, parcels: ParcelTable, bbl: string): { s: GameState; err?: string; msg?: string } {
  // A DESIGNATED landmark's owner applies on the same test (§25-309 is the
  // hardship application to demolish or alter one): the commission hears it
  // on the same calendar, and granted, the designation is lifted.
  const designated = s.landmarks?.[bbl] !== undefined;
  const cal = s.landmarkCalendar?.[bbl] ?? (designated ? { calM: s.month, voteM: s.month + HEARING_M, designated: true } : undefined);
  if (!cal) return { s, err: "The commission has not calendared this building." };
  if (!s.holdings[bbl]) return { s, err: "Only the owner can contest a designation." };
  if (cal.contest) return { s, err: "You are already contesting it." };
  const hq = landmarkHardship(s, parcels, bbl);
  if (!hq) return { s, err: "There is no building here to designate." };
  const room = spendable(s, parcels);
  if (room.total < hq.counsel) return { s, err: `Counsel for the hearing ${money(hq.counsel)}; available ${money(room.total)}.` };
  const next = cloneState(s);
  fundAndBook(next, parcels, hq.counsel, "dev", { bbl });
  next.landmarkCalendar = { ...next.landmarkCalendar, [bbl]: { ...cal, contest: { by: "player", m: next.month, cost: hq.counsel } } };
  const rec = resolveRec(parcels, next, bbl);
  next.news.unshift({
    q: next.month, kind: "info",
    text: `Counsel retained to ${cal.designated ? "apply for hardship relief from the landmarking" : "contest the landmarking"} of ${rec?.address ?? bbl} (${money(hq.counsel)}). The commission ${cal.designated ? "hears it" : "votes"} ${monthLabel(cal.voteM)}. `
      + (hq.hardship
        ? `Today the building earns ${money(hq.noi)} a year against the ${money(hq.needed)} a reasonable return needs, so the hardship case holds.`
        : `Today it earns ${money(hq.noi)} a year, over the ${money(hq.needed)} a reasonable return needs, so the hardship case does not hold yet.`),
  });
  return { s: next, msg: "Contested." };
}

function tickLandmarks(s: GameState, parcels: ParcelTable, bbls: string[]) {
  // THE VOTES DUE THIS MONTH
  for (const [bbl, cal] of Object.entries(s.landmarkCalendar ?? {})) {
    if (s.month < cal.voteM) continue;
    const cal2 = { ...s.landmarkCalendar };
    delete cal2[bbl];
    s.landmarkCalendar = cal2;
    const rec = resolveRec(parcels, s, bbl);
    if (!rec || rec.class === "land" || !rec.bldgArea || s.merged?.[bbl]) continue;
    const hq = landmarkHardship(s, parcels, bbl)!;
    const mine = !!s.holdings[bbl];
    if (cal.designated) {
      if (hq.hardship) {
        if (s.landmarks) { const lm = { ...s.landmarks }; delete lm[bbl]; s.landmarks = lm; }
        if (s.holdings[bbl]) delete s.holdings[bbl].landmarked;
      }
      s.news.unshift({
        q: s.month, kind: hq.hardship ? "event" : "warn",
        text: hq.hardship
          ? `Hardship relief granted at ${rec.address}: it earns ${money(hq.noi)} a year, under the ${money(hq.needed)} a reasonable return on its assessment needs. The designation is lifted; it may be altered or taken down.`
          : `Hardship relief refused at ${rec.address}: it earns ${money(hq.noi)} a year, over the ${money(hq.needed)} a reasonable return needs. It stays a landmark.`,
      });
      continue;
    }
    // A firm reads the same test the commission will, and files only when it holds.
    let contest = cal.contest;
    const firm = !mine ? ownerOf(s, bbl) : null;
    if (!contest && firm && hq.hardship && firm.cash >= hq.counsel) {
      firm.cash -= hq.counsel;
      mleg(s, rk(firm), "cash", -hq.counsel, "dev", "x:costs");
      contest = { by: firm.id, m: s.month, cost: hq.counsel };
    }
    if (contest && hq.hardship) {
      s.news.unshift({
        q: s.month, kind: mine ? "event" : "info",
        text: `The commission has declined to landmark ${rec.address}${mine ? " — yours" : ""}: on the owner's hardship case it earns ${money(hq.noi)} a year, `
          + `under the ${money(hq.needed)} a reasonable return on its assessment needs. It may be altered or taken down.`,
      });
      continue;
    }
    if (!s.landmarks) s.landmarks = {};
    s.landmarks[bbl] = s.month;
    if (mine) s.holdings[bbl].landmarked = true;
    s.news.unshift({
      q: s.month, kind: mine ? "warn" : "info",
      text: `${rec.address} has been landmarked${mine ? " — one of yours" : ""}. `
        + (contest ? `The owner's hardship case failed: it earns ${money(hq.noi)} a year, over the ${money(hq.needed)} a reasonable return needs. ` : "")
        + `No demolition or enlargement allowed. Leases slightly above market from now on.`,
    });
  }
  const x = s.month * LANDMARK_RATE + hash01(`${s.seed}:landmark`);
  if (Math.floor(x + LANDMARK_RATE) === Math.floor(x)) return;
  // old, characterful, and somewhere that has become worth caring about
  const cands = bbls.filter((b) => {
    if (s.landmarks?.[b] !== undefined || s.landmarkCalendar?.[b] || s.developments[b]) return false;
    const rec = resolveRec(parcels, s, b);
    return !!rec && rec.class !== "land" && rec.bldgArea > 0
      && rec.yearBuilt > 0 && rec.yearBuilt < 1940 && demandLinear(rec.demandScore) > 45;
  });
  if (!cands.length) return;
  // the case the preservationists make first: the oldest, then the most cared-about street
  const age = (b: string) => resolveRec(parcels, s, b)!;
  const bbl = cands.slice().sort((a, b) => age(a).yearBuilt - age(b).yearBuilt
    || demandLinear(age(b).demandScore) - demandLinear(age(a).demandScore) || a.localeCompare(b))[0];
  const rec = resolveRec(parcels, s, bbl)!;
  s.landmarkCalendar = { ...s.landmarkCalendar, [bbl]: { calM: s.month, voteM: s.month + HEARING_M } };
  const mine = !!s.holdings[bbl];
  const hq = landmarkHardship(s, parcels, bbl);
  s.news.unshift({
    q: s.month, kind: mine ? "warn" : "info",
    text: `The landmarks commission has calendared ${rec.address}${mine ? " — one of yours" : ""}. It votes ${monthLabel(s.month + HEARING_M)}; nothing comes down until then. `
      + (mine && hq ? `You may contest it on hardship (counsel ${money(hq.counsel)}): it wins if the building earns under ${money(hq.needed)} a year when the commission sits — today it earns ${money(hq.noi)}.` : ""),
  });
}

export function tickPlanning(s: GameState, parcels: ParcelTable, bbls: string[]) {
  decideVariance(s, parcels);
  tickZoning(s, parcels, bbls);
  tickLandmarks(s, parcels, bbls);
}
