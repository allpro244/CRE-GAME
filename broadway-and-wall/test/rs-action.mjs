// THE PLAYER'S ACTIONS IN RUST (RUST_PORT_PLAN.md phase 4): each action the interface calls, run in
// TypeScript and in Rust (engine-rs actions/, action_json) on the same states with the same arguments, and
// the whole state after it, the error, the message and whatever else it returns compared.
//
//   node tools/engine-rs.mjs --typed-state <dir>
//   node test/rs-action.mjs --typed <dir> [--months 6] [--seeds 550991,12007] [--actions drawLoc,...] [--fuzz 3]
//
// The states are a game's months in which the player bought buildings with loans (so a debt action has
// something to act on), each also jittered `--fuzz` times; on odd copies an action's PREP shapes the state
// for its rarer branches. Every action must have changed a state somewhere and refused somewhere, or the
// replay proves nothing about it (the run fails naming it).
import { assertFreshBundle } from "./fresh.mjs";
import { createRequire } from "node:module";

assertFreshBundle();
const E = await import("./.engine.mjs");
const { loadCity, appWhere } = await import("./city.mjs");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const TYPED = arg("--typed");
if (!TYPED) { console.error("rs-action: --typed <dir> (node tools/engine-rs.mjs --typed-state <dir>)"); process.exit(2); }
const rs = createRequire(import.meta.url)(`${TYPED}/engine_rs.js`);
const MONTHS = Number(arg("--months", 6));
const SEEDS = arg("--seeds", "550991,12007").split(",").map(Number);
const FUZZ = Number(arg("--fuzz", 3));

const city = loadCity(0, E.normalizeParcels);
const { parcels, bbls, adjacency } = city;
{ const n = rs.parcels_load(JSON.stringify(parcels)); if (String(n).startsWith("error")) { console.error(`rs-action: parcels_load: ${n}`); process.exit(1); } }
{ const n = rs.adjacency_load(JSON.stringify(adjacency ?? null)); if (String(n).startsWith("error")) { console.error(`rs-action: adjacency_load: ${n}`); process.exit(1); } }

let lcg = 0x5bd1e995;
const rand = () => ((lcg = (Math.imul(lcg, 1664525) + 1013904223) >>> 0) / 4294967296);
const pick = (xs) => xs[Math.floor(rand() * xs.length)];

