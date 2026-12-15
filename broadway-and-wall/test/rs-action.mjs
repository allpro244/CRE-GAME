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

/** The month-0 state and the month before this one (periodRecap's earlier side), as JSON. */
const EARLIER = { first: null, prev: null };
let lcg = 0x5bd1e995;
const rand = () => ((lcg = (Math.imul(lcg, 1664525) + 1013904223) >>> 0) / 4294967296);
const pick = (xs) => xs[Math.floor(rand() * xs.length)];

/** The parcels a query is asked about: the player's deeds, a few listings, a bare lot and a building nobody lists. */
const OTHER = [bbls.find((b) => parcels[b].class === "land" && parcels[b].lotArea > 4000), bbls.find((b) => parcels[b].class === "office" && parcels[b].bldgArea > 20000)].filter(Boolean);
const held = (s) => Object.keys(s.holdings ?? {});
const SAMPLE = bbls.filter((_, i) => i % 97 === 5);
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
  // history.ts, owners.ts, rivals.ts, actions.ts' sale reads, plates.ts
  const firmBbls = (s) => (s.rivals ?? []).flatMap((r) => r.bbls.slice(0, 2));
  const logBbls = (s) => [...Object.keys(s.propertyLog ?? {}).slice(0, 6), ...(s.comps ?? []).slice(0, 6).map((c) => c.bbl)];
  const sample = SAMPLE;
  const prices = (h) => { const c = Math.max(1e5, h.costBasis); return [0, 1e5, Math.round(c * 0.3), Math.round(c * 0.7), c, Math.round(c * 1.6), c * 4]; };
  const MIXES = [{ retail: 0.2, office: 0.8 }, { retail: 0.15, industrial: 0.25, office: 0.6 }, { retail: 0.1, office: 0.5, multifamily: 0.4 }, { industrial: 0.7, retail: 0.3 }, { multifamily: 1 }];
  Object.assign(out, {
    // the log, an old save's (no log: the comps fold in), a log and the tape both holding the same trade
    propertyTimeline: q((s, [b]) => E.propertyTimeline(s, b), (s) => [...new Set([...logBbls(s), ...someBbls(s)])].map((b) => [b]),
      { prep: (x) => { const v = rand(); if (v < 0.4) delete x.propertyLog; else if (v < 0.7) for (const c of (x.comps ?? []).slice(0, 4)) (x.propertyLog[c.bbl] ??= []).push({ m: c.m, kind: "trade", party: c.buyer, amount: c.price }); for (const c of x.comps ?? []) if (rand() < 0.3) { c.distress = rand() < 0.5; c.offMarket = rand() < 0.5; } } }),
    // a deed of the player's, a firm's, the city's, a retired family's pin, a sold deed's salt, one not in the table
    holderOf: q((s, [b]) => E.holderOf(s, parcels, b), (s) => [...new Set([...someBbls(s), ...firmBbls(s), ...sample, ...Object.keys(s.civicLand ?? {}).slice(0, 2), "9999999999"])].map((b) => [b]),
      { prep: (x) => {
        const r = x.retiredHolders?.[0];
        for (const b of sample) { const v = rand(); if (v < 0.2) (x.deedSalt ??= {})[b] = x.month - Math.floor(rand() * 30); else if (v < 0.35 && r) { (x.deedHolder ??= {})[b] = { id: r.id, m: x.month - 3 }; if (rand() < 0.4) (x.lastTradeM ??= {})[b] = x.month - 1; } else if (v < 0.4) (x.civicLand ??= {})[b] = { kind: "park", fromM: x.month }; }
      } }),
    ownerOf: q((s, [b]) => E.ownerOf(s, b), (s) => [...new Set([...firmBbls(s), ...someBbls(s), "9999999999"])].map((b) => [b]),
      { prep: (x) => { const rs = x.rivals ?? []; if (rs.length > 1 && rs[0].bbls.length) rs[1].bbls = [...rs[1].bbls, rs[0].bbls[0]]; } }),
    // each deed at a sweep of prices (the sale screen's), on the debt states: a JV, a mezz, a penalty, the
    // facility, a workout on non-recourse paper (a short sale), a kicker, a fund deed
    saleProceedsToSeller: q((s, [b, p]) => E.saleProceedsToSeller(s, parcels, H(s, b), p), (s) => held(s).flatMap((b) => prices(H(s, b)).map((p) => [b, p])), { prep: prepSale }),
    sellerCashAtClose: q((s, [b, p]) => E.sellerCashAtClose(s, parcels, H(s, b), p), (s) => held(s).flatMap((b) => prices(H(s, b)).map((p) => [b, p])), { prep: prepSale }),
    saleClosesIntoExchange: q((s, [b, t]) => E.saleClosesIntoExchange(s, H(s, b), t), (s) => held(s).flatMap((b) => [[b, 0], [b, 1e5], [b, -5], [b, NaN], [b, E.saleProceedsToSeller(s, parcels, H(s, b), H(s, b).costBasis * 1.5).tax]]), { prep: prepSale }),
    // the city's buildings, and ones delivered mixed: two or three commercial uses, flats over shops, too few floors for each
    stacksOf: q((s, [b]) => E.stacksOf(rec(s, b)), (s) => [...new Set([...someBbls(s), ...sample])].map((b) => [b]),
      { prep: (x) => { for (const b of sample) if (rand() < 0.5 && parcels[b].class !== "land") { const mix = pick(MIXES); x.built[b] = { class: Object.keys(mix).at(-1), mix, bldgArea: 2e4 + 3e5 * rand(), floors: pick([1, 2, 3, 6, 14, 40]), yearBuilt: 2026 }; } } }),
  });
  // the screens' summary reads (sim.ts, goals.ts, standing.ts)
  const GOALS = ["street", "nw100", "builder", "landlord", "manager", "nw500", "developer"];
  const bucket = (x) => (x === null || x === undefined ? "null" : typeof x === "object" ? "object" : String(x));
  Object.assign(out, {
    // the top bar's cash flow on the debt states: mezz, the facility, the line drawn, construction loans
    portfolioMonthlyCF: q((s) => E.portfolioMonthlyCF(s, parcels), () => [[]],
      { prep: (x) => { prepSale(x); if (rand() < 0.5) x.loc.balance = 4e6 * rand(); else x.loc.balance = 0; for (const d of Object.values(x.developments ?? {})) d.loanBalance = 1e7 * rand(); }, copies: 2 }),
    // every goal, met and not, past its deadline, already settled
    goalProgress: q((s) => E.goalProgress(s, parcels), () => [[]], { prep: prepGoal, copies: 6, tag: (r) => (r ? `${r.share >= 1 ? "met" : r.share > 0 ? "part" : "none"}` : "null") }),
    goalVerdict: q((s) => E.goalVerdict(s, parcels), () => [[]], { prep: prepGoal, copies: 6, tag: bucket }),
    // each year asked, closed or not, with the year's marks, books, stamps and milestones written in
    yearReview: q((s, [y, list, sy]) => E.yearReview(s, y, list, sy), () => [-2, -1, 0, 1, 2, 3, 4, 1.5].map((y) => [y, E.MILESTONES, E.START_YEAR]).concat([[1, [], 1990]]),
      { prep: prepYears, copies: 3, tag: (r) => (r ? (r.verdict.split(/[ .]/).slice(0, 2).join(" ")) : "null") }),
    // the month before, the opening, and the same state twice
    periodRecap: q((s, [a]) => E.periodRecap(a, s), (s) => [EARLIER.prev, EARLIER.first].filter(Boolean).map((t) => [JSON.parse(t, reviver)]).concat([[s]])),
  });
  // batch 3: the screens' reads (value.ts, leasing.ts, mix.ts, ownership-free; dev.ts, space.ts, history.ts, standing.ts, actions.ts)
  const disclosed = (s) => (s.listings ?? []).filter((l) => l.roll !== undefined || l.occ !== undefined).slice(0, 4).map((l) => l.bbl);
  const apBbls = (s) => Object.keys(s.approaches ?? {}).slice(0, 3);
  /** A deed's commercial vacancy cut to a sliver under its smallest suite and its flats let: the loss factor, the leg "fully let". */
  function prepSliver(x) {
    prepHeld(x);
    for (const h of Object.values(x.holdings ?? {})) {
      const r = E.resolveRec(parcels, x, h.bbl);
      if (!r || rand() < 0.4) continue;
      const u = E.dominantUse(r), t = h.tenants.find((t) => (t.use ?? u) === u);
      const free = E.useVacantSf(r, h, u);
      if (t && free > 600) t.sf += free - (rand() < 0.5 ? 300 + 400 * rand() : 0);
      h.occ = rand() < 0.7 ? 1 : 0.5 * rand();
      if (rand() < 0.5) h.makeReady = [{ sf: 1500 * rand(), readyM: x.month + 3, use: u }];
    }
  }
  /** The market's year of record moved: availability and real effective rent each way, a heavy package. */
  function prepBalance(x) {
    const e = x.econ, h = e.history ?? [];
    if (rand() < 0.15) { e.history = h.slice(-5); return; }
    while (h.length < 13) h.unshift({ ...(h[0] ?? {}) });
    const then = h[h.length - 13];
    then.avail = { ...(then.avail ?? {}) }; then.effRent = { ...(then.effRent ?? {}) }; then.rent = { ...(then.rent ?? {}) };
    for (const k of USES) {
      then.avail[k] = E.availability(e, k) + pick([-0.05, -0.02, 0, 0.005, 0.02, 0.06]);
      const now = (e.effRentIdx?.[k] ?? e.rentIdx[k]) / Math.max(0.01, e.cpi ?? 1);
      const v = now * pick([0.8, 0.97, 1, 1.03, 1.2]) * Math.max(0.01, then.cpi ?? 1);
      if (rand() < 0.2) { delete then.effRent[k]; then.rent[k] = v; } else then.effRent[k] = v;
      if (rand() < 0.3 && e.effRentIdx) e.effRentIdx[k] = e.rentIdx[k] * pick([0.8, 0.95, 1]);
    }
    if (rand() < 0.2) then.cpi = undefined;
    e.history = h;
  }
  const EVENTS = (s) => [...Object.values(s.propertyLog ?? {}).flat().slice(0, 30), ...["trade", "build-start", "delivered", "demolished", "converted", "default", "major-lease", "planning", "tenant-out"].flatMap((kind, i) => [
    { m: s.month - i, kind },
    { m: s.month * 3 + i, kind, party: "Pell Street Holdings", otherParty: "Ashport Trust", amount: [4.2e6, 950, 12345.678, 0, 2.5e9][i % 5], sf: [12345.6, 0, 820][i % 3], floors: [12, 0, 3.5][i % 3], use: ["office", "", "retail"][i % 3], outcome: ["distress sale", "", "left early"][i % 3] },
  ])];
  Object.assign(out, {
    // yours, a leased fee of yours, dirt, a listing's disclosed paper, an approach's, the class model, at the ask and a sweep
    inPlace: q((s, [b, p]) => E.inPlace(rec(s, b), s, b, p), (s) => [...new Set([...someBbls(s), ...disclosed(s), ...apBbls(s), ...sample.slice(0, 4)])].flatMap((b) => [[b, s.listings.find((l) => l.bbl === b)?.ask ?? 1e6], [b, 3.3e7]]),
      { tag: (r, [b]) => (r ? (r.h ? (r.h.groundLeased ? "own leased fee" : r.h.cfHistory?.length === 0 && r.h.loan === null ? "disclosed" : "own") : r.disclosed ? "dirt" : "class model") : "null") }),
    demandNow: q((s, [b]) => E.demandNow(s, rec(s, b)), (s) => [...new Set([...someBbls(s), ...sample])].map((b) => [b]),
      { prep: (x) => { for (const b of sample) { const k = parcels[b].block; const v = rand(); if (v < 0.3) (x.blockD ??= {})[k] = 30 * rand() - 15; else if (v < 0.5) { (x.blockA ??= {})[k] = 5 * rand(); x.blockD[k] = x.blockA[k]; } else if (v < 0.6) (x.blockA ??= {})[k] = 200; } } }),
    ownedHoldingNoiYr: q((s, [b]) => E.ownedHoldingNoiYr(s, parcels, H(s, b)), (s) => held(s).map((b) => [b]),
      { prep: (x) => { prepHeld(x); for (const h of Object.values(x.holdings)) if (rand() < 0.2) h.renovatingUntilM = x.month + 4; } }),
    ownedContractNoiYr: q((s, [b]) => E.ownedContractNoiYr(s, parcels, H(s, b)), (s) => held(s).map((b) => [b]),
      { prep: (x) => { prepHeld(x); for (const h of Object.values(x.holdings)) if (rand() < 0.2) h.renovatingUntilM = x.month + 4; } }),
    scoreParts: q((s, [b, u, i]) => E.scoreParts(rec(s, b), s.econ, u, i), (s) => [...new Set([...someBbls(s), ...sample.slice(0, 6)])].flatMap((b) => [[b], [b, "retail"], [b, undefined, 0.55], [b, "multifamily", H(s, b)?.condIdx ?? 0.9]]),
      { prep: (x) => { if (rand() < 0.3) delete x.econ.tierCtx; } }),
    appraise: q((s, [b, v]) => E.appraise(b, v), (s) => [...someBbls(s), ...sample.slice(0, 8), "", "1000010001"].flatMap((b) => [[b, 1e6], [b, 37_123_456.78], [b, 0], [b, -5e5]])),
    isLeasedFee: q((s, [b]) => E.isLeasedFee(s.holdings[b]), (s) => [...held(s), "9999999999"].map((b) => [b]), { tag: (r) => String(r) }),
    occupancyRead: q((s, [b]) => E.occupancyRead(rec(s, b), H(s, b)), (s) => held(s).map((b) => [b]), { prep: prepSliver, copies: 2, tag: (r) => (r.fullyLet ? "fully let" : r.remainderSf > 0 ? "remainder" : "none") }),
    portfolioOccupancy: q((s) => E.portfolioOccupancy(s, parcels), () => [[]],
      { prep: (x) => { prepSliver(x); const hs = Object.values(x.holdings); if (rand() < 0.3) (x.merged ??= {})[hs[0]?.bbl] = "1000010001"; if (rand() < 0.2) for (const h of hs) h.groundLeased = true; }, copies: 3, tag: (r) => (r ? "object" : "null") }),
    unitStatus: q((s, [b, m]) => E.unitStatus(rec(s, b), H(s, b), m), (s) => held(s).flatMap((b) => [[b, s.month], [b, s.month + 3]]),
      { prep: (x) => { prepSliver(x); for (const h of Object.values(x.holdings)) if (rand() < 0.5) h.makeReady = [...(h.makeReady ?? []), { sf: 3000 * rand(), readyM: x.month + 2, ...(rand() < 0.7 ? { use: USES[Math.floor(rand() * 4)] } : {}) }]; } }),
    marketRentFor: q((s, [b, u, k]) => E.marketRentFor(s.econ, rec(s, b), H(s, b), u, k), (s) => held(s).flatMap((b) => usesOf(s, b).flatMap((u) => [[b, u, "effective"], [b, u, "face"]])),
      { prep: (x) => { prepHeld(x); for (const h of Object.values(x.holdings)) { if (rand() < 0.4) h.stance = pick([-1, 1, 2]); if (rand() < 0.3) h.stanceBy = { office: 1 }; } } }),
    avgUnitSf: q((s, [b]) => E.avgUnitSf(rec(s, b)), (s) => [...new Set([...someBbls(s), ...sample])].map((b) => [b]), { prep: prepMixes }),
    districtLabel: q((s, [b]) => E.districtLabel(rec(s, b)), (s) => [...new Set([...someBbls(s), ...sample])].map((b) => [b])),
    isMixedUse: q((s, [b]) => E.isMixedUse(rec(s, b)), (s) => [...new Set([...someBbls(s), ...sample])].map((b) => [b]), { prep: prepMixes, tag: (r) => String(r) }),
    maxBuildable: q((s, [b]) => E.maxBuildable(rec(s, b)), (s) => [...new Set([...someBbls(s), ...sample])].map((b) => [b])),
    deliverySchedule: q((s, [m, y]) => E.deliverySchedule(s.econ, m, y), (s) => [[s.month, 4], [s.month, 1], [s.month, 3], [s.month + 30, undefined], [s.month - 50, 2]],
      { prep: (x) => { const c = x.econ.cohorts ??= {}; for (const k of USES) if (rand() < 0.6) (c[k] ??= []).push({ m: x.month - 3, sf: 1e5 * rand() }, { m: x.month + 40, sf: 5e4 }); if (rand() < 0.2) delete x.econ.cohorts; } }),
    legVacancy: q((s, [l]) => E.legVacancy(l), (s) => E.submarkets(s, parcels, bbls).slice(0, 4).flatMap((m) => Object.values(m.legs)).map((l) => [l])),
    legRent: q((s, [l]) => E.legRent(l), (s) => E.submarkets(s, parcels, bbls).slice(0, 4).flatMap((m) => Object.values(m.legs)).map((l) => [l])),
    marketBalance: q((s, [k]) => E.marketBalance(s.econ, k), () => USES.map((k) => [k]), { prep: prepBalance, copies: 4, tag: (r) => r.state }),
    submarkets: q((s, [bs, g]) => E.submarkets(s, parcels, bs, g), () => [[bbls], [bbls, "block"]], { prep: prepMixes }),
    describePropertyEvent: q((s, [e]) => E.describePropertyEvent(e), (s) => EVENTS(s).map((e) => [e]), { tag: (r, [e]) => e.kind }),
    // each deed's ledger: pooled, from before the deed, a year held and not, recourse under water, a JV
    returnsToDate: q((s) => E.returnsToDate(s, parcels), () => [[]],
      { prep: (x) => { prepSale(x); for (const h of Object.values(x.holdings)) { const l = x.deedCf?.[h.bbl]; if (!l) continue; const v = rand(); if (v < 0.15) l.pooled = 1; else if (v < 0.3) l.from = h.boughtM + 1; else if (v < 0.6) { h.boughtM -= 14; l.from = Math.min(l.from ?? h.boughtM, h.boughtM); } if (rand() < 0.3 && h.loan) { h.loan.recourse = true; h.loan.balance *= 3; } } }, copies: 3, tag: (r) => (r.some((x) => x.irr !== null) ? "irr" : r.length ? "rows" : "none") }),
    // as the buying file asks: three listings, a deed of yours, one not in the table; cash and every desk, full and part leverage
    buyQuote: q((s, [b, p, id, lev]) => E.buyQuote(s, parcels, b, p, id, lev), (s) => {
      const bs = [...s.listings.slice(0, 3).map((l) => [l.bbl, l.ask]), ...Object.values(s.holdings).slice(0, 1).map((h) => [h.bbl, h.costBasis]), ["9999999999", 1e6]];
      return bs.flatMap(([b, ask]) => ["cash", ...E.PRODUCTS.map((p) => p.id)].flatMap((id) => [[b, Math.round(ask), id, 1], [b, Math.round(ask * 1.33), id, 0.5], [b, Math.round(ask * 25), id]]));
    }, { prep: (x) => { prepHeld(x); if (rand() < 0.5) x.cash *= 0.1; }, tag: (r) => r.bind }),
  });
  return out;
}
/** Buildings delivered mixed on the sample: two and three commercial uses, flats over shops, too few floors for each. */
function prepMixes(x) {
  const MIXES = [{ retail: 0.2, office: 0.8 }, { retail: 0.15, industrial: 0.25, office: 0.6 }, { retail: 0.1, office: 0.5, multifamily: 0.4 }, { industrial: 0.7, retail: 0.3 }, { multifamily: 1 }, { office: 0.9, retail: 0.1 }];
  for (const b of SAMPLE) if (rand() < 0.5 && parcels[b].class !== "land") { const mix = pick(MIXES); x.built[b] = { class: Object.keys(mix).at(-1), mix, bldgArea: 2e4 + 3e5 * rand(), floors: pick([1, 2, 3, 6, 14, 40]), yearBuilt: 2026 }; }
}
/** A fund vehicle of the player's (raised, settled, failed, ended in kind). */
function fakeFund(x) {
  const called = rand() < 0.2 ? 0 : 2e7 * rand();
  x.fund = { raisedM: x.month - Math.floor(rand() * 40), size: 5e7, uncalled: 1e7, cash: 1e6, called, distributed: 3e7 * rand(), promotePaid: 0, prefAccrued: 0, investEndM: x.month + 12, lifeEndM: x.month + 60, pref: 0.08, promote: 0.2, gpCommit: 1e6 };
  const v = rand();
  if (v < 0.4) { x.fund.settled = true; if (rand() < 0.3) x.fund.failed = true; else if (rand() < 0.4) x.fund.inKind = 2; }
}
/** A goal of each kind, at the states its progress turns on. */
function prepGoal(x) {
  const id = pick(["street", "nw100", "builder", "landlord", "manager", "nw500", "developer"]);
  x.goal = { id, setM: x.month - Math.floor(rand() * 30), deadlineM: x.month + (rand() < 0.3 ? -1 : 40) };
  if (rand() < 0.1) x.goal.doneM = x.month - 1; else if (rand() < 0.1) x.goal.failedM = x.month - 1;
  if (rand() < 0.4) x.goal.base = Math.floor(rand() * 4);
  if (rand() < 0.15) delete x.goal;
  x.delivered = Math.floor(rand() * 20);
  if (rand() < 0.3) delete x.delivered;
  x.nwHistory.push(pick([5e7, 1.2e8, 6e8, -3e6, 9.95e7]) * (0.5 + rand()));
  if (rand() < 0.1) x.nwHistory = [];
  if (rand() < 0.5) fakeFund(x);
  if (x.fund && rand() < 0.5) for (const h of Object.values(x.holdings)) if (rand() < 0.4) h.fundOwned = true;
  for (const h of Object.values(x.holdings)) { if (rand() < 0.5) h.occ = rand(); if (rand() < 0.2) h.jv = { partner: "Partner LP", share: 0.3, sinceM: x.month - 6, price: 1e6 }; if (rand() < 0.4) for (const t of h.tenants) t.sf *= 20; }
  prepYears(x);
}
/** Closed years: the marks (ranks up, down, level, first), the books, each deed's stamps, milestones, firms come and gone. */
function prepYears(x) {
  const ms = [...(x.yearMarks ?? []).filter((m) => m.y < 0)];
  const names = (x.rivals ?? []).map((r) => r.name);
  const n = Math.floor(rand() * 5);
  for (let y = 0; y < n; y++) {
    const of = 3 + Math.floor(rand() * 8);
    ms.push({ y, m: y * 12 + 11, nw: pick([3e7, 5e7, -2e6, 0, 8e7]) * (0.5 + rand()), rank: pick([1, 1, 2, 3, 11, 12, 13, 21, 22, 23, of]), of, medianRival: rand() < 0.2 ? 0 : 4e7 * rand(),
      holdings: 3, ...(rand() < 0.6 && names.length ? { above: pick(names) } : {}), ...(rand() < 0.7 ? { tier: pick([0, 1, 2, 3, 4, 5, 9]) } : {}) });
  }
  if (ms.length && rand() < 0.3) ms.push({ ...ms.at(-1), y: ms.length + 1, m: (ms.length + 1) * 12 + 11, rank: ms.at(-1).rank });
  x.yearMarks = ms;
  if (x.books?.length) for (let y = 0; y < n; y++) if (rand() < 0.7) x.books.push({ ...x.books[0], yr: y, noi: 3e6 * rand(), leasing: 2e5 * rand(), capex: 3e5 * rand(), debtSvc: 1e6 * rand(), ga: 4e5 * rand() + 0.5, taxes: 1e5 * rand(), bought: 2e7 * rand(), sold: 1e7 * rand() });
  for (const h of Object.values(x.holdings)) {
    if (rand() < 0.5) h.boughtM = Math.floor(rand() * 48) - 6;
    if (rand() < 0.7) { h.hist = []; for (let m = -6 + Math.floor(rand() * 6); m < 60; m += 3) h.hist.push([m, Math.floor(1000 * rand()), 40 * rand(), 3e6 * rand()]); }
    for (const t of h.tenants) if (rand() < 0.4) t.startM = Math.floor(rand() * 48) - 6;
  }
  const ids = E.MILESTONES.map((m) => m.id);
  for (const id of ids) { const v = rand(); if (v < 0.3) x.milestones[id] = Math.floor(rand() * 48); else if (v < 0.5) delete x.milestones[id]; }
  for (const c of x.comps ?? []) { if (rand() < 0.5) c.m = Math.floor(rand() * 48); if (rand() < 0.4 && names.length) c.buyer = pick(names); }
  for (const r of x.rivals ?? []) { if (rand() < 0.3) r.bornM = Math.floor(rand() * 48) - 6; if (rand() < 0.15) r.failedM = Math.floor(rand() * 48); }
}
function prepSale(x) {
  ACTIONS.placeMezz.prep(x);
  const u = rand();
  for (const h of Object.values(x.holdings ?? {})) {
    if (h.loan && rand() < 0.4) { h.loan.recourse = false; delete h.mezz; x.workouts = { ...(x.workouts ?? {}), [h.bbl]: { bbl: h.bbl, lender: "First Harbor Bank", startM: x.month - 2, stage: "notice", cause: "covenant", cure: 1e5, decideM: x.month + 4, asks: 0, missedMs: 0 } }; }
    if (h.loan && rand() < 0.3) h.loan.kicker = 0.1 + 0.2 * rand();
    if (rand() < 0.3) h.deprTaken = h.costBasis * 0.2 * rand();
    if (u < 0.3 && rand() < 0.5) { if (!x.fund) fakeFund(x); h.fundOwned = true; }
  }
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
    if (m === 0) EARLIER.first = base;
    for (let f = 0; f <= FUZZ; f++) {
      let text = base;
      if (f > 0) { const x = JSON.parse(base); const { month, seed: sd } = x; jitter(x, 0); jitter(x.econ, 1); jitter(x.loc, 0); x.month = month; x.seed = sd; text = JSON.stringify(x); }
      for (const name of STEPS) {
        const A = ACTIONS[name];
        // `copies`: a read whose branches turn on the state alone (a goal, a year closed) takes several prepped copies
        const texts = f % 2 === 1 && A.prep ? Array.from({ length: A.copies ?? 1 }, () => { const x = JSON.parse(text); A.prep(x); return JSON.stringify(x); }) : [text];
        for (const text1 of texts) {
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
            const got = rs.action_json(name, JSON.stringify(args, replacer), text1);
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
            { const k = A.tag ? `${name}: ${A.tag(rest.read, args)}` : `${name}: ${err ? err.slice(0, 28) + (/ The bank cut| standing/.test(err) ? " +standing" : "") : `done${msg ? ` · ${msg.replace(/[\d$,.]+/g, "#").slice(0, 34)}` : ""}`}`; why[k] = (why[k] ?? 0) + 1; }
            if (out.length) { bad++; console.error(`FAIL  seed ${seed} month ${g.month} fuzz ${f} ${name}(${JSON.stringify(args).slice(0, 80)}):\n        ${out.join("\n        ")}`); }
          }
        }
      }
    }
    EARLIER.prev = base;
  }
  EARLIER.first = EARLIER.prev = null;
  console.log(`ok    seed ${seed}: ${STEPS.length} action(s) on ${MONTHS + 1} states, each also ${FUZZ} times jittered`);
}
for (const [k, n] of Object.entries(why).sort()) console.log(`      ${k}: ${n}`);
for (const name of STEPS) {
  console.log(`      ${name}: done ${moved[name] ?? 0}, refused ${refused[name] ?? 0}`);
  if (!moved[name] || (!refused[name] && !ACTIONS[name].noWhy)) { console.error(`FAIL  ${name} was never ${moved[name] ? "refused" : "done"}: the replay proves nothing about that side`); bad++; }
}
console.log(bad ? `rs-action: ${bad} of ${checked} replays differ` : `rs-action: ${STEPS.join(", ")} in Rust leave every value as TypeScript does (${checked} replays)`);
process.exit(bad ? 1 : 0);
