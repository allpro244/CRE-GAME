// THE PLAYER'S ACTIONS IN RUST, development (engine-rs actions/dev.rs): the house policy, a building demolished, a
// capital job started, a site marketed build-to-suit, a shell converted, ground broken; and the Build desk's reads
// (dev.ts, proforma.ts, capplan.ts, products.ts layoutProduct). This module's entries in test/rs-action.mjs's
// ACTIONS, with their states' preps.
import { ACTIONS, E, H, OTHER, USES, bbls, held, parcels, pick, rand, rec, someBbls } from "./common.mjs";
/** Lots of every size a product is laid out on: one per band, from an acre to forty. */
const PRODUCT_LOTS = [[3e4, 8e4], [8e4, 2e5], [2e5, 6e5], [6e5, 2e6]].map(([lo, hi]) => bbls.find((b) => parcels[b].lotArea >= lo && parcels[b].lotArea < hi)).filter(Boolean);

/** The town's four largest lots by area (startDevelopment's products need the room). */
const BIG = [...bbls].sort((a, b) => (parcels[b].lotArea ?? 0) - (parcels[a].lotArea ?? 0)).slice(0, 4);
/** A holding's shapes the reads' branches turn on (queries.mjs's prepHeld): free rent running, a leased fee, the flats'
 * own rent, the market occupancy. */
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