/** The parcels a query is asked about: the player's deeds, a few listings, a bare lot and a building nobody lists. */
const OTHER = [bbls.find((b) => parcels[b].class === "land" && parcels[b].lotArea > 4000), bbls.find((b) => parcels[b].class === "office" && parcels[b].bldgArea > 20000)].filter(Boolean);
const held = (s) => Object.keys(s.holdings ?? {});
const someBbls = (s) => [...held(s), ...s.listings.slice(0, 3).map((l) => l.bbl), ...OTHER];
const rec = (s, b) => E.resolveRec(parcels, s, b);
const H = (s, b) => s.holdings[b];
const USES = ["office", "retail", "industrial", "multifamily"];
const usesOf = (s, b) => { const r = rec(s, b); return r ? [...new Set([...E.uses(r), "multifamily"])] : []; };
/** A holding's shapes the queries' branches turn on: free rent running, a leased fee, the flats' own rent, the market occupancy. */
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
function QUERIES() {
  const q = (ts, cases, extra = {}) => ({ read: true, noWhy: true, ts, cases, prep: prepHeld, ...extra });
  // value.ts
  const out = {
    initialCondition: q((s, [b]) => E.initialCondition(rec(s, b)), (s) => someBbls(s).map((b) => [b])),
    marketAppraisal: q((s, [b, g]) => E.marketAppraisal(s, rec(s, b), b, g, parcels),
      (s) => someBbls(s).flatMap((b) => { const h = H(s, b); return h ? [[b, h.condition]] : [[b, undefined], [b, E.initialCondition(rec(s, b))], [b, "worn"]]; })),
    useRentableSf: q((s, [b, u]) => E.useRentableSf(rec(s, b), u), (s) => someBbls(s).flatMap((b) => usesOf(s, b).map((u) => [b, u]))),
    marketRentPsfYr: q((s, [b, c, i]) => E.marketRentPsfYr(rec(s, b), s.econ, c, i),
      (s) => someBbls(s).flatMap((b) => { const h = H(s, b); return h ? [[b, h.condition, h.condIdx], [b, h.condition]] : [[b, E.initialCondition(rec(s, b))], [b, "good"]]; })),
    flatsRollPsf: q((s, [b]) => E.flatsRollPsf(rec(s, b), s.econ, H(s, b)), (s) => held(s).map((b) => [b])),
    useRentPsfYr: q((s, [b, c, u, i]) => E.useRentPsfYr(rec(s, b), s.econ, c, u, i),
      (s) => someBbls(s).flatMap((b) => { const h = H(s, b); return usesOf(s, b).map((u) => h ? [b, h.condition, u, h.condIdx] : [b, E.initialCondition(rec(s, b)), u]); })),
    operatingStatement: q((s, [b, m]) => E.operatingStatement(rec(s, b), s.econ, H(s, b), m ?? Infinity), (s) => held(s).flatMap((b) => [[b, s.month], [b, undefined]])),
    recoveryOf: q((s, [b, i]) => E.recoveryOf(H(s, b).tenants[i]), (s) => held(s).flatMap((b) => H(s, b).tenants.map((_, i) => [b, i])),
      { prep: (x) => { prepHeld(x); for (const h of Object.values(x.holdings ?? {})) for (const t of h.tenants ?? []) { const v = rand(); if (v < 0.3) delete t.recovery; if (v < 0.5) t.net = !t.net; } } }),
    landValue: q((s, [b]) => E.landValue(rec(s, b), s.econ), (s) => someBbls(s).map((b) => [b])),
    physicalOcc: q((s, [b]) => E.physicalOcc(rec(s, b), H(s, b)), (s) => held(s).map((b) => [b])),
    assetValue: q((s, [b, c, i]) => E.assetValue(rec(s, b), s.econ, c, i),
      (s) => someBbls(s).flatMap((b) => { const h = H(s, b); return h ? [[b, h.condition, h.condIdx]] : [[b, E.initialCondition(rec(s, b))], [b, "standard"]]; })),
    capRateFor: q((s, [b, c, i]) => E.capRateFor(rec(s, b), s.econ, c, i),
      (s) => someBbls(s).flatMap((b) => { const h = H(s, b); return h ? [[b, h.condition, h.condIdx]] : [[b, E.initialCondition(rec(s, b))], [b, "worn", 0.3]]; })),
    plateOf: q((s, [b]) => E.plateOf(rec(s, b)), (s) => someBbls(s).map((b) => [b])),
    remainingAbatement: q((s, [b, m]) => E.remainingAbatement(H(s, b), m), (s) => held(s).flatMap((b) => [[b, s.month], [b, s.month + 7]])),
  };
  // leasing.ts: the letters are arguments (the interface holds the letter): the state's own, and one of each kind
  // written for each deed, its fee as the interface reads it (exclusiveFeeRate) and the house rate
  const letters = (s) => [...(s.lois ?? []), ...held(s).flatMap((b) => ["new", "renewal", "expansion", "prelease"].map((kind, i) => ({
    id: 900 + i, bbl: b, kind, name: "Probe Tenant LLC", sector: "law", credit: i % 3, sf: 1500 + 9000 * rand(), rentPsf: 20 + 60 * rand(),
    termM: 36 + Math.floor(rand() * 96), tiPsf: rand() < 0.3 ? 0 : 60 * rand(), freeM: Math.floor(rand() * 8), net: rand() < 0.5, expiresM: s.month + 2,
    ...(rand() < 0.5 ? { bumpPct: rand() < 0.2 ? NaN : 4 * rand() } : {}), ...(rand() < 0.4 ? { demiseCost: 2e5 * rand() } : {}),
  })))];
  const prepBroker = (x) => { prepHeld(x); for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.5) h.broker = true; };
  Object.assign(out, {
    walt: q((s, [b, m]) => E.walt(H(s, b), m), (s) => held(s).flatMap((b) => [[b, s.month], [b, s.month + 30]]),
      { prep: (x) => { prepHeld(x); for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.3) h.tenants = []; } }),
    useVacantSf: q((s, [b, u, m]) => E.useVacantSf(rec(s, b), H(s, b), u, m), (s) => held(s).flatMap((b) => usesOf(s, b).flatMap((u) => [[b, u, s.month], [b, u, undefined]])),
      { prep: (x) => { prepHeld(x); for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.6) h.makeReady = [...(h.makeReady ?? []), { sf: 2000 * rand(), readyM: x.month + 2, ...(rand() < 0.7 ? { use: USES[Math.floor(rand() * 4)] } : {}) }]; } }),
    minLettableSf: q((s, [b, u]) => E.minLettableSf(rec(s, b), u), (s) => someBbls(s).flatMap((b) => usesOf(s, b).map((u) => [b, u]))),
    loiSigningCost: q((s, [l, f]) => E.loiSigningCost(l, f), (s) => letters(s).flatMap((l) => [[l, E.exclusiveFeeRate(s.holdings[l.bbl], l)], [l, undefined]]), { prep: prepBroker }),
    loiSigningCash: q((s, [l, f]) => E.loiSigningCash(l, f), (s) => letters(s).map((l) => [l, E.exclusiveFeeRate(s.holdings[l.bbl], l)]), { prep: prepBroker }),
    bumpOf: q((s, [t]) => E.bumpOf(t), (s) => [...letters(s), ...held(s).flatMap((b) => H(s, b).tenants)].map((t) => [t])),
    exclusiveFeeRate: q((s, [b, l]) => E.exclusiveFeeRate(s.holdings[b], l), (s) => letters(s).flatMap((l) => [[l.bbl, l], [l.bbl, undefined]]), { prep: prepBroker }),
    isCommercial: q((s, [b]) => E.isCommercial(rec(s, b)), (s) => someBbls(s).map((b) => [b])),
    vacantSf: q((s, [b]) => E.vacantSf(rec(s, b), H(s, b)), (s) => held(s).map((b) => [b])),
    // mix.ts, space.ts
    dominantUse: q((s, [b]) => E.dominantUse(rec(s, b)), (s) => someBbls(s).map((b) => [b])),
    uses: q((s, [b]) => E.uses(rec(s, b)), (s) => someBbls(s).map((b) => [b])),
    useSf: q((s, [b, u]) => E.useSf(rec(s, b), u), (s) => someBbls(s).flatMap((b) => usesOf(s, b).map((u) => [b, u]))),
    availability: q((s, [k]) => E.availability(s.econ, k), () => USES.map((k) => [k]),
      { prep: (x) => { const v = rand(); if (v < 0.3) delete x.econ.sublet; else if (v < 0.5) for (const k of Object.keys(x.econ.cityVac)) if (rand() < 0.5) delete x.econ.cityVac[k]; else if (v < 0.6) for (const k of Object.keys(x.econ.stock)) if (rand() < 0.5) delete x.econ.stock[k]; } }),
  });
  // dev.ts, absorption.ts, pricing.ts, market.ts
  Object.assign(out, {
    replacementCost: q((s, [b]) => E.replacementCost(rec(s, b), s.econ), (s) => someBbls(s).map((b) => [b])),
    currentAskPsfYr: q((s, [b, u]) => E.currentAskPsfYr(rec(s, b), s.econ, H(s, b), u), (s) => held(s).flatMap((b) => usesOf(s, b).map((u) => [b, u])),
      { prep: (x) => { prepHeld(x); for (const h of Object.values(x.holdings ?? {})) { const v = rand(); if (v < 0.3) delete h.ask; else if (v < 0.5 && h.ask) for (const k of Object.keys(h.ask)) h.ask[k].a = 0; if (rand() < 0.4) h.darkMs = Math.floor(rand() * 30); if (rand() < 0.3) h.stance = 1; } } }),
    // as the banks' desk and the markets' money strip call it: each bank's income product on its own benchmark
    bankRatePct: q((s, [bn, sp, t]) => E.bankRatePct(bn, sp, t), (s) => [
      ...E.PRODUCTS.filter((p) => !p.mezz).flatMap((p) => { const bench = p.floating ? E.shortIndexOf(s.econ) : s.econ.indexRate, sp = E.productSpread(s, p); return [[bench, sp, { rel: E.relDiscount(s, p) }], [bench, sp]]; }),
      [-3, 1, {}], [5, 2, { standingAdd: 0.5, rel: 0.25, dealAdd: 0.1 }], [0.015, 0.02, { rel: 0.3 }]]),
    shortIndexOf: q((s) => E.shortIndexOf(s.econ), () => [[]],
      { prep: (x) => { const v = rand(); if (v < 0.4) delete x.econ.shortIndex; if (v < 0.2) delete x.econ.nat; } }),
  });
  return out;
}

