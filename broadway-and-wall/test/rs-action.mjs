// THE PLAYER'S ACTIONS IN RUST (RUST_PORT_PLAN.md phase 4): each action the interface calls, run in
// TypeScript and in Rust (engine-rs actions/, action_json) on the same states with the same arguments, and
// the whole state after it, the error, the message and whatever else it returns compared.
//
//   node tools/engine-rs.mjs --typed-state <dir>
//   node test/rs-action.mjs --typed <dir> [--months 6] [--seeds 550991,12007] [--actions drawLoc,...] [--fuzz 3] [--shard i/n] [--cases N]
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
const CASES = Number(arg("--cases", 0));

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
/** The leasing desk's states: buildings on auto-lease (some with their own caps), tenants' asks (a rent cut for
 * term, space handed back, a tenant gone), a fee leased out, short cash. */
function prepDesk(x) {
  let id = 9000;
  x.asks = [];
  for (const h of Object.values(x.holdings ?? {})) {
    if (rand() < 0.5) h.autoLease = true;
    if (rand() < 0.2) h.autoCaps = { free: 1.5 * rand(), ti: 2 * rand() };
    if (rand() < 0.08) h.groundLeased = true;
    for (const t of h.tenants ?? []) {
      const u = rand();
      if (u < 0.15) x.asks.push({ id: id++, bbl: h.bbl, name: t.name, tenantStartM: t.startM, sf: t.sf, currentPsf: t.rentPsf, askPsf: +(t.rentPsf * (0.6 + rand() * 0.4)).toFixed(2), addM: 12 + Math.floor(rand() * 36), arrivedM: x.month, expiresM: x.month + 2 });
      else if (u < 0.25) x.asks.push({ id: id++, bbl: h.bbl, name: t.name, tenantStartM: t.startM, sf: t.sf, currentPsf: t.rentPsf, askPsf: t.rentPsf, addM: 0, arrivedM: x.month, expiresM: x.month + 2, kind: "giveback", giveSf: pick([0, Math.round(t.sf * rand() * 0.6), t.sf + 10]) });
      else if (u < 0.28) x.asks.push({ id: id++, bbl: h.bbl, name: "Gone Co", tenantStartM: t.startM, sf: t.sf, currentPsf: t.rentPsf, askPsf: t.rentPsf * 0.8, addM: 12, arrivedM: x.month, expiresM: x.month + 2 });
    }
  }
  if (!x.asks.length) delete x.asks;
  const u = rand();
  if (u < 0.2) x.cash = 1e3; else if (u < 0.3) { x.cash = -1e6; x.loc = { ...(x.loc ?? {}), balance: (x.loc?.balance ?? 0) + 5e8 }; }
}
/** Letters on the player's desk, as test/rs-step.mjs's signAll writes them: new space, renewals, expansions. */
function writeLetters(x) {
  const m = x.month, K = ["office", "retail", "industrial"], sectors = Object.keys(E.FIRM_PROFILE);
  x.lois = [];
  let id = 1;
  for (const h of Object.values(x.holdings ?? {})) {
    const r = parcels[h.bbl];
    if (!r || h.groundLeased) continue;
    if (h.loan && rand() < 0.4) h.loan.leaseUpRoom = 1e5 + rand() * 2e6;
    const k = pick(K);
    const base = () => ({ id: id++, bbl: h.bbl, name: `Firm ${id}`, sector: pick(sectors), credit: Math.floor(rand() * 3),
      rentPsf: 20 + rand() * 40, termM: 24 + Math.floor(rand() * 96), tiPsf: rand() * 60, freeM: Math.floor(rand() * 8), net: rand() < 0.5, expiresM: m + 3, arrivedM: m,
      ...(rand() < 0.5 ? { bumpPct: rand() * 4 } : {}), ...(rand() < 0.3 ? { recovery: pick(["nnn", "base", "gross"]) } : {}) });
    const n = 1 + Math.floor(rand() * 3);
    for (let i = 0; i < n; i++) {
      const z = rand();
      if (z < 0.45 || !h.tenants.length) {
        const use = rand() < 0.8 ? k : undefined;
        const vac = E.useVacantSf(r, h, use ?? (E.leasableUses(r)[0] ?? "office"), m);
        x.lois.push({ ...base(), kind: "new", sf: Math.max(300, Math.round(vac * pick([0.3, 0.9, 1.0, 1.4]))), ...(use ? { use } : {}) });
      } else {
        const ti = Math.floor(rand() * h.tenants.length), t = h.tenants[ti];
        const kind = z < 0.75 ? "renewal" : "expansion";
        const sf = kind === "renewal" ? Math.round(t.sf * pick([0.6, 1, 1.3])) : Math.round(1000 + rand() * 8000);
        x.lois.push({ ...base(), kind, tenantIdx: ti, sf, name: t.name, ...(t.use ? { use: t.use } : {}) });
      }
    }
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
  const sample = bbls.filter((_, i) => i % 97 === 5);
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
  return out;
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
 * YOUR PURCHASE (engine-rs actions/purchase.rs): executePurchase(s, parcels, bbl, price, product, offMarket, lev?,
 * opts?) on a listing (most of the time), an approach, a firm's deed off-market, a failed firm's deed a desk holds
 * as receiver, a deed of your own, a lot the city took or leases, a site with a crane, an unknown lot; at the ask, a
 * third under it and three times it; all cash or on any desk; full or part leverage; an entity deal or not.
 * PURCHASE_PREP: the fund investing (a split, all of it, or none; cash short or flush; its GP advance near its cap),
 * the sponsor flush or short, 1031s open, listings with their paper or none, distressed, desks' REO with a surplus,
 * half-built jobs, approaches with paper, house rules for new deeds, landmarks, the city's lots.
 */
const purchaseCase = (x) => {
  const li = x.listings ?? [], ap = Object.keys(x.approaches ?? {}), firm = (x.rivals ?? []).flatMap((r) => r.bbls.slice(0, 2));
  const u = rand();
  const dead = (x.rivals ?? []).filter((r) => r.failedM !== undefined && r.bbls.length).flatMap((r) => r.bbls);
  const civic = Object.keys(x.civicLand ?? {});
  const bbl = civic.length && rand() < 0.1 ? pick(civic) : u < 0.12 && dead.length ? pick(dead) : u < 0.6 && li.length ? pick(li).bbl : u < 0.72 && ap.length ? pick(ap) : u < 0.82 && firm.length ? pick(firm)
    : u < 0.86 ? (held(x).length ? pick(held(x)) : "9999999999") : u < 0.9 ? pick([...Object.keys(x.civicLand ?? {}), ...Object.keys(x.cityGroundLeases ?? {}), "0-nowhere"])
    : u < 0.94 && (x.cityJobs ?? []).length ? pick(x.cityJobs).bbl : pick(bbls);
  const ask = li.find((l) => l.bbl === bbl)?.ask ?? 3e6;
  const price = Math.round(ask * pick([1, 1, 0.67, 3]));
  const product = rand() < 0.35 ? "cash" : pick(E.PRODUCTS).id;
  // a failed firm's deed, which a desk holds as its receiver (portfoliosale.ts buyPortfolio)
  const failed = (x.rivals ?? []).find((r) => r.failedM !== undefined && r.bbls.includes(bbl));
  const opts = failed && rand() < 0.7 ? { receiverFor: pick(x.lenders ?? [{ name: "Harbor" }]).name }
    : rand() < 0.25 ? { ...(rand() < 0.5 ? { entity: true } : {}), ...(rand() < 0.5 ? { noExchange: true } : {}), ...(rand() < 0.4 ? { receiverFor: pick(x.lenders ?? [{ name: "Harbor" }]).name } : {}) } : undefined;
  return [bbl, price, product, rand() < 0.3, pick([1, 1, 0.6, 0.2]), ...(opts ? [opts] : [])];
};
function purchasePrep(x) {
  const m = x.month, grades = ["good", "standard", "worn", "obsolete"], uses = ["office", "retail", "multifamily", "industrial"];
  if (rand() < 0.6) x.fund = { raisedM: m - 20, size: 5e7, uncalled: 3e7 * rand(), cash: 6e6 * rand(), called: 2e7, distributed: 0, promotePaid: 0, prefAccrued: 0,
    investEndM: m + 30, lifeEndM: m + 90, pref: 8, promote: 20, gpCommit: 0.02, ...(rand() < 0.3 ? { gpAdvance: 7.4e6 } : {}), ...(rand() < 0.1 ? { settled: true } : {}) };
  const v = rand();
  if (v < 0.3) x.fundSplit = pick([0.4, 1, 0.7]); else if (v < 0.4) x.fundPay = true;
  x.cash = pick([5e5, 4e6, 3e7, 2e8]);
  if (rand() < 0.4) x.exchanges = [{ deferredTax: 8e5, rolledGain: 3e6, minPrice: 6e6, deadlineM: m + 4, what: "1 Main St", replaced: rand() < 0.5 ? 2e6 : 0 }];
  for (const li of x.listings ?? []) {
    if (rand() < 0.3) { delete li.roll; delete li.occ; }
    if (rand() < 0.25) li.distress = true;
    if (rand() < 0.2) li.cond = pick(grades);
    if (rand() < 0.1) { li.receiverFor = pick(x.lenders ?? [{ name: "Harbor" }]).name; li.reoBook = 2e6 + 4e6 * rand(); li.reoLoss = 5e5; if (rand() < 0.5) li.reoSurplus = { claim: 1e6, juniors: [{ to: "player", amt: 2e5 }], owner: "x:owner" }; }
    if (rand() < 0.08 && parcels[li.bbl]?.lotArea > 0) li.halfBuilt = { use: pick(uses), sf: 4e4 + 2e5 * rand(), floors: 4 + 20 * rand(), progress: rand(), costToComplete: 2e6 + 2e7 * rand() };
  }
  for (const a of Object.values(x.approaches ?? {})) if (rand() < 0.3) { a.refused = rand() < 0.5; a.occ = rand(); if (rand() < 0.5) a.cond = pick(grades); }
  if (rand() < 0.4) x.opsPolicy = { service: pick([-1, 0, 1]), plan: pick([0, 1]), ...(rand() < 0.5 ? { stance: 0.5 } : {}) };
  if (rand() < 0.3) x.minLeaseDefault = 2500;
  const u = rand(); if (u < 0.3) x.autoLeaseNew = true; else if (u < 0.5) x.autoLeaseNew = false;
  for (const li of (x.listings ?? []).slice(0, 3)) if (rand() < 0.3) (x.landmarks ??= {})[li.bbl] = m - 50;
  if (rand() < 0.3) { const b = pick(bbls); (x.civicLand ??= {})[b] = { kind: "park", fromM: m - 3 }; }
  if (rand() < 0.3) x.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 };
  // a fund too small for the deal, or with little cash (a call on commitments)
  if (x.fund && rand() < 0.3) { x.fund.cash = 1e5; if (rand() < 0.5) { x.fund.uncalled = 2e5; x.fundSplit = pick([1, 0.5]); } }
  // paper with no grade on it; works under way on a deed for sale
  for (const li of x.listings ?? []) { if (rand() < 0.3) delete li.cond; if (rand() < 0.1) (x.deedWorks ??= {})[li.bbl] = { q: 0.7, doneM: m - 2, cost: 2e5, holderId: "h1" }; }
  // a failed firm whose deeds a desk holds
  const fr = (x.rivals ?? []).filter((r) => r.bbls.length);
  if (fr.length && rand() < 0.4) pick(fr).failedM = m - 1;
  // the city's own ground leases
  if (rand() < 0.3) { const b = pick(bbls); (x.cityGroundLeases ??= {})[b] = { bbl: b, startM: 0, endM: 999, rentYr: 1e5, stepPct: 2, stepEveryM: 60, lastStepM: 0, tenant: "Lessee" }; }
}

/**
 * Each action: how TypeScript calls it (`ts(s, args)` returns its result object), the argument lists to try on
 * a state (`cases(s)`), and a PREP for odd fuzz copies.
 */
// THE BUYING ACTIONS' STATES (acquire.ts): talks of every kind on the tape (open, with the seller's word this month or
// last, its final, lapsed, agreed with earnest money down, off-market, walked from), firms with offers standing this
// month, holders who will not take your call, a listing with its read stamped or not, too little cash for a deposit
function buyPrep(x) {
  const m = x.month, lis = x.listings ?? [], talks = (x.talks ??= {}), negs = (x.negs ??= {});
  const neg = (bbl, o) => ({ id: `${bbl}|player`, bbl, via: "listing", buyer: { k: "player" }, seller: { k: "holder", id: "h1" }, openedM: m - 3, t0: m - 3, T: m + 2, clock: "listing", A0: 2e6, offers: [], state: "open", priv: { F: 0, L: 0, G: 0, rho: 1.5e6 }, ...o });
  const talk = (bbl, o) => ({ bbl, sellerKind: "local", sellerName: "the owner", yourPrice: 0, theirPrice: 2e6, round: 1, maxRounds: 3, openedM: m - 2, note: "", ...o });
  lis.forEach((li, i) => {
    if (i > 30 || rand() < 0.25) return;
    const b = li.bbl, k = i % 6;
    if (rand() < 0.4) li.reserve = Math.round(li.ask * (0.5 + rand() * 0.6));
    if (rand() < 0.3) delete li.read; else if (rand() < 0.3) li.read = Math.round(li.ask * (0.8 + rand() * 0.4));
    if (rand() < 0.2) li.expiresM = m + (rand() < 0.5 ? 0 : 1);
    const said = (mm, p, fin) => ({ m: mm, by: "seller", price: Math.round(li.ask * p), ...(fin ? { final: true } : {}) });
    if (k === 0) {
      // your offer last month (or already this month), the seller's word last month; a listing past its term still on
      // the tape, whose talks have run out
      const lapsed = rand() < 0.4, same = rand() < 0.3;
      if (lapsed) li.expiresM = m - 1;
      talks[b] = talk(b, { theirPrice: li.ask });
      negs[`${b}|player`] = neg(b, { A0: li.ask, openedM: li.listedM, offers: [{ m: same ? m : m - 1, by: "buyer", price: Math.round(li.ask * 0.8) }, said(m - 1, 0.95, rand() < 0.3)], T: lapsed ? m - 2 : li.expiresM - 1 });
    } else if (k === 1) { talks[b] = talk(b, { theirPrice: li.ask }); negs[`${b}|player`] = neg(b, { A0: li.ask, offers: [{ m: m - 1, by: "buyer", price: Math.round(li.ask * 0.8) }, said(m, 0.9 + rand() * 0.2)], T: li.expiresM - 1 }); }
    else if (k === 2) { talks[b] = talk(b, { agreed: true, agreedPrice: li.ask, deposit: rand() < 0.3 ? 0 : 3e4, closeByM: m + 2, ...(rand() < 0.3 ? { offMarket: true } : {}) }); if (rand() < 0.5) negs[`${b}|player`] = neg(b, { state: "psa" }); }
    else if (k === 3) { talks[b] = talk(b, { offMarket: true }); if (rand() < 0.6) negs[`${b}|player`] = neg(b, { via: "approach", clock: "owner", T: null }); }
    else if (k === 4) { negs[`${b}|player`] = neg(b, { state: rand() < 0.6 ? "walked" : "closed", openedM: rand() < 0.5 ? li.listedM : li.listedM - 5, A0: li.ask, offers: [said(m - 2, 1)] }); }
    else { talks[b] = talk(b, { yourPrice: Math.round(li.ask * 0.7) }); }
    // firms in talks with offers standing this month (and one from last month)
    if (rand() < 0.4) for (const f of (x.rivals ?? []).slice(0, 1 + Math.floor(rand() * 3))) {
      negs[`${b}|firm:${f.id}`] = neg(b, { id: `${b}|firm:${f.id}`, buyer: { k: "firm", id: f.id }, offers: [{ m: rand() < 0.8 ? m : m - 1, by: "buyer", price: Math.round(li.ask * (0.7 + rand() * 0.5)) }] });
    }
    // a holder who will not take your call
    if (rand() < 0.2) { const h = E.holderOf(x, parcels, b); if (h) (x.holderRel ??= {})[h.id] = { ...(x.holderRel?.[h.id] ?? {}), coldUntilM: m + 3 }; }
  });
  // a talk on a deed no longer listed, and a buyer short of the deposit
  if (rand() < 0.3) talks["0-gone"] = talk("0-gone");
  if (rand() < 0.2) x.cash = 1000;
  if (!Object.keys(talks).length) delete x.talks;
}
// THE OFF-MARKET STATES (actions.ts): owners asked, on deeds with a named holder and without — waiting for a bid
// (fresh, on the third bid, a holder pricing on its own floor), with a number named (opened, in answer to a bid, already
// countered), refused, run out; a holder who will not take your call
function offPrep(x) {
  const m = x.month, ap = (x.approaches ??= {});
  const held = Object.keys(x.streetDeedHolder ?? {}).filter((b) => !x.holdings[b]).slice(0, 6);
  const bare = bbls.filter((b) => !x.holdings[b] && !(x.streetDeedHolder ?? {})[b] && parcels[b].bldgArea > 0).slice(40, 43);
  [...held, ...bare].forEach((b, i) => {
    const R = Math.round(1e6 + rand() * 6e6), k = i % 6;
    const base = { q: m - (rand() < 0.15 ? 9 : 1), refused: false };
    if (k <= 1) ap[b] = { ...base, reserve: R, ...(rand() < 0.4 ? { probes: 2 } : {}), ...(rand() < 0.3 ? { holds: true } : {}) };
    else if (k <= 3) ap[b] = { ...base, ask: Math.round(R * 1.12 / 1000) * 1000, askM: m - 1, ...(rand() < 0.5 ? { reserve: R } : {}), ...(rand() < 0.3 ? { named: true } : {}), ...(rand() < 0.25 ? { holds: true } : {}), ...(rand() < 0.2 ? { countered: true } : {}) };
    else if (k === 4) ap[b] = { ...base, refused: true, coldUntilM: m + 4, ask: R };
    else ap[b] = { ...base, reserve: R, probes: 3 };
    if (rand() < 0.1) { const h = E.holderOf(x, parcels, b); if (h) (x.holderRel ??= {})[h.id] = { coldUntilM: m + 2, offences: 1 }; }
  });
  if (rand() < 0.3) x.cash = 1000;
}
const offCases = (s) => [...new Set([...Object.keys(s.approaches ?? {}).slice(0, 10), ...OTHER])];
/** The parcels a buying action is asked about: every talk, a dozen listings, a building nobody lists, and none at all. */
const buyCases = (s) => [...new Set([...Object.keys(s.talks ?? {}), ...s.listings.slice(0, 12).map((l) => l.bbl), ...OTHER, "0-not-listed"])];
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
  // debt.ts refinance: each deed onto every sheet (and an unknown id, which reads as the first), at full, half and
  // no leverage; the payOffLoan states (JV, mezz, the facility, penalties), the player short of cash and line, a
  // workout open, the standing marked (sheets shut), the same note again (the no-op refusal)
  refinance: {
    ts: (s, a) => E.refinance(s, parcels, ...a),
    cases: (s) => {
      const ids = ["harbor", "savings", "savings25", "pelican", "conduit", "harborFloat", "savingsFloat", "agencyArm", "agencyFixed", "ashford", "bowline", "cordage", "mezz", "land", "tideLand", "nope"];
      const out = [];
      for (const h of Object.values(s.holdings ?? {})) {
        for (const id of ids) out.push([h.bbl, id]);
        if (h.loan) { out.push([h.bbl, h.loan.product, 0.5]); out.push([h.bbl, h.loan.product, 1]); out.push([h.bbl, "harbor", 0.05]); }
      }
      out.push(["9999999999", "harbor"]);
      return out;
    },
    prep: (x) => {
      ACTIONS.payOffLoan.prep(x);
      if (rand() < 0.3) { x.cash = 0; x.loc = { ...(x.loc ?? {}), balance: 1e9 }; }
      for (const h of Object.values(x.holdings ?? {})) {
        if (h.loan && rand() < 0.3) { h.loan.originM = x.month - Math.floor(rand() * 3); h.loan.maturityM = x.month + 120; }
        if (rand() < 0.15) x.workouts = { ...(x.workouts ?? {}), [h.bbl]: { bbl: h.bbl, lender: "First Harbor Bank", startM: x.month - 2, stage: "notice", cause: "covenant", cure: 1e5, decideM: x.month + 4, asks: 0, missedMs: 0 } };
      }
      if (rand() < 0.2) x.sponsor = { events: [{ m: x.month - 2, kind: "deficiency", address: "1 Main St", amount: 4e7 }, { m: x.month - 1, kind: "seized", address: "2 Main St", amount: 1e6 }] };
    },
  },
  // facility.ts openFacility: the deeds pledged in pairs and all together (one held, one not), onto every desk and
  // one that writes no facility, at full, a tenth and no leverage; a facility already live (refinanced), the
  // accelerating desk, mezz and workouts on the deeds, the player short of cash and line, the window shut
  openFacility: {
    ts: (s, a) => E.openFacility(s, parcels, ...a),
    cases: (s) => {
      const hs = Object.keys(s.holdings ?? {});
      const pools = [hs, hs.slice(0, 2), hs.slice(1), [hs[0], "9999999999"]].filter((x) => x.length);
      const ids = ["harbor", "savings", "pelican", "conduit", "harborFloat", "agencyArm", "bowline", "cordage"];
      const out = [];
      for (const pool of pools) for (const id of ids) out.push([pool, id]);
      if (hs.length) { out.push([hs, "harbor", 0.5]); out.push([hs, "savings", 0]); out.push([hs, "pelican", 0.01]); }
      return out;
    },
    prep: (x) => {
      ACTIONS.payOffLoan.prep(x);
      const hs = Object.values(x.holdings ?? {});
      if (rand() < 0.3) { x.cash = 0; x.loc = { ...(x.loc ?? {}), balance: 1e9 }; }
      if (rand() < 0.25 && hs.length >= 2) x.facility = { bbls: [hs[0].bbl, hs[1].bbl], balance: 2e6 * rand(), drawn: 2e6, ratePct: 6, lender: "First Harbor Bank", productId: "harbor", originM: x.month - 10, maturityM: x.month + 40, ioUntilM: x.month, amortYears: 30, monthlyPmt: 6e3, minDSCR: 1.2, maxLTV: 0.7, recourse: true, ...(rand() < 0.4 ? { accelM: x.month - 1 } : {}) };
      for (const h of hs) if (rand() < 0.15) x.workouts = { ...(x.workouts ?? {}), [h.bbl]: { bbl: h.bbl, lender: "First Harbor Bank", startM: x.month - 2, stage: "notice", cause: "covenant", cure: 1e5, decideM: x.month + 4, asks: 0, missedMs: 0 } };
      if (rand() < 0.2) x.sponsor = { events: [{ m: x.month - 2, kind: "deficiency", address: "1 Main St", amount: 4e7 }, { m: x.month - 1, kind: "seized", address: "2 Main St", amount: 1e6 }] };
    },
  },
  // a live facility on two or three of the deeds (the states the facility actions need): balance, breach, sweep,
  // arrears, acceleration and a notice, a desk shut by the sponsor's record, the player short of cash and line
  facilityState: (x) => {
    const hs = Object.values(x.holdings ?? {});
    if (hs.length < 2 || rand() < 0.1) return;
    const bbls = hs.slice(0, rand() < 0.5 ? 2 : 3).map((h) => h.bbl);
    for (const b of bbls) { x.holdings[b].loan = null; x.holdings[b].mezz = null; }
    const u = rand();
    x.facility = { bbls, balance: u < 0.1 ? 0 : 1e6 + 4e6 * rand(), drawn: 5e6, ratePct: 6, lender: "First Harbor Bank", productId: "harbor", originM: x.month - 10, maturityM: x.month + 40, ioUntilM: x.month + (rand() < 0.5 ? 6 : 0), amortYears: 30, monthlyPmt: 25e3, minDSCR: 1.2 + rand(), maxLTV: 0.3 + 0.5 * rand(), recourse: true };
    if (rand() < 0.4) { x.facility.breachedSince = x.month - 3; x.facility.sweep = true; }
    if (rand() < 0.2) x.facility.arrearsMs = 1;
    if (rand() < 0.2) x.facility.noticedM = x.month - 1;
    if (rand() < 0.2) x.facility.accelM = x.month - 1;
    if (rand() < 0.3) { x.cash = 1e4 * rand(); x.loc = { ...(x.loc ?? {}), balance: rand() < 0.5 ? 1e9 : 0 }; }
  },
  // facility.ts releaseFromFacility: each deed (pledged or not) out of the pool
  releaseFromFacility: {
    ts: (s, a) => E.releaseFromFacility(s, parcels, ...a),
    cases: (s) => [...Object.keys(s.holdings ?? {}).map((b) => [b]), ["9999999999"]],
    prep: (x) => ACTIONS.facilityState(x),
  },
  // facility.ts refinanceFacility: the pool onto every facility desk (and one that writes none) at full, a tenth and
  // no leverage
  refinanceFacility: {
    ts: (s, a) => E.refinanceFacility(s, parcels, ...a),
    cases: () => [...["harbor", "savings", "pelican", "conduit", "harborFloat", "agencyArm", "bowline", "cordage"].map((id) => [id]), ["harbor", 0.5], ["savings", 0], ["pelican", 0.01], ["harborFloat", 2]],
    prep: (x) => { ACTIONS.facilityState(x); if (rand() < 0.2) x.sponsor = { events: [{ m: x.month - 2, kind: "deficiency", address: "1 Main St", amount: 4e7 }, { m: x.month - 1, kind: "seized", address: "2 Main St", amount: 1e6 }] }; },
  },
  // facility.ts repayFacility: nothing, a little, half, all and more; from cash, or the line too
  repayFacility: {
    ts: (s, a) => E.repayFacility(s, a[0], parcels, a[1]),
    cases: (s) => { const b = s.facility?.balance ?? 1e6; return [0, -5, NaN, 1e4, b / 2, b, b * 3].flatMap((v) => [[v, false], [v, true]]); },
    prep: (x) => ACTIONS.facilityState(x),
  },
  // default files on the deeds (the states the workout actions need): each cause and stage, a junior file on a mezz,
  // an ask already spent or an extension already given, arrears, default flags, the player short of cash and line
  workoutState: (x) => {
    const hs = Object.values(x.holdings ?? {});
    x.workouts = {};
    for (const h of hs) {
      if (rand() < 0.15) continue;
      const junior = rand() < 0.2;
      if (junior) h.mezz = { ...(h.loan ?? {}), product: "mezz", holder: "Cordage Debt Partners", balance: 3e5 + 5e5 * rand(), principal: 8e5, ratePct: 11, monthlyPmt: 3000, maturityM: x.month + (rand() < 0.5 ? -3 : 30), originM: x.month - 30, arrearsMs: Math.floor(rand() * 4) };
      else if (!h.loan && rand() < 0.5) continue;
      const L = junior ? h.mezz : h.loan;
      if (L && rand() < 0.3) L.dflt = true;
      if (L && rand() < 0.15) L.extensions = 1;
      if (L && rand() < 0.3) L.arrearsMs = Math.floor(rand() * 5);
      x.workouts[h.bbl] = { bbl: h.bbl, lender: junior ? "Cordage Debt Partners" : "First Harbor Bank", startM: x.month - 2, stage: pick(["notice", "forbearance", "foreclosure"]), cause: pick(["balloon", "covenant", "arrears"]), ...(junior ? { junior: true } : {}), cure: 1e5, decideM: x.month + 4, asks: rand() < 0.2 ? 1 : 0, missedMs: 0, ...(rand() < 0.3 ? { accrued: 2e4 * rand() } : {}), ...(rand() < 0.3 ? { servicing: rand() < 0.5 } : {}) };
    }
    const u = rand();
    if (u < 0.3) { x.cash = 1e4 * rand(); x.loc = { ...(x.loc ?? {}), balance: 1e9 }; } else if (u < 0.5) x.cash = 5e8;
    if (rand() < 0.25) x.sponsor = { events: [{ m: x.month - 2, kind: "deficiency", address: "1 Main St", amount: 4e7 }] };
  },
  // workout.ts serviceWorkout: each deed's file paid or stopped
  serviceWorkout: {
    ts: (s, a) => E.serviceWorkout(s, a[0], a[1], parcels),
    cases: (s) => [...Object.keys(s.holdings ?? {}), "9999999999"].flatMap((b) => [[b, true], [b, false]]),
    prep: (x) => ACTIONS.workoutState(x),
  },
  // workout.ts cureWorkout: each deed's file cured
  cureWorkout: {
    ts: (s, a) => E.cureWorkout(s, parcels, ...a),
    cases: (s) => [...Object.keys(s.holdings ?? {}), "9999999999"].map((b) => [b]),
    prep: (x) => ACTIONS.workoutState(x),
  },
  // workout.ts requestForbearance: each deed's file extended (or refused)
  requestForbearance: {
    ts: (s, a) => E.requestForbearance(s, parcels, ...a),
    cases: (s) => [...Object.keys(s.holdings ?? {}), "9999999999"].map((b) => [b]),
    prep: (x) => ACTIONS.workoutState(x),
  },
  // workout.ts deedInLieu: each deed's keys handed back on its file (a loss or none, mezz behind, a ground lease)
  deedInLieu: {
    ts: (s, a) => E.deedInLieu(s, parcels, ...a),
    cases: (s) => [...Object.keys(s.holdings ?? {}), "9999999999"].map((b) => [b]),
    prep: (x) => { ACTIONS.workoutState(x); for (const h of Object.values(x.holdings ?? {})) if (h.loan && rand() < 0.4) h.loan.balance *= 1 + 3 * rand(); },
  },
  // notes on the firms' buildings (the states the note desk needs): desks' offers to buy, notes held (performing or
  // not, filed, restructured once, privately originated), the obligor flush or broke or failed, the book full
  noteState: (x) => {
    const rs = (x.rivals ?? []).filter((r) => r.bbls?.length);
    x.noteOffers = []; x.notes = x.notes ?? [];
    for (let k = 0; k < 4 && rs.length; k++) {
      const r = pick(rs), bbl = pick(r.bbls), face = 5e5 + 4e6 * rand();
      const perf = rand() < 0.5 ? "performing" : "nonperforming";
      x.noteOffers.push({ id: `O${k}`, bbl, address: `${k} Test St`, lender: "First Harbor Bank", obligorId: r.id, obligor: r.name, face, ratePct: 5 + 4 * rand(), maturityM: x.month + 6 + Math.floor(30 * rand()), perf, askPct: 0.4 + 0.6 * rand(), cure: 0.3, offeredM: x.month, expiresM: x.month + 3, why: "" });
      x.notes.push({ id: `T${k}`, bbl, address: `${k} Note St`, originator: "First Harbor Bank", obligorId: r.id, obligor: r.name, face, ratePct: 5 + 4 * rand(), maturityM: x.month + 6 + Math.floor(30 * rand()), perf, boughtM: x.month - 3, basis: face * 0.6, collected: 0, mods: rand() < 0.2 ? 1 : 0, ...(rand() < 0.2 ? { filedM: x.month - 1, saleM: x.month + 6 } : {}), ...(rand() < 0.2 ? { privateOriginated: true } : {}) });
      if (rand() < 0.3) r.cash = rand() < 0.5 ? 0 : 5e7;
      if (rand() < 0.1) r.failedM = x.month - 1;
    }
    const u = rand();
    if (u < 0.3) { x.cash = 1e4 * rand(); x.loc = { ...(x.loc ?? {}), balance: 1e9 }; } else if (u < 0.45) x.cash = 5e8;
  },
  buyNote: { ts: (s, a) => E.buyNote(s, parcels, ...a), cases: (s) => [...(s.noteOffers ?? []).map((o) => [o.id]), ["nope"]], prep: (x) => ACTIONS.noteState(x) },
  modifyNote: { ts: (s, a) => E.modifyNote(s, parcels, ...a), cases: (s) => [...(s.notes ?? []).map((n) => [n.id]), ["nope"]], prep: (x) => ACTIONS.noteState(x) },
  fileOnNote: { ts: (s, a) => E.fileOnNote(s, parcels, ...a), cases: (s) => [...(s.notes ?? []).map((n) => [n.id]), ["nope"]], prep: (x) => ACTIONS.noteState(x) },
  sellNote: { ts: (s, a) => E.sellNote(s, parcels, ...a), cases: (s) => [...(s.notes ?? []).map((n) => [n.id]), ["nope"]], prep: (x) => ACTIONS.noteState(x) },
  // read only: what the street would pay for a note, and who (the note is the argument)
  noteBid: { read: true, refused: (r) => !r.buyer, ts: (s, a) => E.noteBid(s, parcels, ...a), cases: (s) => (s.notes ?? []).map((n) => [n]), prep: (x) => ACTIONS.noteState(x) },
  // notes.ts discountedPayoff (and the read-only payoffQuote): each deed's defaulted senior retired below par; desks
  // pressed for capital, a firm that bought the loan
  discountedPayoff: {
    ts: (s, a) => E.discountedPayoff(s, parcels, ...a),
    cases: (s) => [...Object.keys(s.holdings ?? {}), "9999999999"].map((b) => [b]),
    prep: (x) => {
      ACTIONS.workoutState(x);
      for (const l of x.lenders ?? []) if (rand() < 0.4) l.capital *= 0.1 + 0.5 * rand();
      const h = Object.values(x.holdings ?? {}).find((h) => h.loan);
      const r = (x.rivals ?? [])[0];
      if (h && r && rand() < 0.3) { h.loan.holderFirmId = r.id; x.firmHeldLoans = [{ bbl: h.bbl, firmId: r.id, paid: h.loan.balance * 0.6, bal: h.loan.balance, m: x.month - 2 }]; }
    },
  },
  payoffQuote: { read: true, refused: (r) => !r || !r.open, ts: (s, a) => E.payoffQuote(s, parcels, ...a), cases: (s) => ACTIONS.discountedPayoff.cases(s), prep: (x) => ACTIONS.discountedPayoff.prep(x) },
  // firms' asks to borrow from you, and firms' quotes to lend to you (the private desk): lapsed, the borrower failed
  // or gone from the deed, a lien already there, the sleeve, the reserve and the one-borrower limit; a pledged
  // deed, a lender with no money, a takeout that does not cover the stack
  privateState: (x) => {
    const rs = (x.rivals ?? []).filter((r) => r.bbls?.length);
    x.privateAsks = []; x.privateBorrowQuotes = [];
    for (let k = 0; k < 3 && rs.length; k++) {
      const r = pick(rs), bbl = rand() < 0.85 ? pick(r.bbls) : "9999999999";
      x.privateAsks.push({ id: `A${k}`, rivalId: r.id, rivalName: r.name, bbl, address: `${k} Ask St`, face: 2e5 + 3e6 * rand(), ratePct: 9 + 3 * rand(), points: 0.02, termM: 24, ltv: 0.6, asIs: 5e6, why: "", offeredM: x.month, expiresM: x.month + (rand() < 0.15 ? -1 : 2) });
      if (rand() < 0.1) r.failedM = x.month - 1;
    }
    const hs = Object.values(x.holdings ?? {});
    for (let k = 0; k < hs.length; k++) {
      const r = (x.rivals ?? [])[Math.floor(rand() * (x.rivals ?? []).length)];
      if (!r) break;
      const h = hs[k];
      x.privateBorrowQuotes.push({ id: `Q${k}`, lenderId: r.id, lenderName: r.name, bbl: h.bbl, address: `${k} Quote St`, principal: (h.loan?.balance ?? 1e6) * (0.5 + rand()), ratePct: 10 + 2 * rand(), points: 0.02, termM: 24, ltv: 0.7, asIs: 4e6, why: "", offeredM: x.month, expiresM: x.month + (rand() < 0.15 ? -1 : 2) });
      if (rand() < 0.5) { r.cash = 5e8; r.stressMs = 0; if (r.mind?.box?.plans && !r.mind.box.plans.includes("buy_debt")) r.mind.box.plans.push("buy_debt"); }
    }
    const u = rand();
    if (u < 0.3) { x.cash = 1e4 * rand(); x.loc = { ...(x.loc ?? {}), balance: 1e9 }; } else if (u < 0.6) x.cash = 5e8;
    if (rand() < 0.2 && hs.length >= 2) x.facility = { bbls: [hs[0].bbl, hs[1].bbl], balance: 1e6, drawn: 1e6, ratePct: 6, lender: "First Harbor Bank", productId: "harbor", originM: x.month - 10, maturityM: x.month + 40, ioUntilM: x.month, amortYears: 30, monthlyPmt: 6e3, minDSCR: 1.2, maxLTV: 0.7, recourse: true };
  },
  fundPrivateAsk: { ts: (s, a) => E.fundPrivateAsk(s, parcels, ...a), cases: (s) => [...(s.privateAsks ?? []).map((o) => [o.id]), ["nope"]], prep: (x) => ACTIONS.privateState(x) },
  declinePrivateAsk: { ts: (s, a) => E.declinePrivateAsk(s, ...a), cases: (s) => [...(s.privateAsks ?? []).map((o) => [o.id]), ["nope"]], prep: (x) => ACTIONS.privateState(x) },
  acceptPrivateBorrowQuote: { ts: (s, a) => E.acceptPrivateBorrowQuote(s, parcels, ...a), cases: (s) => [...(s.privateBorrowQuotes ?? []).map((o) => [o.id]), ["nope"]], prep: (x) => ACTIONS.privateState(x) },
  declinePrivateBorrowQuote: { ts: (s, a) => E.declinePrivateBorrowQuote(s, ...a), cases: (s) => [...(s.privateBorrowQuotes ?? []).map((o) => [o.id]), ["nope"]], prep: (x) => ACTIONS.privateState(x) },
  // read only: the refinance card on each deed (the refinance states), and its advice line on it at a few needs
  refiQuotes: { read: true, refused: (r) => !r.quotes.length, ts: (s, a) => E.refiQuotes(s, parcels, ...a), cases: (s) => [...Object.keys(s.holdings ?? {}), "9999999999"].map((b) => [b]), prep: (x) => ACTIONS.refinance.prep(x) },
  deskAdvice: {
    read: true, refused: (r) => r === undefined,
    ts: (s, a) => E.deskAdvice(...a),
    cases: (s) => Object.keys(s.holdings ?? {}).flatMap((b) => { const q = E.refiQuotes(s, parcels, b).quotes; return [[q, 0, false], [q, 5e5, true], [q, 3e6, true], [q, 5e7, false]]; }),
    prep: (x) => ACTIONS.refinance.prep(x),
  },
  // read only: the facility card on a pool (the openFacility states) and the facility page's status line
  facilityQuotes: {
    read: true, refused: (r) => !r.some((q) => q.available),
    ts: (s, a) => E.facilityQuotes(s, parcels, ...a),
    cases: (s) => { const hs = Object.keys(s.holdings ?? {}); return [hs, hs.slice(0, 2), hs.slice(1), [hs[0], "9999999999"]].filter((x) => x.length && x[0]).map((x) => [x]); },
    prep: (x) => ACTIONS.openFacility.prep(x),
  },
  facilityStatus: { read: true, refused: (r) => r === "", ts: (s) => E.facilityStatus(s, parcels), cases: () => [[]], prep: (x) => ACTIONS.facilityState(x) },
  // read only: the small numbers the screens read (the line, the cheque split, payoffs and penalties, the facility's
  // metrics and draw terms, a desk's mood on a file, the credit book's rooms)
  spendable: { read: true, oneSided: true, refused: (r) => !(r.total > 0), ts: (s) => E.spendable(s, parcels), cases: () => [[]], prep: (x) => ACTIONS.repayLoc.prep(x) },
  locRate: { read: true, oneSided: true, refused: (r) => !(r > 0), ts: (s) => E.locRate(s), cases: () => [[]], prep: (x) => ACTIONS.repayLoc.prep(x) },
  locAvailable: { read: true, refused: (r) => !(r > 0), ts: (s) => E.locAvailable(s, parcels), cases: () => [[]], prep: (x) => ACTIONS.repayLoc.prep(x) },
  locLimit: { read: true, refused: (r) => !(r > 0), ts: (s) => E.locLimit(s, parcels), cases: () => [[]], prep: (x) => ACTIONS.drawLoc.prep(x) },
  locDrawFor: { read: true, refused: (r) => r.short > 0, ts: (s, a) => E.locDrawFor(s, parcels, ...a), cases: () => [[0], [1e4], [5e5], [3e6], [1e9], [5e5, { allowLoc: false }]], prep: (x) => ACTIONS.repayLoc.prep(x) },
  payOffDue: { read: true, refused: (r) => !(r.penalty > 0), ts: (s, a) => E.payOffDue(a[0], a[1], s.econ), cases: (s) => Object.values(s.holdings ?? {}).flatMap((h) => [h.loan, h.mezz].filter(Boolean).map((l) => [l, s.month])), prep: (x) => ACTIONS.payOffLoan.prep(x) },
  prepayPenalty: { read: true, refused: (r) => !(r > 0), ts: (s, a) => E.prepayPenalty(a[0], a[1], s.econ), cases: (s) => Object.values(s.holdings ?? {}).flatMap((h) => [h.loan, h.mezz].filter(Boolean).flatMap((l) => [[l, s.month], [{ ...l, balance: l.balance / 2 }, s.month]])), prep: (x) => ACTIONS.payOffLoan.prep(x) },
  facilityMetrics: { read: true, refused: (r) => r.dscr === null, ts: (s) => E.facilityMetrics(s, parcels), cases: () => [[]], prep: (x) => ACTIONS.facilityState(x) },
  facilityDrawTerms: { read: true, refused: (r) => !(r.annualDs > 0), ts: (s, a) => E.facilityDrawTerms(...a), cases: () => [[5e6, 6, 12, 25, 6e5, 1e7], [5e6, 6.5, 0, 30, 4e5, 8e6], [0, 6, 0, 30, 4e5, 0], [2e6, 7, 0, 25, 0, 3e6]], prep: null },
  creditBookRoom: { read: true, refused: (r) => !(r > 0), ts: (s) => E.creditBookRoom(s, parcels), cases: () => [[]], prep: (x) => ACTIONS.noteState(x) },
  privateSleeveCapacity: { read: true, refused: (r) => !(r > 0), ts: (s) => E.privateSleeveCapacity(s, parcels), cases: () => [[]], prep: (x) => ACTIONS.privateState(x) },
  workoutMood: { read: true, refused: (r) => !r.willExtend, ts: (s, a) => E.workoutMood(s, ...a), cases: (s) => [...(s.lenders ?? []).map((l) => [l.name]), ...Object.values(s.workouts ?? {}).map((w) => [w.lender, w.bbl])], prep: (x) => { ACTIONS.workoutState(x); for (const l of x.lenders ?? []) if (rand() < 0.4) l.capital *= 0.1 + 0.5 * rand(); } },
  // read only: the deeds a pool could take (the facility states, files, sales, partners)
  pledgeable: { read: true, refused: (r) => !r.length, ts: (s) => E.pledgeable(s, parcels), cases: () => [[]], prep: (x) => { ACTIONS.payOffLoan.prep(x); if (rand() < 0.3) ACTIONS.workoutState(x); } },
  // read only: a deed's debt readings, on its holding and on a what-if one with the loan halved
  ...Object.fromEntries([["dscr", (s, r, h) => E.dscr(r, s, h)], ["ltv", (s, r, h) => E.ltv(r, s, h, parcels)], ["lenderValue", (s, r, h) => E.lenderValue(s, r, h, parcels)],
    ["equityCureNeed", (s, r, h) => E.equityCureNeed(r, s, h, parcels)], ["covenantNoiYr", (s, r, h) => E.covenantNoiYr(s, r, h)]].map(([k, f]) => [k, {
    read: true, oneSided: k === "lenderValue" || k === "ltv", refused: (r) => r === null || !(r > 0),
    ts: (s, a) => { const r = E.resolveRec(parcels, s, a[0]); const h = a[1] ?? s.holdings[a[0]]; return r && h ? f(s, r, h) : null; },
    cases: (s) => Object.values(s.holdings ?? {}).flatMap((h) => [[h.bbl], ...(h.loan ? [[h.bbl, { ...h, loan: { ...h.loan, balance: h.loan.balance / 2, monthlyPmt: h.loan.monthlyPmt / 2 } }]] : [])]),
    prep: (x) => ACTIONS.paydownLoan.prep(x),
  }])),
  // debt.ts buyRateCap: each deed and one not held; floating or fixed (by the flag or a "float" product), a short
  // or long bench, a cap already bought, the premium beyond cash and the line or paid partly from the line
  buyRateCap: {
    ts: (s, a) => E.buyRateCap(s, parcels, ...a),
    cases: (s) => [...Object.keys(s.holdings ?? {}).map((b) => [b]), ["9999999999"]],
    prep: (x) => {
      const u = rand();
      if (u < 0.3) x.cash = 1e3 * rand(); else if (u < 0.5) x.cash = -2e4;
      { const w = rand(); if (w < 0.3) x.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 }; else if (w < 0.6) x.loc = { ...(x.loc ?? {}), balance: 1e9 }; }
      for (const h of Object.values(x.holdings ?? {})) {
        if (!h.loan) continue;
        const v = rand();
        if (v < 0.5) h.loan.floating = true; else if (v < 0.65) { delete h.loan.floating; h.loan.product = "float"; } else if (v < 0.75) h.loan.floating = false;
        if (rand() < 0.4) h.loan.bench = rand() < 0.5 ? "short" : "long";
        if (rand() < 0.15) h.loan.cap = { strike: 5, expiresM: x.month + 12 };
      }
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
  // acquire.ts, buying off the tape: an offer on a listing (each price against the ask, and a best and final), the
  // seller's number taken, the table left; on every talk, every listing, and parcels off the market
  negotiate: {
    ts: (s, a) => E.negotiate(s, parcels, ...a),
    cases: (s) => buyCases(s).flatMap((b) => {
      const ask = s.listings.find((l) => l.bbl === b)?.ask ?? 2e6;
      return [[b, ask * 0.85], [b, ask, true], [b, ask * 1.3], ...(rand() < 0.3 ? [[b, 0], [b, -5], [b, ask * 0.5, true]] : [])];
    }),
    prep: (x) => buyPrep(x),
  },
  acceptCounter: { ts: (s, a) => E.acceptCounter(s, parcels, ...a), cases: (s) => buyCases(s).map((b) => [b]), prep: (x) => buyPrep(x) },
  walkAway: { ts: (s, a) => E.walkAway(s, parcels, ...a), cases: (s) => buyCases(s).map((b) => [b]), prep: (x) => buyPrep(x), noWhy: true },
  // actions.ts, off the market: a blind bid to an owner who asked for one (at, under and far under its floor, a third
  // bid), and the one counter to a number an owner named (taken, met halfway, held, walked from)
  submitBlindBid: {
    ts: (s, a) => E.submitBlindBid(s, parcels, ...a),
    cases: (s) => offCases(s).flatMap((b) => { const r = s.approaches[b]?.reserve ?? 2e6; return [[b, r * 1.2], [b, r], [b, r * 0.95], [b, r * 0.85], [b, r * 0.5], [b, 0]]; }),
    prep: (x) => offPrep(x),
  },
  counterOffMarket: {
    ts: (s, a) => E.counterOffMarket(s, parcels, adjacency, ...a),
    cases: (s) => offCases(s).flatMap((b) => { const k = s.approaches[b]?.ask ?? 2e6; return [[b], [b, k], [b, k * 0.95], [b, k * 0.9], [b, k * 0.8], [b, k * 0.5], [b, -1]]; }),
    prep: (x) => offPrep(x),
  },
  ...QUERIES(),
  // ---- YOUR PURCHASE (engine-rs actions/purchase.rs): eight purchases drawn a state (purchaseCase)
  executePurchase: {
    ts: (s, a) => E.executePurchase(s, parcels, ...a),
    cases: (s) => Array.from({ length: 8 }, () => purchaseCase(s)),
    prep: purchasePrep,
  },
  // ---- THE LEASING DESK (engine-rs actions/leasing.rs): letters answered, tenants' asks, auto-lease and its caps,
  // spec suites, blend-and-extend, buyouts. A setter returns the state alone (no refusal to see: noWhy).
  // A pre-lease letter is not in Rust (priced as the building it will be): action_json answers no-action for it.
  respondLOI: {
    ts: (s, a) => E.respondLOI(s, parcels, ...a),
    cases: (s) => [...(s.lois ?? []).filter((l) => l.kind !== "prelease").slice(0, 5).flatMap((l) => [
      [l.id, "accept", false], [l.id, "pass", false], [l.id, "counter", false],
      [l.id, "counter", false, { rentPsf: l.rentPsf * 1.04 }],
      [l.id, "counter", false, { rentPsf: l.rentPsf * 1.3, tiPsf: 0, bestFinal: true }],
      [l.id, "counter", false, { rentPsf: l.rentPsf * 0.98, freeM: (l.freeM ?? 0) + 2, due: true }],
      [l.id, "counter", false, { termM: l.termM + 24, bumpPct: 3.6 }],
    ]), [-7, "accept", false]],
    prep: (x) => {
      prepDesk(x);
      writeLetters(x);
      const m = x.month, rolls = Object.keys(x.econ.streetRolls ?? {});
      for (const l of x.lois ?? []) {
        if (rand() < 0.7) l.resNE = +(l.rentPsf * (0.6 + rand() * 0.8)).toFixed(4);
        if (rand() < 0.5 && rolls.length) { l.altBbl = pick(rolls); l.patienceM = Math.floor(rand() * 14); }
        if (rand() < 0.4) l.tourId = 10 + Math.floor(rand() * 3);
        const u = rand();
        if (u < 0.08) { l.countered = true; l.awaitM = m + 1; } else if (u < 0.16) l.countered = true; else if (u < 0.22) l.stage = "countered";
      }
    },
  },
  answerAsk: {
    ts: (s, a) => E.answerAsk(s, parcels, ...a),
    cases: (s) => [...(s.asks ?? []).flatMap((q) => [[q.id, "grant"], [q.id, "decline"]]), [-3, "grant"]],
    prep: prepDesk,
  },
  setAutoLease: {
    noWhy: true,
    ts: (s, a) => ({ s: E.setAutoLease(s, parcels, ...a) }),
    cases: (s) => [...held(s).flatMap((b) => [[b, true], [b, false]]), ["9999999999", true]],
    prep: prepDesk,
  },
  setAutoCaps: {
    noWhy: true,
    ts: (s, a) => ({ s: E.setAutoCaps(s, parcels, ...a) }),
    cases: () => [[{ free: 1.26, ti: 0.8 }], [{}], [{ mkt: true, maxSf: 4000.4 }], [{ free: -1, ti: 5, maxSf: -5 }]],
    prep: prepDesk,
  },
  setBuildingAutoCaps: {
    noWhy: true,
    ts: (s, a) => ({ s: E.setBuildingAutoCaps(s, parcels, ...a) }),
    cases: (s) => [...held(s).flatMap((b) => [[b, { free: 0.7 }], [b, {}], [b, { mkt: false, maxSf: 8000, ti: 2.4 }]]), ["9999999999", { free: 1 }]],
    prep: prepDesk,
  },
  buildSpecSuites: {
    ts: (s, a) => E.buildSpecSuites(s, parcels, ...a),
    cases: (s) => [...held(s).flatMap((b) => [[b, "office", 3000], [b, "retail", 12000], [b, "industrial", 1e7], [b, "multifamily", 3000], [b, "office", 400]]), ["9999999999", "office", 3000]],
    prep: (x) => { prepDesk(x); for (const h of Object.values(x.holdings ?? {})) { if (rand() < 0.15) h.specSuites = { sf: 2000, readyM: x.month + 2, use: "office" }; if (rand() < 0.4) h.tenants = h.tenants.slice(0, Math.floor(h.tenants.length / 2)); } },
  },
  blendExtend: {
    ts: (s, a) => E.blendExtend(s, parcels, ...a),
    cases: (s) => [...held(s).flatMap((b) => [...H(s, b).tenants.slice(0, 5).map((_, i) => [b, i]), [b, -1], [b, 999]]), ["9999999999", 0]],
    prep: (x) => { prepDesk(x); for (const h of Object.values(x.holdings ?? {})) for (const t of h.tenants ?? []) if (rand() < 0.5) { t.endM = x.month + 6 + Math.floor(rand() * 72); if (rand() < 0.4) t.rentPsf *= 1.3; else if (rand() < 0.3) t.rentPsf *= 0.8; } },
  },
  buyOutTenants: {
    ts: (s, a) => E.buyOutTenants(s, parcels, ...a),
    cases: (s) => [...held(s).map((b) => [b]), ["9999999999"]],
    prep: prepDesk,
  },
  repayLoc: {
    ts: (s, a) => E.repayLoc(s, ...a),
    cases: (s) => [[0], [-1], [NaN], [1e4], [(s.loc?.balance ?? 0) / 2], [s.loc?.balance ?? 0], [1e12]],
    prep: (x) => { const u = rand(); if (u < 0.25) x.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 }; else x.loc.balance = (x.loc.balance ?? 0) + 2e6 * rand(); if (rand() < 0.3) x.cash = -5e4; else if (rand() < 0.3) x.cash = 3e5; },
  },
};