/** Plans to hand the plan reads: the desk's on each held lot at a few asks (the interface passes DevPlan whole). */
const plansOf = (s) => held(s).flatMap((b) => [["office", 6], ["multifamily", 12, 0.5, "costplus", 0.7], ["retail", 1, 0.4]].map(([u, ...r]) => E.planDevelopment(s, parcels, b, u, ...r)).filter(Boolean));
/** Holdings for the capital plan's reads: worn and new parts, Defer, a job running, no condition yet, buildings built part by part. */
function capPrep(x) {
  prepHeld(x);
  for (const h of Object.values(x.holdings ?? {})) {
    const v = rand();
    if (v < 0.4) h.parts = { roof: 0.25 + rand() * 0.7, facade: 0.25 + rand() * 0.7, mech: 0.25 + rand() * 0.7, lobby: 0.3 + rand() * 0.6 };
    else if (v < 0.5) delete h.parts;
    if (rand() < 0.35) h.plan = 0;
    if (rand() < 0.2) h.program = { id: pick(["roof", "facade", "systems", "lobby"]), untilM: x.month + 2 };
    if (rand() < 0.3) (x.gradesOf ??= {})[h.bbl] = { bones: 0.5, roof: pick([0.15, 0.5, 0.75]), facade: pick([0.5, 0.95]), mech: pick([0.15, 0.75]), lobby: 0.5 };
  }
}
function DEV_QUERIES() {
  const q = (ts, cases, extra = {}) => ({ read: true, noWhy: true, ts, cases, prep: prepHeld, ...extra });
  const KINDS = ["float", "cap", "fixed"];
  return {
    btsTermY: q((s, [y]) => E.btsTermY(y), () => [[undefined], [20], [7], [80], [24.6], [NaN]]),
    demolitionCost: q((s, [b]) => E.demolitionCost(rec(s, b), s), (s) => someBbls(s).map((b) => [b])),
    designShaped: q((s, [d]) => E.designShaped(d), () => [[{}], [{ form: "setback" }], [{ signature: "spire", stack: [{}, {}] }], [{ signature: "spire", stack: [{}] }], [{ form: "" }]]),
    devFundingNeed: q((s, [p, h]) => E.devFundingNeed(p, h), (s) => plansOf(s).flatMap((p) => [[p], [p, 2e5]])),
    takeoutHedgeRequired: q((s, [p]) => E.takeoutHedgeRequired(p), (s) => plansOf(s).flatMap((p) => [[p], [{ ...p, ltc: 0.75 }], [{ ...p, commitment: 0 }]])),
    takeoutHedgeCost: q((s, [p, k]) => E.takeoutHedgeCost(p, k), (s) => plansOf(s).flatMap((p) => KINDS.map((k) => [p, k]))),
    takeoutRead: q((s, [e, p, k]) => E.takeoutRead(e, p, k), (s) => plansOf(s).flatMap((p) => KINDS.flatMap((k) => [[{ indexRate: s.econ.indexRate }, p, k], [{ indexRate: s.econ.indexRate }, { ...p, commitment: 0 }, k]]))),
    tierProfit: q((s, [p]) => E.tierProfit(p), (s) => plansOf(s).flatMap((p) => [[p], [{ ...p, exitYield: 0 }], [{ ...p, spec: 0.95 }]])),
    siteDebtAtGroundbreak: q((s, [b]) => E.siteDebtAtGroundbreak(s, b), (s) => [...held(s).map((b) => [b]), ["9999999999"]],
      { prep: (x) => { prepHeld(x); for (const h of Object.values(x.holdings ?? {})) { const v = rand(); if (v < 0.3 && h.loan) h.mezz = { ...h.loan, holder: "Cordage Debt Partners", balance: 3e5, principal: 3e5 }; else if (v < 0.5) h.loan = null; } } }),
    groundbreakPurse: q((s, [b]) => E.groundbreakPurse(s, parcels, b), (s) => [...held(s).map((b) => [b]), ["9999999999"]]),
    groundbreakPurseForDesk: q((s, [b]) => E.groundbreakPurseForDesk(s, parcels, b), (s) => [...held(s).map((b) => [b]), ["9999999999"]]),
    adaptiveReuseEligibility: q((s, [b]) => E.adaptiveReuseEligibility(s, parcels, b), (s) => someBbls(s).map((b) => [b]),
      { prep: (x) => { prepHeld(x); ACTIONS.startAdaptiveReuse.prep(x); } }),
    reuseZoneBar: q((s, [b, t, m]) => E.reuseZoneBar(s, parcels, b, t, m), (s) => someBbls(s).flatMap((b) => [[b], [b, "mixed"]])),
    classBuildCostPsf: q((s, [e, k]) => E.classBuildCostPsf(e, k), (s) => USES.map((k) => [{ costIdx: s.econ.costIdx }, k])),
    cityValueToReplacement: q((s) => E.cityValueToReplacement(s), () => [[]]),
    constructionQuotes: q((s, [m, c]) => E.constructionQuotes(s, m, c), () => [[{ office: 1 }, 5e6], [{ office: 0.5, multifamily: 0.5 }, 2e7], [{ industrial: 1 }, 8e5], [{ retail: 0.2, multifamily: 0.8 }, 6e7]]),
    takeoverEquityNeed: q((s, [b, h]) => E.takeoverEquityNeed(s, parcels, b, h),
      (s) => someBbls(s).flatMap((b) => [[b, { use: "office", sf: 4e4, floors: 6, progress: 0.4, costToComplete: 6e6 }], [b, { use: "multifamily", sf: 9e4, floors: 12, progress: 0.8, costToComplete: 9e6, gcBid: 0.1 }]])),
    planAdaptiveReuse: q((s, [b, t, m]) => { const p = E.planAdaptiveReuse(s, parcels, b, t, m); return p ? Object.fromEntries(PLAN_KEYS.map((k) => [k, p[k]])) : null; },
      (s) => someBbls(s).flatMap((b) => [[b], [b, "mixed"], [b, "mixed", { office: 0.4, multifamily: 0.4, retail: 0.2 }]]),
      { prep: (x) => { prepHeld(x); ACTIONS.startAdaptiveReuse.prep(x); } }),
    partGrades: q((s, [b, k]) => E.partGrades(rec(s, b), k), (s) => someBbls(s).flatMap((b) => ["roof", "facade", "mech", "lobby"].map((k) => [b, k]))),
    programEffect: q((s, [b, p, g]) => E.programEffect(s, rec(s, b), H(s, b), p, g),
      (s) => held(s).filter((b) => rec(s, b)?.bldgArea > 0).flatMap((b) => E.PROGRAMS.flatMap((p) => [[b, p], [b, p, 0.95], [b, p, 0.15], [b, p, 0.75]])),
      { prep: (x) => { prepHeld(x); for (const h of Object.values(x.holdings ?? {})) { const v = rand();
        if (v < 0.4) h.parts = { roof: 0.2 + rand() * 0.8, facade: 0.2 + rand() * 0.8, mech: 0.2 + rand() * 0.8, lobby: 0.3 + rand() * 0.7 };
        if (rand() < 0.3) h.program = { id: pick(["roof", "facade", "systems", "lobby"]), untilM: x.month + 2 };
        if (rand() < 0.4) h.programsDone = { systems: x.month - 30 };
        if (rand() < 0.3) h.service = pick([-1, 0, 1]); } } }),
    townBuilderRead: q((s, [b, p, u]) => E.townBuilderRead(s, parcels, b, p, u),
      (s) => held(s).flatMap((b) => [["office", 6], ["multifamily", 12, 0.5], ["industrial", 2, 0.5], ["retail", 1, 0.4]].map(([u, ...r]) => [b, E.planDevelopment(s, parcels, b, u, ...r), u]).filter((c) => c[1])),
      { prep: (x) => { prepHeld(x); if (rand() < 0.5) { x.econ.ltcUsualM = x.month; x.econ.ltcNow = 0.5 + 0.2 * rand(); x.econ.ltcUsual = 0.6; } else if (rand() < 0.5) delete x.econ.ltcUsual; } }),
    // proforma.ts: the desk's massing and programme reads
    dominantOf: q((s, [m]) => E.dominantOf(m), () => [[{ office: 1 }], [{ office: 0.5, multifamily: 0.5 }], [{ multifamily: 0.5, office: 0.5 }], [{ retail: 0.2, industrial: 0.4, office: 0.4 }], [{}]]),
    farMaxFor: q((s, [b]) => E.farMaxFor(rec(s, b)), (s) => someBbls(s).map((b) => [b])),
    gradesCostMult: q((s, [g]) => E.gradesCostMult(g), () => [[{ bones: 0.5, roof: 0.5, facade: 0.5, mech: 0.5, lobby: 0.5 }], [{ bones: 0.75, roof: 0.15, facade: 0.95, mech: 0.5, lobby: 0.75 }], [{ bones: 0.95, roof: 0.95, facade: 0.95, mech: 0.95, lobby: 0.95 }]]),
    specCostMult: q((s, [x]) => E.specCostMult(x), () => [[0.15], [0.5], [0.75], [0.95], [1.4], [-0.2]]),
    leaseUpMonthsOf: q((s, [e, u, o, p, v, a]) => E.leaseUpMonthsOf(s.econ, u, o, p, v, a),
      (s) => USES.flatMap((u) => [[null, u, 5e4, 0, 0.08], [null, u, 2e5, 0.3, 0.15, false], [null, u, 0, 0, 0.02], [null, u, 1e6, 1, 0.3, true]])),
    maxCoverageFor: q((s, [u, m]) => E.maxCoverageFor(u, m), () => [...USES.map((u) => [u]), ["mixed"], ["mixed", { office: 0.6, industrial: 0.4 }], ["mixed", { retail: 0.02, office: 0.98 }]]),
    maxFloorsFor: q((s, [b, c, u]) => E.maxFloorsFor(rec(s, b), c, u), (s) => someBbls(s).flatMap((b) => [[b, 0.6], [b, 0.05, "office"], [b, 0.85, "retail"], [b, 0.5, "industrial"], [b, 0.7, "multifamily"]])),
    zoningEnvelope: q((s, [b, u]) => E.zoningEnvelope(rec(s, b), u), (s) => someBbls(s).flatMap((b) => [...USES, "mixed"].map((u) => [b, u]))),
    // capplan.ts: the capital plan's reads (gav is not read; a record and the holding passed as its bbl)
    capRead: q((s, [b, i]) => E.capRead(s, rec(s, b), i), (s) => someBbls(s).filter((b) => rec(s, b)?.bldgArea > 0).flatMap((b) => [[b, 0.3], [b, 0.55], [b, 0.8], [b, 0.97]]), { prep: capPrep }),
    capPaths: q((s, [b, g, y]) => E.capPaths(s, rec(s, b), H(s, b), g, y), (s) => held(s).flatMap((b) => [[b, 1e7], [b, 1e7, 3]]), { prep: capPrep }),
    programRows: q((s, [b, g, y]) => E.programRows(s, rec(s, b), H(s, b), g, y), (s) => held(s).flatMap((b) => [[b, 1e7], [b, 1e7, 2]]), { prep: capPrep }),
    partSchedule: q((s, [b, g, y]) => E.partSchedule(s, rec(s, b), H(s, b), g, y), (s) => held(s).flatMap((b) => [[b, 1e7], [b, 1e7, 25]]), { prep: capPrep }),
    // products.ts layoutProduct: each product on lots from too small to too large, at its fit and a coverage asked
    layoutProduct: q((s, [p, l, c]) => E.layoutProduct(p, l, c),
      () => Object.values(E.PRODUCT_TYPES).flatMap((p) => [0, 3e3, 1.2e4, 4e4, 9e4, 2.5e5, 8e5, 3e6].flatMap((l) => [[p, l], [p, l, 0.3], [p, l, 0.9]]))),
    programCost: q((s, [b, p, g]) => E.programCost(rec(s, b), s, p, g),
      (s) => someBbls(s).filter((b) => rec(s, b)?.bldgArea > 0).flatMap((b) => E.PROGRAMS.flatMap((p) => [[b, p], [b, p, 0.95], [b, p, 0.15]]))),
  };
}
const PLAN_KEYS = ["sf", "rentable", "floors", "coverage", "far", "farMax", "hardCost", "softCost", "contingency", "demo", "leaseUp", "leaseUpForgone", "leaseUpTauM",
  "marketShare", "leaseUpCovered", "costTotal", "landBasis", "landCarry", "basisTotal", "stabNoi", "exitYield", "taxYr1", "taxLoadPct", "ltc", "ltcMax",
  "commitment", "interestReserve", "ratePct", "points", "pointsCost", "equity", "equityAtClose", "months", "yieldOnCost", "yieldOnCostExLand", "exitCap",
  "requiredYield", "hurdleRatio", "spec", "btsShare", "lender", "mix"];