/**
 * Each action: how TypeScript calls it (`ts(s, args)` returns its result object), the argument lists to try on
 * a state (`cases(s)`), and a PREP for odd fuzz copies.
 */
const ACTIONS = {
  // credit.ts: the line drawn (nothing, a little, what is left, too much) and paid down
  drawLoc: {
    ts: (s, a) => E.drawLoc(s, parcels, ...a),
    cases: (s) => { const av = E.locAvailable(s, parcels); return [[0], [-5e4], [NaN], [5e4], [Math.max(1, av * 0.5)], [av], [av + 1e5], [1e12]]; },
    prep: (x) => { const u = rand(); if (u < 0.3) x.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 }; else if (u < 0.5) x.loc.balance = (x.loc.balance ?? 0) + 5e6; if (rand() < 0.3) x.sponsor = { events: [{ m: x.month - 2, kind: "deficiency", address: "1 Main St", amount: 4e5 }] }; },
  },
  // debt.ts payOffLoan: every deed, one not held; the player flush or not, a deed pledged to the facility, a JV
  // partner, a mezz behind the senior, a penalty, a balance already zero, a fund deed near its advance cap
  payOffLoan: {
    ts: (s, a) => E.payOffLoan(s, parcels, ...a),
    cases: (s) => [...Object.keys(s.holdings ?? {}).map((b) => [b]), ["9999999999"]],
    prep: (x) => {
      const hs = Object.values(x.holdings ?? {});
      const u = rand();
      if (u < 0.3) x.cash = 5e8; else if (u < 0.5) x.cash = 1e4;
      hs.forEach((h, i) => {
        if (!h.loan) return;
        const v = rand();
        if (v < 0.15) h.jv = { partner: "Partner LP", share: 0.3, sinceM: x.month - 6, price: 1e6 };
        else if (v < 0.3) h.mezz = { ...h.loan, holder: "Cordage Debt Partners", balance: 3e5, principal: 3e5, recourse: false, monthlyPmt: 3000 };
        else if (v < 0.4) h.loan.balance = 0;
        if (rand() < 0.4) { h.loan.prepay = ["open", "stepdown", "yieldmaint"][Math.floor(rand() * 3)]; h.loan.prepayUntilM = x.month + 24; }
        if (i === 0 && rand() < 0.2) x.facility = { bbls: [h.bbl], balance: 1e6, drawn: 1e6, ratePct: 6, lender: "First Harbor Bank", productId: "harbor", originM: x.month - 10, maturityM: x.month + 40, ioUntilM: x.month, amortYears: 30, monthlyPmt: 6e3, minDSCR: 1.2, maxLTV: 0.7, recourse: true };
      });
      if (rand() < 0.15 && hs[1]?.loan) { delete hs[1].loan; hs[1].loan = null; }
    },
  },
  // debt.ts paydownLoan: each deed by nothing, a bad amount, a little, half, and the whole balance; the payOffLoan
  // states, and covenants breached (a sweep on, months in breach) that a smaller loan may cure
  paydownLoan: {
    ts: (s, a) => E.paydownLoan(s, parcels, ...a),
    cases: (s) => [...Object.values(s.holdings ?? {}).flatMap((h) => { const b = h.loan?.balance ?? 1e6; return [[h.bbl, 0], [h.bbl, NaN], [h.bbl, 1e5], [h.bbl, b * 0.5], [h.bbl, b * 0.95], [h.bbl, b]]; }), ["9999999999", 1e5]],
    prep: (x) => {
      ACTIONS.payOffLoan.prep(x);
      for (const h of Object.values(x.holdings ?? {})) if (h.loan && rand() < 0.5) { h.loan.dscrFail = rand() < 0.6; h.loan.breachMs = Math.floor(rand() * 4); h.loan.sweep = true; h.loan.cleanQs = 1; }
    },
  },
  // debt.ts placeMezz: each deed and one not held; a senior Cordage or private holds, mezz already on, the
  // facility, a workout, a fund deed, a big senior that leaves no room, the line drawn (the idle-cash sweep)
  placeMezz: {
    ts: (s, a) => E.placeMezz(s, parcels, ...a),
    cases: (s) => [...Object.keys(s.holdings ?? {}).map((b) => [b]), ["9999999999"]],
    prep: (x) => {
      const hs = Object.values(x.holdings ?? {});
      if (rand() < 0.4) x.loc = { ...(x.loc ?? {}), balance: (x.loc?.balance ?? 0) + 3e6 * rand() };
      hs.forEach((h, i) => {
        if (!h.loan) return;
        const v = rand();
        if (v < 0.1) h.loan.product = ["cordage", "bridge", "pelican", "conduit"][Math.floor(rand() * 4)];
        else if (v < 0.2) h.loan.holder = "Some Fund LP";
        else if (v < 0.3) h.mezz = { ...h.loan, holder: "Cordage Debt Partners", balance: rand() < 0.5 ? 0 : 3e5, principal: 3e5 };
        else if (v < 0.4) { x.workouts = { ...(x.workouts ?? {}), [h.bbl]: { bbl: h.bbl, lender: "First Harbor Bank", startM: x.month - 2, stage: "notice", cause: "covenant", cure: 1e5, decideM: x.month + 4, asks: 0, missedMs: 0 } }; }
        else if (v < 0.5) h.loan.balance *= 0.3 + rand();
        if (i === 0 && rand() < 0.15) x.facility = { bbls: [h.bbl], balance: 1e6, drawn: 1e6, ratePct: 6, lender: "First Harbor Bank", productId: "harbor", originM: x.month - 10, maturityM: x.month + 40, ioUntilM: x.month, amortYears: 30, monthlyPmt: 6e3, minDSCR: 1.2, maxLTV: 0.7, recourse: true };
        if (i === 1 && rand() < 0.2) h.jv = { partner: "Partner LP", share: 0.3, sinceM: x.month - 6, price: 1e6 };
      });
      if (rand() < 0.3) x.sponsor = { events: [{ m: x.month - 2, kind: "deficiency", address: "1 Main St", amount: 4e5 }] };
    },
  },
  // read only: the quote the mezz panel shows (the same states)
  mezzQuote: {
    read: true,
    ts: (s, a) => E.mezzQuote(s, parcels, ...a),
    cases: (s) => ACTIONS.placeMezz.cases(s),
    prep: (x) => ACTIONS.placeMezz.prep(x),
  },
  // ---- DEVELOPMENT AND PLANNING (engine-rs actions/dev.rs)
  // dev.ts setOpsPolicy: each service and plan, asks over, under and at the market (one rounding to -0, one past
  // the lowest post), applied to the book or not; a leased fee the policy must skip. It has no refusal.
  setOpsPolicy: {
    noWhy: true,
    ts: (s, a) => ({ s: E.setOpsPolicy(s, ...a) }),
    cases: () => [[{ service: -1, plan: 0 }], [{ service: 0, plan: 1, stance: 0.5 }], [{ service: 1, plan: 1, stance: -1.3 }, false],
      [{ service: 0, plan: 0, stance: -0.04 }], [{ service: 1, plan: 0, stance: -20 }], [{ service: -1, plan: 1, stance: 2 }, true]],
    prep: (x) => { for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.4) h.groundLeased = true; },
  },
  // zoning.ts contestLandmark: each deed and one not held; calendared, designated, already contested, counsel
  // the player cannot pay for
  contestLandmark: {
    ts: (s, a) => E.contestLandmark(s, parcels, ...a),
    cases: (s) => [...held(s).map((b) => [b]), ...OTHER.map((b) => [b])],
    prep: (x) => {
      x.landmarkCalendar = { ...(x.landmarkCalendar ?? {}) };
      for (const b of [...held(x), ...OTHER]) {
        const v = rand();
        if (v < 0.35) x.landmarkCalendar[b] = { calM: x.month - 2, voteM: x.month + 4 };
        else if (v < 0.55) x.landmarks = { ...(x.landmarks ?? {}), [b]: x.month - 30 };
        else if (v < 0.65) x.landmarkCalendar[b] = { calM: x.month - 2, voteM: x.month + 4, contest: { by: "player", m: x.month - 1, cost: 2e5 } };
      }
      if (rand() < 0.3) { x.cash = 1e4; x.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 }; }
    },
  },
  // zoning.ts fileVariance: each deed at the default ask, the smallest, a large one; one not held; an application
  // pending (the old single slot too), a landmark, relief already won, fees the player cannot pay
  fileVariance: {
    ts: (s, a) => E.fileVariance(s, parcels, ...a),
    cases: (s) => [...held(s).flatMap((b) => [[b], [b, 0], [b, 9], [b, 60]]), ...OTHER.map((b) => [b])],
    prep: (x) => {
      const hs = held(x);
      hs.forEach((b, i) => {
        const v = rand();
        if (v < 0.2) x.varianceApps = { ...(x.varianceApps ?? {}), [b]: { bbl: b, filedM: x.month - 2, decideM: x.month + 8, cost: 3e5, grant: 1.2, targetFar: 9 } };
        else if (v < 0.3) x.varianceApp = { bbl: b, filedM: x.month - 2, decideM: x.month + 8, cost: 3e5, grant: 1.2 };
        else if (v < 0.4) x.landmarks = { ...(x.landmarks ?? {}), [b]: x.month - 30 };
        else if (v < 0.6) x.variance = { ...(x.variance ?? {}), [b]: 1 + i };
      });
      if (rand() < 0.3) { x.cash = 1e4; x.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 }; }
    },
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
  // ---- READ-ONLY QUERIES (engine-rs actions/queries.rs): the interface's calls, a parcel record passed as its
  // bbl (resolveRec, as the interface resolves it) and a holding as its bbl. `noWhy`: the TS result has no `why`,
  // so there is no refused side to reach.
  ...QUERIES(),
  repayLoc: {
    ts: (s, a) => E.repayLoc(s, ...a),
    cases: (s) => [[0], [-1], [NaN], [1e4], [(s.loc?.balance ?? 0) / 2], [s.loc?.balance ?? 0], [1e12]],
    prep: (x) => { const u = rand(); if (u < 0.25) x.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 }; else x.loc.balance = (x.loc.balance ?? 0) + 2e6 * rand(); if (rand() < 0.3) x.cash = -5e4; else if (rand() < 0.3) x.cash = 3e5; },
  },
};

