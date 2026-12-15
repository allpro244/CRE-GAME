// THE PLAYER'S ACTIONS IN RUST, the screens' reads of the firms (engine-rs actions/firmreads.rs): rivals.ts,
// firm.ts, firmLog.ts, firmMind.ts, firmCapital.ts, standing.ts firmTier and firmCard.ts. This module's entries in
// test/rs-action.mjs's ACTIONS, with their states' preps.
import { bbls, E, OTHER, parcels, pick, rand, rec, someBbls } from "./common.mjs";

const sample = bbls.filter((_, i) => i % 97 === 5);
const firmBbls = (s) => (s.rivals ?? []).flatMap((r) => r.bbls.slice(0, 2));
/** A holding's shapes the queries' branches turn on (queries.mjs's): free rent running, a leased fee, the flats' own rent, the market occupancy. */
function prepHeld(x) {
  for (const h of Object.values(x.holdings ?? {})) {
    const v = rand();
    if (v < 0.15) h.groundLeased = true;
    else if (v < 0.35) delete h.resRentPsf;
    else if (v < 0.5) h.resRentPsf = 20 + 40 * rand();
    if (rand() < 0.3) delete h.occ;
    if (rand() < 0.3) delete h.condIdx;
    for (const t of h.tenants ?? []) if (rand() < 0.5) t.freeUntilM = x.month + Math.floor(rand() * 18) - 4;
  }
}
const q = (ts, cases, extra = {}) => ({ read: true, noWhy: true, ts, cases, prep: prepHeld, ...extra });
// the firms' reads (rivals.ts, firm.ts, firmLog.ts, firmMind.ts, firmCapital.ts; actions/firmreads.rs). A firm is
// passed as its id; one not on the street reads null in both.
const F = (s, id) => (s.rivals ?? []).find((r) => r.id === id);
const byFirm = (f) => (s, [id, ...rest]) => { const r = F(s, id); return r ? f(s, r, ...rest) : null; };
// a few firms: live and failed, and one that is not there
const firmIds = (s) => [...(s.rivals ?? []).filter((r, i) => i % 5 === 0 || r.failedM !== undefined).slice(0, 8).map((r) => r.id), "nobody"];
// the firm's character as an old save left it: no mind (founded afresh), no condition index; repositioned deeds
const prepFirms = (x) => {
  prepHeld(x);
  for (const r of x.rivals ?? []) {
    if (rand() < 0.3) delete r.mind;
    if (rand() < 0.3) delete r.condIdx; else if (rand() < 0.5) r.condIdx = rand();
    if (rand() < 0.3 && r.bbls.length) (r.cond ??= {})[r.bbls[0]] = { grade: pick(["good", "standard", "worn"]), m: x.month, q: 0.6, c0: 0.7 };
    if (rand() < 0.15 && r.failedM === undefined) r.failedM = x.month;
  }
  if (rand() < 0.3) delete x.dryHist; else if (rand() < 0.3) x.dryHist = Array.from({ length: 1 + Math.floor(rand() * 30) }, () => rand() * 3e9);
};
// the player's standing: lender files, clean and forced exits, a fund live, failed, returned or paid in kind, milestones
const prepStanding = (x) => {
  prepHeld(x);
  const v = rand();
  if (v < 0.25) x.lenderRel = {}; else for (const k of Object.keys(x.lenderRel ?? {})) x.lenderRel[k] = 100 * rand();
  x.exits = Array.from({ length: Math.floor(rand() * 11) }, () => ({ bbl: pick(bbls), address: "a deed", boughtM: 0, soldM: x.month, price: 1e6, basis: 8e5, gain: (rand() - 0.3) * 1e6, ...(rand() < 0.3 ? { forced: true } : {}) }));
  const fund = { raisedM: 0, size: 5e7, uncalled: 2e7, cash: 1e6, called: 3e7, distributed: 0, promotePaid: 0, prefAccrued: 0, investEndM: 36, lifeEndM: 96, pref: 0.08, promote: 0.2, gpCommit: 0.02, ...(x.fund ?? {}) };
  const f = rand();
  if (f < 0.2) x.fund = null; else if (f < 0.4) x.fund = { ...fund, settled: false };
  else if (f < 0.7) x.fund = { ...fund, settled: true, failed: rand() < 0.5, inKind: rand() < 0.5 ? 0 : 3 };
  if (rand() < 0.3) x.fundFailedM = x.month - 5;
  x.milestones = {};
  const all = rand() < 0.15;
  for (const id of Object.keys(E.MILESTONE_LABELS)) if (all || rand() < 0.4) x.milestones[id] = Math.floor(rand() * Math.max(1, x.month));
  if (rand() < 0.3) x.nwHistory = []; else if (rand() < 0.4) x.nwHistory = [...(x.nwHistory ?? []), pick([0, 5e5, 2e7, 3e9])];
  if (rand() < 0.3) x.holdings = {};
  if (rand() < 0.3) x.firm = undefined;
};
// the street's diary: entries of each kind, and a year line
const prepLog = (x) => {
  const ids = (x.rivals ?? []).map((r) => r.id);
  if (rand() < 0.2) { delete x.firmLog; return; }
  x.firmLog ??= [];
  for (let i = 0; i < 30; i++) x.firmLog.push({ m: x.month - Math.floor(rand() * 14), firmId: pick(ids), kind: pick(["buy", "sell", "build", "open", "plan", "event", "year"]), text: "a line", ...(rand() < 0.5 ? { bbl: pick(bbls) } : {}), ...(rand() < 0.5 ? { px: Math.round(rand() * 1e7) } : {}) });
};
export default {
  marketAppetite: q((s) => E.marketAppetite(s), () => [[]], { prep: prepFirms, copies: 4 }),
  gradeOf: q((s, [b]) => E.gradeOf(s, rec(s, b)), (s) => [...new Set([...firmBbls(s), ...someBbls(s), ...sample.slice(0, 6)])].map((b) => [b]), { prep: prepFirms }),
  rivalCondition: q(byFirm((s, r) => E.rivalCondition(r)), (s) => firmIds(s).map((id) => [id]), { prep: prepFirms }),
  assetGrade: q(byFirm((s, r, b) => E.assetGrade(r, rec(s, b))), (s) => firmIds(s).flatMap((id) => { const r = F(s, id); return [...(r?.bbls.slice(0, 3) ?? []), ...OTHER].map((b) => [id, b]); }), { prep: prepFirms }),
  markRival: q(byFirm((s, r) => E.markRival(s, parcels, r)), (s) => firmIds(s).map((id) => [id]), { prep: prepFirms }),
  livingRivals: q((s) => E.livingRivals(s), () => [[]], { prep: prepFirms }),
  firmEntryPitch: q((s) => E.firmEntryPitch(s), () => [[]], { prep: prepFirms, copies: 3 }),
  firmName: q((s) => E.firmName(s), () => [[]], { prep: prepStanding }),
  firmShort: q((s) => E.firmShort(s), () => [[]], { prep: prepStanding }),
  generateFirmName: q((s, [seed]) => E.generateFirmName(seed), (s) => [[s.seed], [0], [1], [0.37], [-12345.5], [s.seed * 7919 + s.month], [2 ** 40 + 3]]),
  movesOf: q((s, [id, n]) => E.movesOf(s, id, n), (s) => firmIds(s).flatMap((id) => [[id], [id, 3], [id, 400]]), { prep: prepLog }),
  streetMoves: q((s, [m, n]) => E.streetMoves(s, m, n), (s) => [[s.month - 1], [s.month - 6, 5], [0, 50], [s.month + 1]], { prep: prepLog }),
  mindOf: q(byFirm((s, r) => E.mindOf(s, r)), (s) => firmIds(s).map((id) => [id]), { prep: prepFirms }),
  capitalLabel: q((s, [c]) => E.capitalLabel(c), () => Object.keys(E.MIND_K.CAPITAL).map((c) => [c])),
  planWord: q((s, [p]) => E.planWord(p), () => Object.keys(E.MIND_WORDS.PLAN_WORD).map((p) => [p])),
  mandateLine: q(byFirm((s, r, i) => E.mandateLine(E.mindOf(s, r), i)), (s) => firmIds(s).flatMap((id) => [[id, s.econ.indexRate], [id, undefined], [id, 0.04999]]), { prep: prepFirms }),
  firmCapital: q((s) => E.firmCapital(s), () => [[]], { prep: prepStanding, copies: 6, tag: (r) => `tier ${r.tier}` }),
  // standing.ts firmTier (month close's standing.rs has the rest of standing.ts)
  firmTier: q((s) => E.firmTier(s), () => [[]], { prep: prepStanding, copies: 4, tag: (r) => `tier ${r.tier}` }),
  firmMilestonesHit: q((s) => E.firmMilestonesHit(s), () => [[]], { prep: prepStanding, copies: 3 }),
  nextFirmMilestone: q((s) => E.nextFirmMilestone(s), () => [[]], { prep: prepStanding, copies: 3, tag: (r) => (r ? "next" : "all hit") }),
  // firmCard.ts: a firm's position with the parcel table and without (the card's two callers), its beliefs
  // against the survey's, its card's lines, and its latest buy's plan
  positionOf: q((s, [t, id]) => { const r = F(s, id); return r ? E.positionOf(s, t ? parcels : null, r) : null; }, (s) => firmIds(s).flatMap((id) => [[true, id], [false, id]]), { prep: prepFirms, tag: (r) => (r ? `${r.deadlines.length ? "deadlines" : "no deadlines"}${r.clock ? ", clock" : ""}${r.topDistrict ? ", district" : ""}` : "null") }),
  beliefRows: q(byFirm((s, r) => E.beliefRows(s, r)), (s) => firmIds(s).map((id) => [id]),
    { prep: (x) => { prepFirms(x); const v = rand(); if (v < 0.3) delete x.beliefs; else if (v < 0.6) for (const k of Object.keys(x.beliefs ?? {})) if (k !== "street" && rand() < 0.5) delete x.beliefs[k]; } }),
  cardLines: q(byFirm((s, r) => E.cardLines(s, r)), (s) => firmIds(s).map((id) => [id]),
    { prep: (x) => { prepFirms(x); for (const r of x.rivals ?? []) { if (rand() < 0.3) { r.fundSize = 2e8 * rand(); r.funds = 1 + Math.floor(rand() * 3); if (rand() < 0.5) r.fundDeployed = r.fundSize * rand(); if (rand() < 0.5) r.fundM = x.month - 20; } } } }),
  latestPlan: q((s, [t, id]) => { const r = F(s, id); return r ? E.latestPlan(s, t ? parcels : null, r) : null; }, (s) => firmIds(s).flatMap((id) => [[true, id], [false, id]]),
    { prep: (x) => { prepFirms(x); prepLog(x); for (const r of x.rivals ?? []) for (const b of r.bbls.slice(0, 2)) if (rand() < 0.6) (x.firmLog ??= []).push({ m: x.month, firmId: r.id, kind: "buy", text: "bought", bbl: b }); }, tag: (r) => (r ? `plan ${r.plan}` : "none") }),
};