export default {
  // dev.ts setOpsPolicy: each service and plan, asks over, under and at the market (one rounding to -0, one past
  // the lowest post), applied to the book or not; a leased fee the policy must skip. It has no refusal.
  setOpsPolicy: {
    noWhy: true,
    ts: (s, a) => ({ s: E.setOpsPolicy(s, ...a) }),
    cases: () => [[{ service: -1, plan: 0 }], [{ service: 0, plan: 1, stance: 0.5 }], [{ service: 1, plan: 1, stance: -1.3 }, false],
      [{ service: 0, plan: 0, stance: -0.04 }], [{ service: 1, plan: 0, stance: -20 }], [{ service: -1, plan: 1, stance: 2 }, true]],
    prep: (x) => { for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.4) h.groundLeased = true; },
  },
  // dev.ts demolish: each deed (most carry a loan and tenants: refused) and one not held; on PREP copies deeds
  // cleared of debt and tenants (the flats a share let, deposits held), a landmark, a calendar, a listing, a job,
  // a leased fee, the land sold, a JV, wrecking the player cannot pay for
  demolish: {
    ts: (s, a) => E.demolish(s, parcels, ...a),
    cases: (s) => [...held(s).map((b) => [b]), ...OTHER.map((b) => [b])],
    prep: (x) => {
      for (const h of Object.values(x.holdings ?? {})) {
        if (rand() < 0.6) { h.loan = null; delete h.mezz; h.tenants = rand() < 0.5 ? [] : h.tenants.slice(0, 1).map((t) => ({ ...t, sf: 500, deposit: 2e4 })); h.occ = rand() < 0.5 ? 0 : 0.15; }
        const v = rand();
        if (v < 0.06) x.landmarks = { ...(x.landmarks ?? {}), [h.bbl]: x.month - 30 };
        else if (v < 0.12) x.landmarkCalendar = { ...(x.landmarkCalendar ?? {}), [h.bbl]: { calM: x.month - 2, voteM: x.month + 4 } };
        else if (v < 0.18) h.sale = { listedM: x.month - 1, ask: 1e7 };
        else if (v < 0.22) h.groundLeased = true;
        else if (v < 0.26) h.groundRentOut = { holder: "Land Trust", rentYr: 5e4, stepPct: 2, startM: x.month - 3, endM: x.month + 1185, lastStepM: x.month - 3, price: 1e6 };
        else if (v < 0.3) h.jv = { partner: "Partner LP", share: 0.3, sinceM: x.month - 6, price: 1e6 };
        else if (v < 0.34) h.leasingHold = true;
      }
      if (rand() < 0.2) { x.cash = 1e4; x.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 }; }
    },
  },
  // dev.ts startProgram: each job on each deed like for like, a grade up and down, a grade two steps off, a job
  // that does not exist; worn and new parts, a job running, a leased fee, a JV, a fund deed, a job the player
  // cannot pay for
  startProgram: {
    ts: (s, a) => E.startProgram(s, parcels, ...a),
    cases: (s) => [...held(s).flatMap((b) => ["roof", "facade", "systems", "lobby"].flatMap((id) => [[b, id], [b, id, 0.15], [b, id, 0.5], [b, id, 0.75], [b, id, 0.95]])), [held(s)[0] ?? "9999999999", "paint"], ["9999999999", "roof"]],
    prep: (x) => {
      for (const h of Object.values(x.holdings ?? {})) {
        const v = rand();
        if (v < 0.3) h.parts = { roof: 0.2 + rand() * 0.8, facade: 0.2 + rand() * 0.8, mech: 0.2 + rand() * 0.8, lobby: 1 };
        else if (v < 0.4) h.program = { id: "roof", untilM: x.month + 2 };
        else if (v < 0.45) h.groundLeased = true;
        else if (v < 0.5) h.jv = { partner: "Partner LP", share: 0.3, sinceM: x.month - 6, price: 1e6 };
        else if (v < 0.6) delete h.condIdx;
      }
      if (rand() < 0.25) { x.cash = 1e4; x.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 }; }
    },
  },
  // dev.ts proposeBuildToSuit: each deed (buildings: refused) at each use, sizes that fit and one that does not,
  // a term; on PREP copies deeds cleared to vacant sites, one already marketed on the same terms (the book kept),
  // signed terms, a listing, a job, an assemblage
  proposeBuildToSuit: {
    ts: (s, a) => E.proposeBuildToSuit(s, parcels, ...a),
    cases: (s) => [...held(s).flatMap((b) => [[b, "office", 4], [b, "retail", 2, 0.5], [b, "industrial", 1, 0.62, 30], [b, "multifamily", 5], [b, "office", 400], [b, "office", 4, 0.62, 20]]), ["9999999999", "office", 4]],
    prep: (x) => {
      for (const h of Object.values(x.holdings ?? {})) {
        if (rand() < 0.6) x.built[h.bbl] = { class: "land", bldgArea: 0, floors: 0, yearBuilt: 0 };
        const v = rand();
        if (v < 0.3) h.btsOffer = { use: "office", floors: 4, coverage: 0.62, sinceM: x.month - 3, termY: 20, lookAcc: 2, lastWalk: { m: x.month - 1, name: "Acme", needPsf: 40, ceilingPsf: 38 } };
        else if (v < 0.36) x.btsProspects = { ...(x.btsProspects ?? {}), [h.bbl]: { name: "Acme", sector: "finance", credit: 0.8, use: "office", sf: 5e4, rentPsf: 60, termM: 240, tiPsf: 40, recovery: "nnn", signedM: x.month - 1 } };
        else if (v < 0.42) h.sale = { listedM: x.month - 1, ask: 1e7 };
        else if (v < 0.48) x.merged = { ...(x.merged ?? {}), [h.bbl]: "9999999999" };
      }
    },
  },
  // dev.ts startAdaptiveReuse: each deed to housing, to the mix, to a split of its own; one not held. On PREP copies
  // deeds cleared of debt and tenants, a study on the draft (whole, missing a rent, with vacancies), a fund deed and
  // a co-owned one (the fund's purse, its period over), a flats building, a landmark, a listing, a job, a raise
  // holding cash, short cash
  // dev.ts clearBuildToSuit: each deed with an offer on the book, signed terms, both or neither (TS hands back the
  // state untouched then), and one not held
  clearBuildToSuit: {
    ts: (s, a) => ({ s: E.clearBuildToSuit(s, ...a) }),
    noWhy: true,
    cases: (s) => [...held(s).map((b) => [b]), ["9999999999"]],
    prep: (x) => {
      for (const h of Object.values(x.holdings ?? {})) {
        const v = rand();
        if (v < 0.35) h.btsOffer = { use: "office", floors: 4, coverage: 0.62, sinceM: x.month - 3, termY: 20 };
        if (v > 0.25 && v < 0.6) x.btsProspects = { ...(x.btsProspects ?? {}), [h.bbl]: { name: "Acme Holdings", sector: "finance", credit: 1, use: "office", sf: 3e4, rentPsf: 70, termM: 180, tiPsf: 60, recovery: "nnn", signedM: x.month - 1 } };
      }
    },
  },
  startAdaptiveReuse: {
    order: (s, [b]) => [["developments", b, "mix"], ["developments", b, "reuseFrom"], ["developments", b, "said", "study", "rent"], ["developments", b, "said", "study", "vac"]],
    ts: (s, a) => E.startAdaptiveReuse(s, parcels, ...a),
    cases: (s) => [...held(s).flatMap((b) => [[b], [b, "mixed"], [b, "multifamily", { multifamily: 0.6, office: 0.3, retail: 0.1 }], [b, "mixed", { office: 0.4, multifamily: 0.4, retail: 0.2 }]]), ...OTHER.map((b) => [b])],
    prep: (x) => {
      for (const h of Object.values(x.holdings ?? {})) {
        if (rand() < 0.7) { h.loan = null; delete h.mezz; h.tenants = rand() < 0.5 ? [] : h.tenants.slice(0, 1).map((t) => ({ ...t, sf: 500, deposit: 2e4 })); h.occ = rand() < 0.5 ? 0 : 0.1; }
        if (rand() < 0.6) {
          const study = { rent: { multifamily: 40 + 30 * rand(), retail: 50 + 40 * rand(), office: 60 + 30 * rand() }, leaseUpM: Math.floor(rand() * 24), cap: 4 + 3 * rand() };
          if (rand() < 0.4) study.vac = { multifamily: 3 + 10 * rand(), retail: -1 };
          if (rand() < 0.2) delete study.rent.retail;
          if (rand() < 0.15) delete study.cap;
          h.devDraft = { tab: "design", use: "office", cov: 0.6, floors: 4, contract: "gmp", ltcWant: 0.6, bank: "First Harbor Bank", spec: 0.5, split: { retail: 0.1, office: 0.2, multifamily: 0.7 }, study };
        }
        const v = rand();
        if (v < 0.06) x.landmarks = { ...(x.landmarks ?? {}), [h.bbl]: x.month - 30 };
        else if (v < 0.12) h.sale = { listedM: x.month - 1, ask: 1e7 };
        else if (v < 0.16) h.groundRentOut = { holder: "Land Trust", rentYr: 5e4, stepPct: 2, startM: x.month - 3, endM: x.month + 1185, lastStepM: x.month - 3, price: 1e6 };
        else if (v < 0.2) h.jv = { partner: "Partner LP", share: 0.3, sinceM: x.month - 6, price: 1e6 };
      }
      if (rand() < 0.15) { x.cash = 1e4; x.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 }; }
      else if (rand() < 0.3) x.cash = 5e8;
    },
  },
  // dev.ts startDevelopment: on each deed (a building: refused) and one not held; on PREP copies deeds cleared to
  // sites, some still carrying their land loan (repaid at close), a signed build-to-suit on the book (named by the
  // caller, and a stale copy), a study on the draft, a listing, a landmark, an assemblage, short cash. The asks: each
  // use, cost-plus, a mix with shops, each takeout (float refused above 60% LTC), a desk named, a design's form, a
  // size that does not fit; each product. An older save's raise closing (custom.syndicate): the investors who circled,
  // clamped to the rules or refused over them, with no sources (allocated), each pitch; on PREP copies the raise open
  // or not, the band moved (none for a toxic one), the deed syndicated already, in a JV, pledged, or part fund-owned.
  startDevelopment: {
    order: (s, [b]) => [["developments", b, "mix"], ["developments", b, "said", "study", "rent"], ["developments", b, "said", "study", "vac"]],
    ts: (s, a) => E.startDevelopment(s, parcels, ...a),
    cases: (s) => [...held(s).flatMap((b) => {
      const signed = s.btsProspects?.[b];
      return [
        [b, "office", 6], [b, "multifamily", 10, 0.6, "costplus"], [b, "industrial", 2, 0.5, "gmp", undefined, undefined, "Cordage Debt Partners"],
        [b, "mixed", 8, 0.6, "gmp", 0.5, { mix: { office: 0.5, multifamily: 0.5 }, groundRetail: "on" }],
        [b, "office", 8, 0.6, "gmp", 0.75, { takeout: "float" }], [b, "office", 8, 0.6, "gmp", 0.75, { takeout: "fixed" }], [b, "multifamily", 8, 0.6, "gmp", 0.7],
        [b, "office", 12, 0.7, "gmp", undefined, { design: { form: "setback", formRetained: 0.8, formSkin: 1.3 }, groundRetail: "off" }],
        ...(signed ? [[b, signed.use, 6, 0.6, "gmp", undefined, { bts: signed }], [b, signed.use, 6, 0.6, "gmp", undefined, { bts: { ...signed, signedM: signed.signedM - 1 } }]] : []),
        [b, "office", 0.2, 0.01],
        // an older save's raise closing
        [b, "office", 6, 0.6, "gmp", undefined, { syndicate: { outside: 2e6, sources: { local: 1.2e6, ff: 8e5 }, clamp: true, pitch: "base" } }],
        [b, "multifamily", 8, 0.6, "gmp", undefined, { syndicate: { outside: 6e8, sources: { ff: 1e8, family: 5e8 }, clamp: true } }],
        [b, "office", 6, 0.6, "gmp", undefined, { syndicate: { outside: 6e8, clamp: false } }],
        [b, "office", 6, 0.6, "gmp", 0.5, { syndicate: { outside: 4e5, pitch: "aggressive" } }],
        // products: their anchors named at the close (nameAnchors), a trade draw
        ...["pad", "strip", "neighborhood", "community", "power", "grocery"].map((k) => [b, "retail", 1, 0.4, "gmp", undefined, { product: k }]),
        ...["flex", "shallowbay", "bulk", "manufacturing"].map((k) => [b, "industrial", 1, 0.5, "gmp", undefined, { product: k }]),
      ];
    }), ["9999999999", "office", 6]],
    prep: (x) => {
      // a product needs room (a pad's car park, a centre's, a box's truck court): the town's largest lots, held as dirt
      const h0 = Object.values(x.holdings ?? {})[0];
      if (h0 && rand() < 0.7) for (const b of BIG) if (!x.holdings[b]) x.holdings[b] = { ...structuredClone(h0), bbl: b, loan: null, tenants: [], occ: 0, costBasis: 2e6 };
      for (const h of Object.values(x.holdings ?? {})) {
        if (BIG.includes(h.bbl) || rand() < 0.75) { x.built[h.bbl] = { class: "land", bldgArea: 0, floors: 0, yearBuilt: 0 }; h.tenants = []; h.occ = 0; }
        if (rand() < 0.5) { h.loan = null; delete h.mezz; }
        if (rand() < 0.5) {
          const study = { rent: { office: 60 + 30 * rand(), retail: 50 + 40 * rand(), multifamily: 40 + 30 * rand(), industrial: 15 + 10 * rand() }, leaseUpM: Math.floor(rand() * 24), cap: 4 + 3 * rand() };
          if (rand() < 0.4) study.vac = { office: 8 + 10 * rand(), multifamily: 3 };
          h.devDraft = { tab: "design", use: "office", cov: 0.6, floors: 6, contract: "gmp", ltcWant: 0.6, bank: "First Harbor Bank", spec: 0.5, split: { retail: 0.1, office: 0.5, multifamily: 0.4 }, study };
        }
        const v = rand();
        if (v < 0.25) x.btsProspects = { ...(x.btsProspects ?? {}), [h.bbl]: { name: "Acme Holdings", sector: "finance", credit: 1, use: "office", sf: 3e4, rentPsf: 70, termM: 180, tiPsf: 60, recovery: "nnn", signedM: x.month - 1 } };
        else if (v < 0.3) h.sale = { listedM: x.month - 1, ask: 1e7 };
        else if (v < 0.34) x.landmarkCalendar = { ...(x.landmarkCalendar ?? {}), [h.bbl]: { calM: x.month - 2, voteM: x.month + 4 } };
        else if (v < 0.38) x.merged = { ...(x.merged ?? {}), [h.bbl]: "9999999999" };
      }
      if (rand() < 0.2) { x.cash = 1e5; x.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 }; }
      else if (rand() < 0.4) x.cash = 2e8;
      // an older save's raises: open on most deeds; the band and the reach moved; deeds a deal cannot be formed on
      for (const h of Object.values(x.holdings ?? {})) {
        if (rand() < 0.8) (x.raises ??= {})[h.bbl] = { bbl: h.bbl, target: 2e6, openedM: x.month - 3, deadlineM: x.month + 3, committed: { ff: 8e5, local: 1.2e6 }, legal: 5e4, job: { use: "office", floors: 6, coverage: 0.6, contract: "gmp", spec: 0.5 } };
        const v = rand();
        if (v < 0.15) (x.syndications ??= {})[h.bbl] = { bbl: h.bbl, investor: "Friends and family", formedM: x.month - 5, lpShare: 0.5, lpCommit: 1e6, lpCalled: 0, lpDist: 0, gpIn: 0, gpDist: 0, hurdles: [0.12, 0.15], promotes: [0, 0.1], lpBal: [0, 0], gpBal: 0, lpCap: 0, gpCap: 0, pending: 0, tagged: 0, settled: 0, lpFlows: [] };
        else if (v < 0.3) h.fundShare = 0.3;
      }
      if (x.reputation && rand() < 0.6) { x.reputation.band = pick(["Toxic", "Questioned", "Emerging", "Proven", "Institutional"]); if (rand() < 0.5) x.reputation.sizeRank = 1 + Math.floor(rand() * 4); }
      if (rand() < 0.3) x.ffNetwork = { cap: 1e7 * rand() };
    },
  },
  // ---- read only: the Build desk's reads (engine-rs actions/dev.rs). A record is passed as its bbl; a plan is the
  // desk's own (planDevelopment on a held lot), passed whole as the interface passes it.
  ...DEV_QUERIES(),
  // read only: the desk's plan (dev.ts planDevelopment), on the fields Rust's plan carries. Each use; cost-plus; a
  // mix with shops forced on, a lobby forced; a chosen form; each desk named and one that is not; an advance wanted;
  // a spec, grades, a land basis; a size that does not fit
  planDevelopment: {
    read: true, noWhy: true,
    // the whole plan, as the screens read it
    ts: (s, a) => E.planDevelopment(s, parcels, ...a),
    // the city abating new buildings' tax on some states
    prep: (x) => { if (x.econ.gov?.policy && rand() < 0.4) x.econ.gov.policy.abate = { pct: 0.5 + 0.4 * rand(), years: 10 }; },
    tag: (r) => (r ? [r.product ? "a product" : r.bts ? "a build-to-suit" : "plain", r.lenderNote ? "a lender's note" : "", r.taxAbate ? "abated" : "", r.ltcSizedBy?.test].filter(Boolean).join(", ") : "null"),
    cases: (s) => someBbls(s).flatMap((b) => [
      [b, "office", 8], [b, "retail", 1], [b, "industrial", 2, 0.5], [b, "multifamily", 12, 0.5, "costplus"],
      [b, "mixed", 6, 0.6, "gmp", undefined, { mix: { office: 0.5, multifamily: 0.5 }, groundRetail: "on" }],
      [b, "multifamily", 6, 0.6, "gmp", undefined, { groundRetail: "on" }], [b, "office", 9, 0.6, "gmp", undefined, { groundRetail: "off" }],
      [b, "office", 20, 0.7, "gmp", undefined, { form: { retained: 0.7, skin: 1.4 } }], [b, "multifamily", 10, 0.6, "gmp", undefined, { form: { retained: 0.02, skin: 5 } }],
      ...["First Harbor Bank", "Alden Savings & Trust", "Tidewater Community Bank", "Cordage Debt Partners", "Nobody Bank"].map((l) => [b, "office", 6, 0.6, "gmp", undefined, undefined, l]),
      [b, "office", 6, 0.6, "gmp", 0.5], [b, "multifamily", 6, 0.6, "costplus", 0.7, undefined, "Cordage Debt Partners", 0.8],
      [b, "office", 6, 0.6, "gmp", undefined, { grades: { bones: 0.75, roof: 0.5, facade: 0.95, mech: 0.75, lobby: 0.95 } }],
      [b, "retail", 1, 0.4, "gmp", undefined, undefined, undefined, 0.5, 2e6], [b, "office", 0.2, 0.01],
      // a build-to-suit drawn around (an office user, and housing, which no build-to-suit takes); a product on its site
      [b, "office", 8, 0.6, "gmp", undefined, { bts: { name: "Acme", sector: "finance", credit: 2, use: "office", sf: 4e4, rentPsf: 48, termM: 180, tiPsf: 90, recovery: "base", signedM: s.month } }],
      [b, "multifamily", 8, 0.6, "gmp", undefined, { bts: { name: "Acme", sector: "finance", credit: 1, use: "multifamily", sf: 4e4, rentPsf: 30, termM: 120, tiPsf: 20, recovery: "gross", signedM: s.month } }],
    ]).concat(
      // each product on dirt of the sizes it is laid out on (a pad's acre to a power centre's forty)
      PRODUCT_LOTS.flatMap((b) => ["pad", "strip", "community", "power", "flex", "shallowbay"].map((k) => [b, k === "flex" || k === "shallowbay" ? "industrial" : "retail", 1, 0.4, "gmp", undefined, { product: k }])),
    ),
  },
};