// YOUR BOOK SOLD WHOLE (portfolio.ts, portfoliosale.ts; corporate): the states a book's actions turn on. A few more of
// your deeds (a new game's player holds three at most), then the things that refuse one — a crane, a workout, a JV
// partner, the fund's book beside the sponsor's — a facility over some of them, and (`open` of the time) a process
// in the market, yours or a buyer's unsolicited bid, with bids from firms on the street.
let BUILT;
function prepBook(x, open) {
  BUILT ??= bbls.filter((b) => parcels[b].class !== "land" && parcels[b].bldgArea > 0);
  const owned = new Set((x.rivals ?? []).flatMap((r) => r.bbls)), m = x.month;
  for (let i = 0; i < 5; i++) {
    const b = pick(BUILT);
    if (owned.has(b) || x.holdings[b]) continue;
    x.holdings[b] = { bbl: b, boughtM: m - 12, costBasis: 2e6 + Math.round(2e7 * rand()), loan: null, condition: "standard", tenants: [], cfHistory: [] };
  }
  const own = Object.keys(x.holdings).filter((b) => parcels[b]);
  const d0 = Object.values(x.developments ?? {})[0];
  for (const b of own) {
    const h = x.holdings[b], r = rand();
    if (r < 0.04 && d0) x.developments[b] = { ...d0, bbl: b };
    else if (r < 0.08) (x.workouts ??= {})[b] = { bbl: b, lender: "First Harbor Bank", startM: m - 2, stage: "notice", cause: "balloon", cure: 1e5, decideM: m + 2, asks: 0, missedMs: 1 };
    else if (r < 0.11) h.jv = { share: 0.3, partner: "Pier Partners", sinceM: m - 6, price: 1e6 };
  }
  if (!x.fund && rand() < 0.4) x.fund = { raisedM: m - 20, size: 5e7, uncalled: 3e7 * rand(), cash: 2e6 * rand(), called: 2e7, distributed: 0, promotePaid: 0, prefAccrued: 0, investEndM: m + 30, lifeEndM: m + 90, pref: 8, promote: 20, gpCommit: 1e6 };
  if (x.fund && !x.fund.settled && rand() < 0.5) { const all = rand() < 0.3; for (const b of own) if (all || rand() < 0.5) { x.holdings[b].fundOwned = true; delete x.holdings[b].jv; } }
  if (own.length >= 2 && rand() < 0.5) x.facility = { bbls: own.slice(0, 2 + Math.floor(rand() * 3)), balance: rand() < 0.2 ? 0 : 3e6 + rand() * 2e7, drawn: 1e7, ratePct: 6, lender: "First Harbor Bank", productId: "harbor", originM: m - 10, maturityM: m + 40, ioUntilM: m, amortYears: 30, monthlyPmt: 6e4, minDSCR: 1.2, maxLTV: 0.7, recourse: true };
  if (own.length >= 2 && rand() < open) {
    const set = own.slice(0, 2 + Math.floor(rand() * 3)), riv = x.rivals ?? [];
    const bid = () => { const r = pick(riv.length ? riv : [{ id: "r0", name: "Nobody & Co" }]); return { name: r.name, price: 1e7 + Math.round(3e7 * rand()), expiresM: m + (rand() < 0.8 ? 1 : -1), ...(rand() < 0.8 ? { firmId: r.id } : {}), ...(rand() < 0.6 ? { limit: 1.04 + 0.12 * rand() } : {}), ...(rand() < 0.25 ? { countered: true } : {}) }; };
    x.portfolioSale = { bbls: set, ask: 2e7, listedM: m - 3, sumOfParts: 2.2e7, bids: rand() < 0.75 ? [bid(), ...(rand() < 0.5 ? [bid()] : [])] : [], ...(rand() < 0.3 ? { unsolicited: true } : {}) };
  }
}
/** A book of your deeds for a listing: some twice, some not yours, now and then one alone. */
const bookCases = (s, asks) => {
  const own = held(s), out = [];
  for (const ask of asks) {
    const n = rand() < 0.15 ? 1 : 2 + Math.floor(rand() * 4);
    out.push([Array.from({ length: n }, () => (own.length && rand() < 0.9 ? pick(own) : "0-not-yours")), ask]);
  }
  return out;
};
/** Closing one: a process nearly always, its best bid most often from a firm that can close it (packageCanClose). */
function prepAccept(x) {
  prepBook(x, 0.9);
  const ps = x.portfolioSale, riv = (x.rivals ?? []).filter((r) => r.failedM === undefined);
  if (!ps?.bids?.length || !riv.length) return;
  const price = 5e6 + Math.round(4e7 * rand()), live = ps.bbls.filter((b) => x.holdings[b]);
  for (const f of riv) if (rand() < 0.5) f.cash += 1.5e8;
  const able = rand() < 0.8 ? riv.filter((f) => E.packageCanClose(x, parcels, f, live, price)) : [];
  const r = able.length ? pick(able) : pick(riv);
  ps.bids[0] = { ...ps.bids[0], name: r.name, expiresM: x.month + (rand() < 0.9 ? 1 : -1), price };
  if (rand() < 0.85) ps.bids[0].firmId = r.id; else delete ps.bids[0].firmId;
  if (rand() < 0.1) r.failedM = x.month - 1;
  // the fund's whole book, bought cheap (the sponsor's co-invest share of its gain is taxed at the close)
  if (rand() < 0.3) {
    x.fund ??= { raisedM: x.month - 20, size: 5e7, uncalled: 1e7, cash: 1e6, called: 2e7, distributed: 0, promotePaid: 0, prefAccrued: 0, investEndM: x.month + 30, lifeEndM: x.month + 90, pref: 8, promote: 20, gpCommit: 1e6 };
    delete x.fund.settled;
    x.fund.gpCommit = 1e6;   // dollars: the co-invest share is gpCommit / called
    for (const b of Object.keys(x.holdings)) { x.holdings[b].fundOwned = live.includes(b); delete x.holdings[b].jv; if (live.includes(b)) x.holdings[b].costBasis = 5e5; }
  }
  // an assembled site in the book: a lot folded into one of its deeds, held beside it
  if (rand() < 0.4 && live.length) {
    const child = bbls.find((b) => !x.holdings[b] && parcels[b].class === "land" && !(x.rivals ?? []).some((f) => f.bbls.includes(b)));
    if (child) { x.holdings[child] = { ...x.holdings[live[0]], bbl: child, tenants: [] }; delete x.holdings[child].sale; (x.merged ??= {})[child] = live[0]; }
  }
}
/** The street book: your deeds (some on the tape already), a package of yours already up, the street's books. */
function prepStreet(x) {
  prepBook(x, 0);
  const own = held(x).filter((b) => parcels[b]);
  const l0 = (x.listings ?? [])[0];
  if (l0) for (const b of own) if (rand() < 0.12) x.listings.push({ ...l0, bbl: b });
  const p0 = (x.portfolios ?? [])[0];
  if (own.length >= 2 && rand() < 0.3) {
    const mine = { ...(p0 ?? { reason: "Offered as one package." }), id: "pfmine", bbls: own.slice(0, 2), ask: 9e6, gross: 1e7, listedM: x.month - 1, expiresM: x.month + 17, cuts: 0, player: true };
    for (const k of ["sellerId", "sellerLender", "reo", "reoBooks", "reoBorrower", "talks", "reserve"]) delete mine[k];
    (x.portfolios ??= []).push(mine);
    for (const b of mine.bbls) x.holdings[b].inPackage = true;
  }
  if (rand() < 0.3) x.nextPortfolioId = 40;
}
const BOOK_ACTIONS = {
  listPortfolio: {
    ts: (s, a) => E.listPortfolio(s, parcels, ...a),
    cases: (s) => bookCases(s, [0, -1, 5e6, 2e7, 6e7, 1.5e8, NaN]),
    prep: (x) => { prepBook(x, 0.15); for (const r of (x.rivals ?? []).slice(0, 12)) if (rand() < 0.5) r.cash += 8e7; },
  },
  delistPortfolio: { ts: (s) => ({ s: E.delistPortfolio(s) }), cases: () => [[]], prep: (x) => prepBook(x, 0.6), noWhy: true },
  repricePortfolio: {
    ts: (s, a) => E.repricePortfolio(s, ...a),
    cases: (s) => { const k = s.portfolioSale?.ask ?? 1e7; return [[0], [-5], [NaN], [k * 0.9], [k * 1.01], [k * 1.3]]; },
    prep: (x) => prepBook(x, 0.6),
  },
  counterPortfolio: {
    ts: (s, a) => E.counterPortfolio(s, ...a),
    cases: (s) => { const b = s.portfolioSale?.bids?.[0]?.price ?? 1e7; return [[b], [b * 1.004], [b * 1.05], [b * 1.15], [b * 1.4], [NaN]]; },
    prep: (x) => prepBook(x, 0.6),
  },
  acceptPortfolioBid: { ts: (s) => E.acceptPortfolioBid(s, parcels), cases: () => [[]], prep: prepAccept },
  listStreetPortfolio: {
    ts: (s, a) => E.listStreetPortfolio(s, parcels, ...a),
    cases: (s) => bookCases(s, [undefined, 0, -2, NaN, 7.5e6, 3.2e7 + 499]).map(([b, a]) => (a === undefined ? [b] : [b, a])),
    prep: prepStreet,
  },
  withdrawPortfolio: {
    ts: (s, a) => ({ s: E.withdrawPortfolio(s, ...a) }),
    cases: (s) => [...(s.portfolios ?? []).map((p) => [p.id]), ["pf-none"]],
    prep: prepStreet, noWhy: true,
  },
};
/** The street's books on the tape: a firm's book of its deeds, or a desk's REO book (its deeds' books with the desk), now and then in talks. */
function prepStreetBooks(x) {
  const m = x.month, riv = (x.rivals ?? []).filter((r) => r.failedM === undefined && r.bbls.length >= 2);
  x.portfolios = (x.portfolios ?? []).filter((p) => !p.id.startsWith("pfst"));
  for (let i = 0; i < 3 && riv.length; i++) {
    const r = pick(riv), bb = r.bbls.filter((b) => parcels[b]).slice(0, 2 + Math.floor(rand() * 2));
    if (bb.length < 2) continue;
    // (a jittered market can price a building at NaN: the book's numbers are written finite, as the game's are)
    const g0 = Math.round(bb.reduce((a, b) => a + E.assetValue(parcels[b], x.econ, E.gradeOf(x, parcels[b])), 0));
    const gross = Number.isFinite(g0) && g0 > 0 ? g0 : 1e7;
    const desk = rand() < 0.35;
    const p = { id: `pfst${i}`, bbls: bb, ask: Math.round(gross * (0.8 + 0.3 * rand()) / 1000) * 1000, gross, listedM: m - 2, expiresM: m + 10, cuts: 0, reason: "Street book.", ...(desk ? { reo: true, sellerLender: "First Harbor Bank" } : { sellerId: r.id }) };
    if (desk) p.reoBooks = Object.fromEntries(bb.map((b) => [b, { reoBook: 1e6 + Math.round(4e6 * rand()), ...(rand() < 0.5 ? { reoLoss: 2e5 } : {}), ...(rand() < 0.5 ? { reoShare: 0.6 } : {}), ...(rand() < 0.3 ? { reoSurplus: { claim: 3e5, owner: r.id } } : {}) }]));
    if (rand() < 0.4) p.talks = { yourPrice: Math.round(p.ask * 0.8), theirPrice: Math.round(p.ask * 0.93), openedM: m - 1, ...(rand() < 0.5 ? { final: true } : {}) };
    x.portfolios.push(p);
  }
  if (rand() < 0.7) x.cash += 6e7 + 6e7 * rand();
}
// A book whose deed a jittered market prices at NaN closes at a NaN share, and executePurchase at a NaN price is a
// known gap of its own (actions/purchase.rs writes the holding through json!, which drops a NaN `assessed`; the
// books' NaN line, fund.rs): such books are not asked here (RUST_PORT_PLAN.md).
const finiteBook = (s, p) => p.bbls.every((b) => { const r = E.resolveRec(parcels, s, b); return !r || Number.isFinite(E.assetValue(r, s.econ, E.gradeOf(s, r))); });
const streetIds = (s) => [...(s.portfolios ?? []).filter((p) => finiteBook(s, p)).map((p) => p.id), "pf-none"];
Object.assign(BOOK_ACTIONS, {
  buyPortfolio: {
    ts: (s, a) => E.buyPortfolio(s, parcels, ...a),
    cases: (s) => streetIds(s).flatMap((id) => { const k = (s.portfolios ?? []).find((p) => p.id === id)?.ask ?? 1e7; return [[id], [id, 0], [id, -1], [id, k * 0.95], [id, k * 1.1]]; }),
    prep: prepStreetBooks,
  },
  offerStreetBook: {
    ts: (s, a) => E.offerStreetBook(s, parcels, ...a),
    cases: (s) => streetIds(s).flatMap((id) => { const k = (s.portfolios ?? []).find((p) => p.id === id)?.ask ?? 1e7; return [[id, k], [id, k * 0.95], [id, k * 0.9], [id, k * 0.8], [id, k * 0.5], [id, 0], [id, NaN]]; }),
    prep: prepStreetBooks,
  },
  acceptStreetBook: { ts: (s, a) => E.acceptStreetBook(s, parcels, ...a), cases: (s) => streetIds(s).map((id) => [id]), prep: prepStreetBooks },
});
// A FIRM TAKEN PRIVATE (takeprivate.ts): a few firms a state, at their ask, under it, an insult under it, nothing,
// and over it, on cash or on the desks; a player who can raise the cheque most of the time, a board cooling off,
// a firm already gone, and an offer on the desk from its banker.
const tpFirms = (s) => (s.rivals ?? []).filter((r) => r.bbls.length).slice(0, 40).filter((_, i) => i % 9 === (s.month % 9)).slice(0, 3).map((r) => r.id);
Object.assign(BOOK_ACTIONS, {
  offerTakePrivate: {
    ts: (s, a) => E.offerTakePrivate(s, parcels, ...a),
    cases: (s) => [...tpFirms(s), "r-none"].flatMap((id) => {
      const k = E.takePrivateQuote(s, parcels, id)?.ask ?? 1e7, fin = rand() < 0.5 ? "cash" : "debt";
      return [[id, k, fin], [id, k * 0.95, fin], [id, k * 0.7, fin], [id, 0, fin], [id, k * 1.2, fin]];
    }),
    prep: (x) => {
      if (rand() < 0.75) x.cash += 1e8 + 3e8 * rand();
      const riv = (x.rivals ?? []).filter((r) => r.bbls.length);
      if (riv.length && rand() < 0.3) { const r = pick(riv); ((x.takePrivate ??= {}).cool ??= {})[r.id] = x.month + 6; }
      if (riv.length && rand() < 0.3) { const r = pick(riv); (x.takePrivate ??= {}).offer = { firmId: r.id, name: r.name, m: x.month - 1, expiresM: x.month + 3, ask: 1e7, why: "A banker rang." }; }
      if (riv.length && rand() < 0.15) { const r = pick(riv); r.failedM = x.month - 1; if (rand() < 0.5) r.takenPrivateM = x.month - 1; }
    },
  },
});
Object.assign(ACTIONS, BOOK_ACTIONS);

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

