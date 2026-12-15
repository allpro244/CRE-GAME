// THE PLAYER'S ACTIONS IN RUST, zoning.ts's reads for the planning card (engine-rs actions/zoning.rs): this module's
// entries in test/rs-action.mjs's ACTIONS, with their states' preps.
import { E, OTHER, parcels, rand, someBbls } from "./common.mjs";

/**
 * States for the reads: relief already won on some deeds (built or not), a neighbour landmarked or granted, a deed
 * landmarked (no quote), a building cleared to dirt, a downzoned lot under 2 FAR.
 */
function zoningReads(x) {
  const own = Object.keys(x.holdings ?? {});
  own.forEach((b, i) => {
    const v = rand();
    if (v < 0.25) (x.variance ??= {})[b] = +(0.5 + 2 * rand()).toFixed(2);
    else if (v < 0.35) (x.landmarks ??= {})[b] = x.month - 10;
    else if (v < 0.5) x.built[b] = { class: "land", bldgArea: 0, floors: 0, yearBuilt: 0 };
    if (i === 0 && rand() < 0.4) (x.variance ??= {})[b] = 1;
  });
  // the block around a deed: a neighbour landmarked, another granted relief
  for (const b of own.slice(0, 2)) {
    const blk = parcels[b]?.block;
    const near = Object.keys(parcels).filter((k) => k !== b && parcels[k].block === blk).slice(0, 3);
    if (near[0] && rand() < 0.5) (x.landmarks ??= {})[near[0]] = x.month - 5;
    if (near[1] && rand() < 0.5) (x.variance ??= {})[near[1]] = 3;
  }
}
const bbls = (s) => [...new Set([...someBbls(s), ...OTHER])];
const targets = (s, b) => { const r = E.resolveRec(parcels, s, b); const env = r ? Math.max(r.farMaxComm, r.farMaxRes) : 3; return [undefined, env * 1.6, env * 9, 0.5]; };
const q = (ts, cases, extra = {}) => ({ read: true, refused: (r) => r === null, prep: zoningReads, ts, cases, ...extra });
const whyTag = (f) => (f ? f.why : "null");
/** Findings as the desk hands them to findingsLine: the board's own on the state's deeds, and each why by hand. */
const findings = (s) => [
  ...bbls(s).map((b) => E.varianceFindings(s, parcels, b)).filter(Boolean),
  { why: "granted", grant: 1.234, grantTo: 6.05, areaFar: 7, areaBuiltFar: 3, areaZonedFar: 7 },
  { why: "neighbourhood", grant: 0, grantTo: 9.96, areaFar: 4.45, areaBuiltFar: 4.45, areaZonedFar: 2 },
  { why: "neighbourhood", grant: 0, grantTo: 9.96, areaFar: 4.45, areaBuiltFar: 2, areaZonedFar: 4.45 },
  { why: "neighbourhood", grant: 0, grantTo: 3.2, areaFar: 0, areaBuiltFar: 0, areaZonedFar: 0 },
  { why: "need", grant: 0, grantTo: 3, areaFar: 1, areaBuiltFar: 1, areaZonedFar: 0 },
  { why: "prior", grant: 0, grantTo: 3, areaFar: 1, areaBuiltFar: 1, areaZonedFar: 0 },
  { why: "nil", grant: 0, grantTo: 3, areaFar: 1, areaBuiltFar: 1, areaZonedFar: 0 },
  { why: "other", grant: 0, grantTo: 3, areaFar: 1, areaBuiltFar: 1, areaZonedFar: 0 },
];

export default {
  varianceQuote: q((s, [b, t]) => E.varianceQuote(s, parcels, b, t), (s) => bbls(s).flatMap((b) => targets(s, b).map((t) => [b, t])), { tag: (r) => whyTag(r?.findings) }),
  varianceUse: q((s, [b, t]) => E.varianceUse(s, parcels, b, t), (s) => bbls(s).flatMap((b) => targets(s, b).map((t) => [b, t])), { tag: (r) => (r ? (r.adds ? "adds" : "adds nothing") : "null") }),
  varianceFindings: q((s, [b, t]) => E.varianceFindings(s, parcels, b, t), (s) => bbls(s).flatMap((b) => targets(s, b).map((t) => [b, t])), { tag: whyTag }),
  approvalChance: q((s, [b, t, m]) => E.approvalChance(s, parcels, b, t, m),
    (s) => bbls(s).flatMap((b) => [[b, undefined, undefined], [b, targets(s, b)[1], 0], [b, targets(s, b)[2], 30]]),
    { tag: (r) => (r ? (r.pct === 0 ? "0%" : r.pct === 100 ? "100%" : "between") : "null") }),
  landmarkHardship: q((s, [b]) => E.landmarkHardship(s, parcels, b), (s) => bbls(s).map((b) => [b]), { tag: (r) => (r ? (r.hardship ? "hardship" : "earns") : "null") }),
  findingsLine: q((s, [f]) => E.findingsLine(f), (s) => findings(s).map((f) => [f]), { refused: (r) => r === undefined, tag: (r) => (r ?? "undefined").split(/[:—]/)[0] }),
};