function jitter(o, depth) {
  if (!o || typeof o !== "object" || o.__ta) return;
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (typeof v === "number" && Number.isFinite(v)) o[k] = rand() < 0.15 ? v : v * (rand() * 4 - 1) + (v === 0 && rand() < 0.3 ? rand() - 0.5 : 0);
    else if (depth > 0) jitter(v, depth - 1);
  }
}
function b64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }
const replacer = (_k, v) => ArrayBuffer.isView(v) && !(v instanceof DataView) ? { __ta: v.constructor.name, b64: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v;
const reviver = (_k, v) => {
  if (v && typeof v === "object" && typeof v.__ta === "string" && typeof v.b64 === "string") {
    const bin = atob(v.b64); const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new globalThis[v.__ta](u8.buffer);
  }
  return v;
};
const noNegZero = (_k, v) => (Object.is(v, -0) ? 0 : v);
function diff(a, b, path, out, max = 12) {
  if (out.length >= max) return;
  if (typeof a === "number" && typeof b === "number") { if (!Object.is(a, b)) out.push(`${path}: ${a} (TypeScript) vs ${b} (Rust)`); return; }
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") { if (a !== b) out.push(`${path}: ${JSON.stringify(a)?.slice(0, 80)} vs ${JSON.stringify(b)?.slice(0, 80)}`); return; }
  if (Array.isArray(a) !== Array.isArray(b)) { out.push(`${path}: array vs object`); return; }
  if (Array.isArray(a)) {
    if (a.length !== b.length) { out.push(`${path}: length ${a.length} vs ${b.length}`); return; }
    for (let i = 0; i < a.length; i++) diff(a[i], b[i], `${path}[${i}]`, out, max);
    return;
  }
  for (const k of Object.keys(a)) { if (!(k in b)) out.push(`${path}.${k}: only in TypeScript`); else diff(a[k], b[k], `${path}.${k}`, out, max); }
  for (const k of Object.keys(b)) if (!(k in a)) out.push(`${path}.${k}: only in Rust`);
}

/** A purse that buys a few let buildings with a bank's loan, so the months carry the player's debt. */
function buyWithLoans(g) {
  const lots = g.listings.map((l) => ({ l, rec: E.resolveRec(parcels, g, l.bbl) }))
    .filter((x) => x.rec && x.rec.class !== "land" && x.rec.bldgArea > 4000 && x.l.ask > 600_000 && x.l.ask < g.cash * 0.25);
  let n = 0;
  for (const x of lots) {
    if (n >= 3) break;
    for (const prod of ["harbor", "savings", "cordage"]) {
      const r = E.executePurchase(g, parcels, x.l.bbl, x.l.ask, prod, false, 1);
      if (!r.err && r.s.holdings[x.l.bbl]) { g = r.s; n++; break; }
    }
  }
  return g;
}

const STEPS = (arg("--actions") ?? Object.keys(ACTIONS).join(",")).split(",");
let checked = 0, bad = 0;
const moved = {}, refused = {}, why = {};
for (const seed of SEEDS) {
  let g = E.firstListings(E.newGame(seed, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls);
  for (let m = 0; m <= MONTHS; m++) {
    if (m > 0) g = E.advanceMonth(g, parcels, bbls, adjacency);
    if (g.gameOver) g = { ...g, gameOver: null };
    if (m > 0 && Object.keys(g.holdings).length < 3) g = buyWithLoans(g);
    const base = JSON.stringify(g, replacer);
    for (let f = 0; f <= FUZZ; f++) {
      let text = base;
      if (f > 0) { const x = JSON.parse(base); const { month, seed: sd } = x; jitter(x, 0); jitter(x.econ, 1); jitter(x.loc, 0); x.month = month; x.seed = sd; text = JSON.stringify(x); }
      for (const name of STEPS) {
        const A = ACTIONS[name];
        let text1 = text;
        if (f % 2 === 1 && A.prep) { const x = JSON.parse(text); A.prep(x); text1 = JSON.stringify(x); }
        // a read-only query reads one copy of the state for all its cases, and checks Rust's state whole once:
        // every later case must hand back the same text
        const shared = A.read ? JSON.parse(text1, reviver) : null;
        let st0 = null;
        for (const args of A.cases(shared ?? JSON.parse(text1, reviver))) {
          const ts = shared ?? JSON.parse(text1, reviver);
          let r;
          try { r = A.ts(ts, args); } catch (err) { if (!f) throw err; continue; }
          // a read-only quote returns a plain object: the state must come back as it went in, and "refused" is a why
          const { s: after, err, msg, ...rest } = A.read ? { s: st0 ? null : JSON.parse(text1, reviver), err: r?.why, read: r } : r;
          const got = rs.action_json(name, JSON.stringify(args), text1);
          if (got.startsWith("error: ")) { console.error(`FAIL  seed ${seed} month ${g.month} fuzz ${f} ${name}(${JSON.stringify(args)}): ${got}`); process.exit(1); }
          const [st, head, ret] = got.split("\u0001");
          const out = [];
          if (!A.read || st0 === null) { diff(JSON.parse(JSON.stringify(after, replacer)), JSON.parse(st), "$", out); if (A.read) st0 = st; }
          else if (st !== st0) out.push("the state Rust handed back differs from the first case's");
          const h = JSON.parse(head);
          if (!A.read && (err ?? null) !== (h.err ?? null)) out.push(`err: ${JSON.stringify(err)} vs ${JSON.stringify(h.err)}`);
          if ((msg ?? null) !== (h.msg ?? null)) out.push(`msg: ${JSON.stringify(msg)} vs ${JSON.stringify(h.msg)}`);
          if (A.read) diff(JSON.parse(JSON.stringify(rest.read) ?? "null"), JSON.parse(ret, noNegZero), "return", out);
          else if (Object.keys(rest).length || ret !== "null") diff(JSON.parse(JSON.stringify(Object.keys(rest).length ? rest : null)), JSON.parse(ret, noNegZero), "return", out);
          checked++;
          if (err) refused[name] = (refused[name] ?? 0) + 1; else moved[name] = (moved[name] ?? 0) + 1;
          // which refusal (its first words, and whether the standing note rides on it): the branches a replay reached
          { const k = `${name}: ${err ? err.slice(0, 28) + (/ The bank cut| standing/.test(err) ? " +standing" : "") : `done${msg ? ` · ${msg.replace(/[\d$,.]+/g, "#").slice(0, 34)}` : ""}`}`; why[k] = (why[k] ?? 0) + 1; }
          if (out.length) { bad++; console.error(`FAIL  seed ${seed} month ${g.month} fuzz ${f} ${name}(${JSON.stringify(args).slice(0, 80)}):\n        ${out.join("\n        ")}`); }
        }
      }
    }
  }
  console.log(`ok    seed ${seed}: ${STEPS.length} action(s) on ${MONTHS + 1} states, each also ${FUZZ} times jittered`);
}
for (const [k, n] of Object.entries(why).sort()) console.log(`      ${k}: ${n}`);
for (const name of STEPS) {
  console.log(`      ${name}: done ${moved[name] ?? 0}, refused ${refused[name] ?? 0}`);
  if (!moved[name] || (!refused[name] && !ACTIONS[name].noWhy)) { console.error(`FAIL  ${name} was never ${moved[name] ? "refused" : "done"}: the replay proves nothing about that side`); bad++; }
}
console.log(bad ? `rs-action: ${bad} of ${checked} replays differ` : `rs-action: ${STEPS.join(", ")} in Rust leave every value as TypeScript does (${checked} replays)`);
process.exit(bad ? 1 : 0);