// --shard i/n: every n-th action from the i-th (CI runs the actions in parts)
const SHARD = (arg("--shard") ?? "0/1").split("/").map(Number);
const STEPS = (arg("--actions") ?? Object.keys(ACTIONS).filter((k) => ACTIONS[k].ts).join(",")).split(",").filter((_, i) => i % SHARD[1] === SHARD[0]);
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
      { let h = 0x811c9dc5; for (const c of `jitter|${seed}|${g.month}|${f}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0; lcg = h || 1; }
      if (f > 0) { const x = JSON.parse(base); const { month, seed: sd } = x; jitter(x, 0); jitter(x.econ, 1); jitter(x.loc, 0); x.month = month; x.seed = sd; text = JSON.stringify(x); }
      for (const name of STEPS) {
        const A = ACTIONS[name];
        // each action's prep and picks from its own seed (FNV-1a of the action, the seed, the month and the copy), so
        // which actions run beside it (--actions, --shard) does not move its states
        { let h = 0x811c9dc5; for (const c of `${name}|${seed}|${g.month}|${f}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0; lcg = h || 1; }
        // `copies`: a read whose branches turn on the state alone (a goal, a year closed) takes several prepped copies
        const texts = f % 2 === 1 && A.prep ? Array.from({ length: A.copies ?? 1 }, () => { const x = JSON.parse(text); A.prep(x); return JSON.stringify(x); }) : [text];
        for (const text1 of texts) {
          // a read-only query reads one copy of the state for all its cases, and checks Rust's state whole once:
          // every later case must hand back the same text
          const shared = A.read ? JSON.parse(text1, reviver) : null;
          let st0 = null;
          let cs = A.cases(shared ?? JSON.parse(text1, reviver));
          // --cases N: at most N of them on this state (CI), picked by the harness's sequence
          if (CASES && cs.length > CASES) { const keep = []; while (keep.length < CASES) keep.push(cs.splice(Math.floor(rand() * cs.length), 1)[0]); cs = keep; }
          for (const args of cs) {
            const ts = shared ?? JSON.parse(text1, reviver);
            let r;
            try { r = A.ts(ts, args); } catch (err) { if (!f) throw err; continue; }
            // a read-only quote returns a plain object: the state must come back as it went in, and "refused" is a why
            // (or what its `refused` says)
            const { s: after, err, msg, ...rest } = A.read ? { s: st0 ? null : JSON.parse(text1, reviver), err: (A.refused ? A.refused(r) : r?.why) ? (r?.why ?? "refused") : undefined, read: r } : r;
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
            // refused: an err, or (an action that returns the state alone) the state as it was handed
            const same = !A.read && !err && JSON.stringify(after, replacer) === text1;
            if (err || same) refused[name] = (refused[name] ?? 0) + 1; else moved[name] = (moved[name] ?? 0) + 1;
            // which refusal (its first words, and whether the standing note rides on it): the branches a replay reached
            { const k = A.tag ? `${name}: ${A.tag(rest.read, args)}` : `${name}: ${same ? "unchanged" : err ? err.slice(0, 28) + (/ The bank cut| standing/.test(err) ? " +standing" : "") : `done${msg ? ` · ${msg.replace(/[\d$,.]+/g, "#").slice(0, 34)}` : ""}`}`; why[k] = (why[k] ?? 0) + 1; }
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
  // (a sampled run, --cases, cannot promise both sides of every action: there it is a note, and the full run is the proof)
  if (!moved[name] || (!refused[name] && !ACTIONS[name].oneSided && !ACTIONS[name].noWhy)) {
    if (CASES) console.log(`note  ${name} was never ${moved[name] ? "refused" : "done"} in this sample`);
    else { console.error(`FAIL  ${name} was never ${moved[name] ? "refused" : "done"}: the replay proves nothing about that side`); bad++; }
  }
}
console.log(bad ? `rs-action: ${bad} of ${checked} replays differ` : `rs-action: ${STEPS.join(", ")} in Rust leave every value as TypeScript does (${checked} replays)`);
process.exit(bad ? 1 : 0);
