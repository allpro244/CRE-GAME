// THE PLAYER'S ACTIONS IN RUST, the read-only queries the interface asks (engine-rs actions/queries.rs): this
// module's entries in test/rs-action.mjs's ACTIONS, with their states' preps.
import { ACTIONS, bbls, E, EARLIER, H, held, OTHER, parcels, pick, rand, rec, reviver, someBbls, USES, usesOf } from "./common.mjs";
import { prepDesk } from "./leasing.mjs";

const SAMPLE = bbls.filter((_, i) => i % 97 === 5);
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
    saleExchangeLadder: q((s, [b, p]) => E.saleExchangeLadder(s, parcels, H(s, b), p), (s) => held(s).flatMap((b) => prices(H(s, b)).map((p) => [b, p])), { prep: prepSale }),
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
  // batch 4: the screens' small reads (acquire.ts, actions.ts, firm.ts, firmMind.ts, demand.ts, standing.ts,
  // streetRolls.ts, comps.ts, dev.ts, goals.ts, holderLife.ts, jobTrouble.ts, leasing.ts, mix.ts, proforma.ts,
  // propmarket.ts, rivals.ts, sim.ts, storyline.ts, types.ts, value.ts)
  const KINDS = ["estate", "institution", "partnership", "developer", "local", "lender"];
  const rivalIds = (s) => (s.rivals ?? []).map((r) => r.id);
  const landBbls = (s) => [...new Set([...OTHER, ...held(s), ...SAMPLE.filter((b) => parcels[b].class === "land").slice(0, 4)])];
  const blockOf = (b) => parcels[b]?.block;
  /** Approaches on a few deeds: a number named (an ask, its month) or not, refused, old. */
  function prepApproach(x) {
    x.approaches ??= {};
    for (const b of [...SAMPLE.slice(0, 6), ...x.listings.slice(0, 2).map((l) => l.bbl)]) {
      const u = rand();
      if (u < 0.2) continue;
      x.approaches[b] = { q: x.month - Math.floor(rand() * 12), refused: rand() < 0.2, ...(rand() < 0.6 ? { ask: 1e6 + 5e6 * rand(), askM: x.month - Math.floor(rand() * 8) } : {}) };
    }
  }
  /** Who sells: a failed firm, a stressed one, a short sale on a city loan, a receiver's listing, a holder's pin. */
  function prepSeller(x) {
    const rs = x.rivals ?? [];
    for (const r of rs) { const v = rand(); if (v < 0.1) r.failedM = x.month - 2; else if (v < 0.25) r.stressMs = 3 + Math.floor(rand() * 6); }
    for (const li of x.listings.slice(0, 6)) {
      const v = rand();
      if (v < 0.25) { li.distress = true; li.reason = "receiver"; } else if (v < 0.4) { li.distress = true; li.loanBasis = 1e6 * rand(); }
      else if (v < 0.55 && li.sellerId && Object.keys(x.cityLoans ?? {}).length) { const r = rs.find((r) => r.id === li.sellerId); if (r) { x.cityLoans[li.bbl] = { ...Object.values(x.cityLoans)[0], bbl: li.bbl, obligorId: r.id, balance: (li.reserve ?? li.ask) * 1.5 }; li.reserve ??= li.ask * 0.9; } }
    }
  }
  /** Construction jobs in each kind of trouble. */
  function prepJobs(x) {
    const rs = x.rivals ?? [];
    for (const j of x.cityJobs ?? []) {
      const v = rand();
      if (v < 0.12) { j.orphaned = true; if (rand() < 0.5) j.listedM = x.month - 1; }
      else if (v < 0.24) { j.repudiatedM = x.month - 2; if (rand() < 0.4) delete j.lender; }
      else if (v < 0.36) { j.slipCash = 1e5 * rand(); if (rand() < 0.4) delete j.firmId; }
      else if (v < 0.5 && j.firmId) { const r = rs.find((r) => r.id === j.firmId); if (r) { if (rand() < 0.3) r.failedM = x.month - 1; else r.stressMs = pick([1, 2, 5]); } }
      else if (v < 0.62) { const q = (x.econ.deliveryQueue ?? []).find((p) => p.bbl === j.bbl); if (q) q.status = "stalled"; }
      else if (v < 0.75) j.deliverM = x.month - Math.floor(rand() * 3);
    }
  }
  /** The holders' dated pressures: balloons inside the year with a gap or in default, buyouts, dissolutions, retirements, divorces. */
  function prepPressure(x) {
    const loans = Object.values(x.streetLoans ?? {});
    for (const l of loans) { const v = rand(); if (v < 0.05) { l.maturityM = x.month + 6; l.gap = 1e5 * rand(); } else if (v < 0.08) { l.maturityM = x.month + 3; l.status = "default"; } else if (v < 0.1) { l.maturityM = x.month + 30; l.gap = 1e5; } }
    for (const st of Object.values(x.holderLife ?? {})) {
      const v = rand();
      if (v < 0.2) (st.needs ??= []).push({ dueM: x.month + 12, usd: 1e6, ratePct: 7, sinceM: x.month - 1, what: pick(["buyout", "commission"]), to: "heirs" });
      else if (v < 0.35) st.dissolvedM = x.month - pick([2, 20]);
      else if (v < 0.5) st.retiredM = x.month - pick([1, 14]);
      else if (v < 0.65) st.divorce = { m: x.month - pick([3, 13]), how: pick(["buyout", "sale"]) };
    }
  }
  const PLANS = [{ commitment: 2e7, months: 24, ltc: 0.65 }, { commitment: 5e6, months: 18, ltc: 0.6 }, { commitment: 0, months: 30, ltc: 0.8 }, { commitment: -1, months: 12, ltc: 0.6000000001 }, { commitment: 8.5e6, months: 0, ltc: 0.55 }];
  Object.assign(out, {
    // acquire.ts: the approach on a deed, its number's last month and whether it still stands
    approachLastM: q((s, [b]) => E.approachLastM(s.approaches[b]), (s) => Object.keys(s.approaches ?? {}).map((b) => [b]), { prep: prepApproach }),
    approachLive: q((s, [b, m]) => E.approachLive(s.approaches[b], m), (s) => [...Object.keys(s.approaches ?? {}), "9999999999"].flatMap((b) => [[b, s.month], [b, s.month + 4], [b, s.month + 9]]),
      { prep: prepApproach, tag: (r) => String(r) }),
    lastMonthOf: q((s, [b]) => E.lastMonthOf(s, s.listings.find((l) => l.bbl === b)), (s) => s.listings.slice(0, 12).map((l) => [l.bbl]),
      { prep: (x) => { for (const l of x.listings) if (rand() < 0.4) l.expiresM = x.month - Math.floor(rand() * 3); } }),
    sellerOf: q((s, [b]) => E.sellerOf(s, parcels, b), (s) => [...new Set([...s.listings.slice(0, 8).map((l) => l.bbl), ...firmBbls(s), ...sample.slice(0, 12), ...held(s), "9999999999"])].map((b) => [b]),
      { prep: prepSeller, tag: (r) => `${r.kind}${r.holderId ? " held" : ""}` }),
    sellerText: q((s, [k]) => E.sellerText(k), () => KINDS.map((k) => [k])),
    // actions.ts: a site's deeds (merged children; the arm is assembly.rs's), the 1031's sentence, the opening counter, a ground lease's terms
    siteDeeds: q((s, [b]) => E.siteDeeds(s, b), (s) => [...new Set([...held(s), ...Object.keys(s.merged ?? {}), ...Object.values(s.merged ?? {}), "9999999999"])].map((b) => [b]),
      { prep: (x) => { const hs = held(x); if (hs.length) { x.merged ??= {}; for (const b of SAMPLE.slice(0, 1 + Math.floor(rand() * 4))) x.merged[b] = pick(hs); } }, tag: (r) => String(r.length) }),
    saleExchangeNote: q((s, [b, p]) => E.saleExchangeNote(s, parcels, H(s, b), p), (s) => held(s).flatMap((b) => prices(H(s, b)).map((p) => [b, p])),
      { prep: (x) => { prepSale(x); for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.3) h.deprTaken = h.costBasis * pick([0.3, 1.1]); }, tag: (r) => (r === null ? "null" : /defers nothing/.test(r) ? "floor" : "share") }),
    counterFrom: q((s, [a, p]) => E.counterFrom(a, p), () => [[1e6, 9e5], [9e5, 1e6], [1e6, 1e6], [NaN, 5e5], [5e5, NaN], [0, 0], [123456.7, 123456.6]]),
    groundLeaseQuote: q((s, [b, y, r]) => E.groundLeaseQuote(s, parcels, b, y, r), (s) => landBbls(s).flatMap((b) => [10, 30, 49, 50, 62.5, 75, 99].flatMap((y) => ["fixed", "cpi", "fmv", undefined].map((r) => [b, y, r]))),
      { prep: (x) => { prepHeld(x); for (const b of OTHER) if (rand() < 0.3 && parcels[b].class === "land") x.built[b] = { class: "retail", bldgArea: 5000, floors: 1, yearBuilt: 2026 }; }, tag: (r) => (r ? `${r.padOnly ? "pad" : "tower"} ${r.review}` : "null") }),
    // firm.ts, firmMind.ts, storyline.ts: the player's names, a kind of money's label, a firm's mind and its label
    firmShort: q((s) => E.firmShort(s), () => [[]], { prep: (x) => { if (rand() < 0.5) delete x.firm; } }),
    firmName: q((s) => E.firmName(s), () => [[]], { prep: (x) => { if (rand() < 0.5) delete x.firm; } }),
    capitalLabel: q((s, [c]) => E.capitalLabel(c), () => Object.keys(E.MIND_K.CAPITAL).map((c) => [c])),
    mindOf: q((s, [id]) => E.mindOf(s, s.rivals.find((r) => r.id === id)), (s) => rivalIds(s).map((id) => [id]),
      { prep: (x) => { for (const r of x.rivals ?? []) if (rand() < 0.5) delete r.mind; }, tag: (r, [id]) => "mind" }),
    labelOf: q((s, [id]) => E.labelOf(s, s.rivals.find((r) => r.id === id)), (s) => rivalIds(s).map((id) => [id]),
      { prep: (x) => { for (const r of x.rivals ?? []) if (rand() < 0.5) delete r.mind; } }),
    // demand.ts: a block's report, with a line funded inside its walk
    blockReport: q((s, [k]) => E.blockReport(s, parcels, k), (s) => [...new Set([...someBbls(s), ...sample.slice(0, 10)].map(blockOf).filter(Boolean)), "nowhere"].map((k) => [k]),
      { prep: (x) => {
        const model = E.demandModel(parcels);
        for (const b of sample.slice(0, 10)) {
          const k = parcels[b].block, g = model.blocks.get(k), v = rand();
          if (v < 0.3) (x.blockD ??= {})[k] = 30 * rand() - 15; else if (v < 0.5) { (x.blockA ??= {})[k] = 5 * rand(); x.blockD[k] = x.blockA[k] + 2; }
          if (rand() < 0.4) (x.blockJ ??= {})[k] = 4 * rand() - 2;
          if (g && rand() < 0.5) (x.lines ??= []).push({ id: `l${b}`, cx: g.cx + 200 * rand(), cy: g.cy - 150 * rand(), name: `Line ${b}`, annM: x.month - 3, openM: x.month + 20, pts: 4 + 4 * rand(), ...(rand() < 0.5 ? { kind: pick(["park", "bridge"]) } : {}), ...(rand() < 0.4 ? { sigma: 500 } : {}) });
        }
      }, copies: 2, tag: (r) => (r ? `${r.wants}${r.line ? " line" : ""}${r.balanced ? " balanced" : ""}` : "null") }),
    ordinal: q((s, [n]) => E.ordinal(n), () => [1, 2, 3, 4, 10, 11, 12, 13, 14, 21, 22, 23, 101, 111, 112, 113, 0, 1.5, -1, -11].map((n) => [n])),
    lookingFor: q((s, [u]) => E.lookingFor(s, u), () => USES.map((u) => [u])),
    // comps.ts: the sales market's year, buildings or one class
    salesYear: q((s, [k]) => E.salesYear(s, k), () => [[undefined], ...USES.map((k) => [k]), ["land"]],
      { prep: (x) => { const t = x.salesTape ?? []; const v = rand(); if (v < 0.2) x.salesTape = t.slice(0, 2); else if (v < 0.5) for (const c of t) { if (rand() < 0.3) c.m -= 13; if (rand() < 0.1) c.sf = 0; if (rand() < 0.2) c.d = 1; } if (rand() < 0.5) x.salesTapeFrom = x.month - 5; }, copies: 2 }),
    // dev.ts: the takeout's hedge, a teardown's cost
    takeoutHedgeCost: q((s, [p, k]) => E.takeoutHedgeCost(p, k), () => PLANS.flatMap((p) => ["float", "cap", "fixed"].map((k) => [p, k]))),
    takeoutHedgeRequired: q((s, [p]) => E.takeoutHedgeRequired(p), () => PLANS.map((p) => [p]), { tag: (r) => String(r) }),
    demolitionCost: q((s, [b]) => E.demolitionCost(rec(s, b), s), (s) => [...new Set([...someBbls(s), ...sample.slice(0, 6)])].map((b) => [b])),
    goalDef: q((s, [id]) => E.goalDef(id), () => [...GOALS.map((g) => [g]), ["nobody"]]),
    // holderLife.ts: the holders under pressure, the biggest books first
    holdersUnderPressure: q((s) => E.holdersUnderPressure(s, parcels), () => [[]], { prep: prepPressure, copies: 2, tag: (r) => (r.length ? [...new Set(r.flatMap((x) => x.why))].sort().join(",") : "none") }),
    // jobTrouble.ts: each job on the city's list
    jobTrouble: q((s, [i]) => E.jobTrouble(s, s.cityJobs[i]), (s) => (s.cityJobs ?? []).map((_, i) => [i]), { prep: prepJobs, copies: 3, tag: (r) => (r ? r.label : "null") }),
    // leasing.ts
    netEffectivePsf: q((s, [l, r, t, f, b]) => E.netEffectivePsf(l, r, t, f, b), (s) => letters(s).flatMap((l) => [[l, l.rentPsf, l.tiPsf], [l, l.rentPsf * 0.9, 0, 3, 2.5], [l, l.rentPsf, l.tiPsf * 1.2, undefined, 0], [{ ...l, openTiPsf: 40 }, l.rentPsf, 10]])),
    depositsHeld: q((s) => E.depositsHeld(s), () => [[]], { prep: (x) => { for (const h of Object.values(x.holdings ?? {})) for (const t of h.tenants) { const v = rand(); if (v < 0.3) delete t.deposit; else if (v < 0.6) t.deposit = 1e5 * rand(); } } }),
    blendExtendQuote: q((s, [b, i]) => E.blendExtendQuote(s, rec(s, b), H(s, b), i), (s) => held(s).flatMap((b) => [...H(s, b).tenants.slice(0, 6).map((_, i) => [b, i]), [b, -1], [b, 999], [b, 0.5]]),
      { prep: (x) => { prepHeld(x); for (const h of Object.values(x.holdings ?? {})) for (const t of h.tenants ?? []) if (rand() < 0.6) { t.endM = x.month + 6 + Math.floor(rand() * 72); const v = rand(); if (v < 0.3) t.rentPsf *= 1.3; else if (v < 0.5) t.rentPsf *= 0.75; else if (v < 0.6) t.rentPsf *= 1.1; } }, tag: (r) => (r ? (r.newRent === r.current ? "bargain" : "cut") : "null") }),
    leasableUses: q((s, [b]) => E.leasableUses(rec(s, b)), (s) => [...new Set([...someBbls(s), ...sample])].map((b) => [b]), { prep: prepMixes }),
    notReadySf: q((s, [b, m, u]) => E.notReadySf(H(s, b), m, u), (s) => held(s).flatMap((b) => [s.month, s.month + 3].flatMap((m) => [undefined, ...USES].map((u) => [b, m, u]))),
      { prep: (x) => { prepHeld(x); for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.7) h.makeReady = [...(h.makeReady ?? []), { sf: 2000 * rand(), readyM: x.month + 2, ...(rand() < 0.7 ? { use: USES[Math.floor(rand() * 4)] } : {}) }]; } }),
    autoLeaseRule: q((s, [b, w]) => E.autoLeaseRule(s, H(s, b), w ? rec(s, b) : undefined), (s) => held(s).flatMap((b) => [[b, true], [b, false]]),
      { prep: (x) => { prepDesk(x); for (const h of Object.values(x.holdings ?? {})) { const v = rand(); if (v < 0.3) h.autoCaps = { free: 2 * rand(), ti: 3 * rand(), mkt: rand() < 0.5, maxSf: pick([5000, 12345.6789, 1e6]) }; else if (v < 0.4) h.autoCaps = { mkt: false }; if (rand() < 0.3) h.darkMs = Math.floor(rand() * 24); } const u = rand(); if (u < 0.3) x.autoCaps = { free: 1, maxSf: 8000 }; else if (u < 0.6) { delete x.autoCaps; for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.7) delete h.autoCaps; } },
        tag: (r) => (r.startsWith("Signs any") ? "general" : `${/down to/.test(r) ? "falls" : "ask"}${/; (free rent|fit-out|never|only)/.test(r) ? " caps" : ""}`) }),
    renewalIntent: q((s, [b, i]) => E.renewalIntent(s, rec(s, b), H(s, b), H(s, b).tenants[i], parcels), (s) => held(s).flatMap((b) => H(s, b).tenants.slice(0, 5).map((_, i) => [b, i])),
      { prep: (x) => { prepHeld(x); for (const h of Object.values(x.holdings ?? {})) { if (rand() < 0.4) h.svcIdx = rand(); if (rand() < 0.4) h.condIdx = 0.2 + 0.7 * rand(); for (const t of h.tenants) { if (rand() < 0.3) t.credit = pick([0, 1, 2]); if (rand() < 0.3) { t.staff = pick([0.5, 1, 1.5]); t.staffSign = 1; } } } },
        refused: () => false, tag: (r) => `${r.why.length} why` }),
    unlettableRemainderSf: q((s, [b, u]) => E.unlettableRemainderSf(rec(s, b), H(s, b), u), (s) => held(s).flatMap((b) => [undefined, ...USES].map((u) => [b, u])), { prep: prepSliver, tag: (r) => (r > 0 ? "remainder" : "none") }),
    // mix.ts, proforma.ts, propmarket.ts
    mixName: q((s, [b]) => E.mixName(rec(s, b)), (s) => [...new Set([...someBbls(s), ...sample])].map((b) => [b]), { prep: prepMixes, tag: (r) => (/over ground-floor/.test(r) ? "over shops" : / · /.test(r) ? "split" : "one") }),
    // (mix): passed as its entries, in its key order (an object argument reaches Rust as a serde_json map, which sorts its keys)
    dominantOf: q((s, [m]) => E.dominantOf(Object.fromEntries(m)), () => [{ office: 0.6, retail: 0.4 }, { retail: 0.5, office: 0.5 }, {}, { multifamily: null, industrial: 0 }, { industrial: -1 }, { retail: 0.15, office: 0.45, multifamily: 0.4 }].map((m) => [Object.entries(m)])),
    capReadLine: q((s, [k]) => E.capReadLine(s.econ, k), () => USES.map((k) => [k]),
      { prep: (x) => { const c = x.econ.capRead ?? {}; for (const k of Object.keys(c)) { const v = rand(); if (v < 0.2) delete c[k]; else if (v < 0.4) c[k].win = 0; else if (v < 0.6) { delete c[k].debt; delete c[k].bidAsk; } else if (v < 0.7) c[k].trades = 1; } }, copies: 2, tag: (r) => (r === null ? "null" : /stale/.test(r) ? "stale" : "read") }),
    // rivals.ts, sim.ts
    marketAppetite: q((s) => E.marketAppetite(s), () => [[]], { prep: (x) => { const v = rand(); if (v < 0.25) delete x.dryHist; else if (v < 0.4) x.dryHist = [0, 0, 0]; else if (v < 0.6) x.dryHist = [...(x.dryHist ?? []), 0.3]; }, copies: 2 }),
    gradeOf: q((s, [b]) => E.gradeOf(s, rec(s, b)), (s) => [...new Set([...firmBbls(s), ...someBbls(s), ...sample.slice(0, 10)])].map((b) => [b]),
      { prep: (x) => { for (const r of x.rivals ?? []) { if (rand() < 0.15) r.failedM = x.month - 1; if (rand() < 0.3) delete r.cond; if (rand() < 0.3) r.condIdx = pick([0.6, 0.8, 0.95]); } }, tag: (r) => r }),
    firmOverheadMonthly: q((s) => E.firmOverheadMonthly(s, parcels), () => [[]], { prep: (x) => { if (rand() < 0.5) delete x.prevGav; }, copies: 2 }),
    // types.ts, value.ts
    planSpec: q((s, [v]) => E.planSpec(v), () => [[undefined], [0], [1]]),
    liveDemand: q((s, [d, k]) => E.liveDemand(s, d, k), (s) => sample.slice(0, 12).flatMap((b) => [[parcels[b].demandScore, parcels[b].block], [99, parcels[b].block], [1, parcels[b].block]]),
      { prep: (x) => { for (const b of sample.slice(0, 12)) { const k = parcels[b].block; const v = rand(); if (v < 0.3) (x.blockD ??= {})[k] = 30 * rand() - 15; else if (v < 0.5) { (x.blockA ??= {})[k] = 5 * rand(); x.blockD[k] = x.blockA[k]; } else if (v < 0.6) (x.blockA ??= {})[k] = 200; } } }),
    buildTier: q((s, [v]) => E.buildTier(v), () => [undefined, 0, 0.15, 0.3, 0.325, 0.5, 0.62, 0.625, 0.75, 0.85, 0.95, 1, NaN, -0].map((v) => [v])),
    proFormaNOIYr: q((s, [b, c, p]) => E.proFormaNOIYr(rec(s, b), s.econ, c, p), (s) => [...new Set([...someBbls(s), ...sample.slice(0, 6)])].flatMap((b) => [[b, "standard", 1e6], [b, H(s, b)?.condition ?? E.initialCondition(rec(s, b)), 2.5e7], [b, "worn", 0]])),
    asIfOwned: q((s, [b, p]) => E.asIfOwned(s, b, p, E.disclosureFor(s, b), rec(s, b)), (s) => [...new Set([...disclosed(s), ...apBbls(s)])].filter((b) => E.disclosureFor(s, b)).flatMap((b) => [[b, 1e6], [b, 3.3e7]]),
      { prep: (x) => { for (const l of x.listings) { const v = rand(); if (v < 0.2) delete l.cond; else if (v < 0.35) delete l.condIdx; } if (rand() < 0.3) (x.landmarks ??= {})[x.listings[0]?.bbl] = x.month; } }),
    contractNoiYr: q((s, [b, m]) => E.contractNoiYr(rec(s, b), s.econ, H(s, b), m), (s) => held(s).flatMap((b) => [[b, s.month], [b, s.month + 12]])),
  });
  // batch 5: value.ts's ask, flats, occupancy and income reads
  /** A deed's ask: the building's stance, one use's own, none; landmarked; the flats priced by the leasing office. */
  function prepAsk(x) {
    prepHeld(x);
    for (const h of Object.values(x.holdings ?? {})) {
      const v = rand();
      if (v < 0.25) delete h.stance; else h.stance = pick([-1, 1, 2, 0.375, -12.375, 0]);
      if (rand() < 0.4) h.stanceBy = { [pick(USES)]: pick([1, -0.5, 3]), ...(rand() < 0.5 ? { multifamily: -1 } : {}) }; else delete h.stanceBy;
      if (rand() < 0.2) h.landmarked = true;
      const f = rand();
      if (f < 0.5) { h.flatsPricing = "office"; if (h.flats && rand() < 0.8) h.flats.px = pick([0.08, -0.15, 0]); else if (h.flats) delete h.flats.px; } else if (f < 0.6) delete h.flatsPricing;
    }
  }
  /** The street's rolls gone (the model's read) and the lease-up running (a building months old). */
  function prepOcc(x) {
    prepMixes(x);
    const v = rand();
    if (v < 0.25) delete x.econ.streetRolls; else if (v < 0.5) delete x.econ.flatRolls;
    for (const b of SAMPLE) if (x.built[b] && rand() < 0.5) x.built[b].yearBuilt = 2026 + Math.floor((x.month ?? 0) / 12) - pick([0, 1, 3]);
  }
  /** Deliveries of each use: the same year twice, the same year and size twice (the bbl breaks the tie), older ones. */
  function prepNewer(x) {
    const ys = [2028, 2029, 2029, 2031, 2026, 1990];
    for (const b of SAMPLE) if (rand() < 0.6 && parcels[b].class !== "land") x.built[b] = { class: pick(USES.slice(0, 3)), bldgArea: pick([5e4, 5e4, 1.2e5, 3e5 * rand()]), floors: 6, yearBuilt: pick(ys) };
  }
  const recOf = (s, bs) => bs.filter((b) => rec(s, b));
  const anyBbls = (s) => recOf(s, [...new Set([...someBbls(s), ...SAMPLE])]);
  const sign = (r) => (r > 0 ? "+" : r < 0 ? "-" : "0");
  Object.assign(out, {
    // the stances an owner can save, undefined, and points past the floor; NaN and Infinity cannot be one (JSON)
    askPctOfStance: q((s, [v]) => E.askPctOfStance(v), (s) => [[undefined], [null], [0], [1], [-1], [2.5], [0.0625], [-12.4], [1e3], [-1.3125], [0.3125], [-0.3125],
      ...Object.values(s.holdings).map((h) => [h.stance])], { prep: prepAsk, tag: (r) => sign(r) }),
    // whole points, halves (Math.round's), the floor and past it, non-finite (0)
    askStanceOfPct: q((s, [v]) => E.askStanceOfPct(v), () => [[3], [-99], [-150], [2.5], [-2.5], [-0.5], [0.5], [0], [NaN], [Infinity], [-Infinity], [1e6], [null], [-98.6]],
      { prep: null, tag: (r, [v]) => (!Number.isFinite(v) ? "non-finite" : v <= -99 ? "floor" : sign(r)) }),
    stanceOf: q((s, [b, u]) => E.stanceOf(H(s, b), u), (s) => held(s).flatMap((b) => [[b], ...USES.map((u) => [b, u])]), { prep: prepAsk, tag: (r) => sign(r) }),
    flatsAskPsf: q((s, [b]) => E.flatsAskPsf(rec(s, b), s.econ, H(s, b)), (s) => held(s).map((b) => [b]), { prep: prepAsk, copies: 2 }),
    flatsMarkPsf: q((s, [b]) => E.flatsMarkPsf(rec(s, b), s.econ, H(s, b)), (s) => held(s).map((b) => [b]), { prep: prepAsk }),
    managedRentPsfYr: q((s, [b, u]) => E.managedRentPsfYr(rec(s, b), s.econ, H(s, b), u), (s) => held(s).flatMap((b) => [[b], ...usesOf(s, b).map((u) => [b, u])]), { prep: prepAsk, tag: (r, [b, u]) => (u ? "a use" : "the blend") }),
    heldOccupancy: q((s, [b]) => E.heldOccupancy(rec(s, b), s.econ, H(s, b)), (s) => held(s).map((b) => [b]), { prep: prepSliver, copies: 2, tag: (r) => (r >= 1 ? "full" : r > 0 ? "part" : "0") }),
    // a gut running and done, a leased fee, the clock before and after
    holdingNOIYr: q((s, [b, m]) => E.holdingNOIYr(rec(s, b), s.econ, H(s, b), m), (s) => held(s).flatMap((b) => [[b, s.month], [b, s.month + 7], [b, s.month - 2]]),
      { prep: (x) => { prepHeld(x); for (const h of Object.values(x.holdings)) { const v = rand(); if (v < 0.25) { h.renovatingUntilM = x.month + 4; if (rand() < 0.5) h.groundRentOut = { holder: "Ashport Trust", rentYr: 1e5 * rand(), stepPct: 2, startM: x.month - 24, endM: x.month + 900, lastStepM: x.month - 24, price: 1e6 }; } } }, copies: 2, tag: (r) => sign(r) }),
    // each use at its own rent, at the effective, none, below zero and above; the class's vacancy and cap missing
    netEquivalentRent: q((s, [k, r]) => E.netEquivalentRent(s.econ, k, r), (s) => USES.flatMap((k) => [[k], [k, s.econ.effRentIdx?.[k]], [k, 0], [k, -5], [k, 40], [k, 2.5]]),
      { prep: (x) => { for (const k of USES) { if (rand() < 0.3) delete x.econ.cityVac[k]; if (rand() < 0.3) delete x.econ.capRate[k]; if (rand() < 0.2) x.econ.capRate[k] = 1; } }, copies: 2, tag: (r) => sign(r) }),
    occupancy: q((s, [b]) => E.occupancy(rec(s, b), s.econ), (s) => anyBbls(s).map((b) => [b]), { prep: prepOcc, copies: 2, tag: (r) => (r > 0 ? "let" : "0") }),
    useOccupancy: q((s, [b, u, st]) => E.useOccupancy(rec(s, b), s.econ, u, st), (s) => anyBbls(s).flatMap((b) => usesOf(s, b).flatMap((u) => [[b, u], [b, u, true], [b, u, false]])), { prep: prepOcc, copies: 2, tag: (r, [b, u, st]) => (st ? "stabilised" : "as is") }),
    ownedMonthlyNoi: q((s, [b]) => E.ownedMonthlyNoi(s, parcels, H(s, b)), (s) => held(s).map((b) => [b]),
      { prep: (x) => { prepHeld(x); for (const h of Object.values(x.holdings)) { if (rand() < 0.2) h.renovatingUntilM = x.month + 4; if (h.groundLeased && rand() < 0.6) (x.groundLeases ??= {})[h.bbl] = { bbl: h.bbl, startM: x.month - 12, endM: x.month + 1200, stepPct: 2, stepEveryM: 60, lastStepM: x.month - 12, tenant: "Pell Street Holdings", ...(x.groundLeases?.[h.bbl] ?? {}), rentYr: pick([0, 2.5e5, -10]) }; } }, copies: 2, tag: (r) => sign(r) }),
    streetLetShare: q((s, [b, u]) => E.streetLetShare(rec(s, b), s.econ, u), (s) => anyBbls(s).flatMap((b) => USES.map((u) => [b, u])), { prep: prepOcc, tag: (r) => (r === undefined ? "none" : r >= 1 ? "full" : "share") }),
    // the city's own buildings and the deliveries, since years before and after, each limit
    newerStock: q((s, [b, y, l]) => E.newerStock(s, parcels, rec(s, b), y, l), (s) => recOf(s, [...new Set([...someBbls(s), ...SAMPLE.slice(0, 12), ...Object.keys(s.built ?? {}).slice(0, 6)])])
      .flatMap((b) => [[b, 1900], [b, 2028], [b, 2030, 1], [b, 0, 0], [b, 1900, 10], [b, 1900, -1], [b, 1900, 2.5]]), { prep: prepNewer, tag: (r) => (r.n > r.latest.length ? "more" : r.n ? "all" : "none") }),
  });
  // batch 6: value.ts's disclosure, tax, income and lot reads
  /** Listings with their paper and without, open conversations (refused, with a roll, an occupancy alone, nothing sent). */
  function prepDisclose(x) {
    const lis = x.listings ?? [], ap = (x.approaches ??= {});
    for (const l of lis) { const v = rand(); if (v < 0.2) { delete l.roll; delete l.occ; } else if (v < 0.35) delete l.roll; else if (v < 0.5) delete l.occ; }
    const paper = lis.find((l) => l.roll) ?? {};
    const bs = [...lis.slice(0, 4).map((l) => l.bbl), ...OTHER, ...SAMPLE.slice(0, 4)];
    for (const b of bs) {
      if (rand() < 0.3) continue;
      const a = { q: x.month - 1, refused: rand() < 0.3 };
      const v = rand();
      if (v < 0.4 && paper.roll) a.roll = paper.roll.slice(0, 1 + Math.floor(rand() * 3));
      if (v > 0.25 && v < 0.75) a.occ = pick([0, 0.6, 1]);
      if (rand() < 0.6) a.cond = pick(["good", "standard", "worn"]);
      if (rand() < 0.5) a.condIdx = 0.2 + 0.7 * rand();
      if (rand() < 0.4) a.resRentPsf = 30 + 30 * rand();
      ap[b] = a;
    }
  }
  /** A deed's roll value gone (the cost basis), an abatement running, ended and none; the council's levy and the month missing. */
  function prepTax(x) {
    prepHeld(x);
    const m = x.econ.m ?? 0;
    for (const h of Object.values(x.holdings ?? {})) {
      if (rand() < 0.3) delete h.assessed;
      const v = rand();
      if (v < 0.5) h.taxAbate = { pct: pick([0.5, 1, 0, 0.25]), untilM: m + pick([-1, 0, 1, 24]) }; else if (v < 0.7) delete h.taxAbate;
    }
    if (rand() < 0.3) x.econ.taxMult = pick([1.1, 0.9]); else if (rand() < 0.3) delete x.econ.taxMult;
    if (rand() < 0.2) delete x.econ.m;
  }
  /** Ground broken on the deeds and the sample: a firm's job started, one not started yet, the player's own; the car park's rent and fill gone. */
  function prepSite(x) {
    prepHeld(x);
    // a lot or two of the player's (a deed's copy on bare land), for the lot's and the site's statements
    const h0 = Object.values(x.holdings ?? {})[0];
    if (h0) for (const b of [OTHER[0], ...SAMPLE.filter((b) => parcels[b].class === "land").slice(0, 2)]) if (b && !x.holdings[b] && rand() < 0.7) x.holdings[b] = { ...JSON.parse(JSON.stringify(h0)), bbl: b, tenants: [], groundLeased: undefined };
    const jobs = (x.cityJobs ??= []);
    for (const b of [...held(x), ...SAMPLE.slice(0, 8), ...OTHER]) {
      const v = rand();
      if (v < 0.25) jobs.push({ bbl: b, use: "office", sf: 5e4, floors: 6, startM: x.month - Math.floor(rand() * 6), deliverM: x.month + 20 });
      else if (v < 0.4) jobs.push({ bbl: b, use: "office", sf: 5e4, floors: 6, startM: x.month + pick([1, 3]), deliverM: x.month + 30 });
      else if (v < 0.45) { jobs.push({ bbl: b, use: "retail", sf: 1e4, floors: 2, startM: x.month + 2, deliverM: x.month + 20 }, { bbl: b, use: "office", sf: 5e4, floors: 6, startM: x.month, deliverM: x.month + 20 }); }
    }
    for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.2) h.renovatingUntilM = x.month + pick([-1, 4]);
    for (const h of Object.values(x.holdings ?? {})) if (h.groundLeased && rand() < 0.6) (x.groundLeases ??= {})[h.bbl] = { bbl: h.bbl, startM: x.month - 12, endM: x.month + 1200, stepPct: 2, stepEveryM: 60, lastStepM: x.month - 12, tenant: "Pell Street Holdings", ...(x.groundLeases?.[h.bbl] ?? {}), rentYr: pick([0, 2.5e5, -10]) };
    if (rand() < 0.2) delete x.econ.effRentIdx?.office;
    if (rand() < 0.2) delete x.econ.cityVac?.office;
  }
  let noiBranch = "";
  const lots = (s) => recOf(s, [...new Set([...held(s), ...SAMPLE.filter((b) => parcels[b].class === "land").slice(0, 8), ...SAMPLE.slice(0, 4), ...OTHER])]);
  const siteBbls = (s) => [...new Set([...held(s), ...Object.keys(s.developments ?? {}), ...(s.cityJobs ?? []).slice(-12).map((j) => j.bbl), ...SAMPLE.slice(0, 8), ...OTHER])];
  const grades = (s, b) => { const h = H(s, b); return [...(h ? [[b, h.condition, h.condIdx], [b, h.condition]] : [[b, E.initialCondition(rec(s, b))]]), [b, pick(["good", "standard"])], [b, pick(["worn", "obsolete"]), pick([0.05, 0.3, 0.6])]]; };
  Object.assign(out, {
    // a listing's paper, a conversation's (open and refused), nothing sent, a bbl nobody lists
    disclosureFor: q((s, [b]) => E.disclosureFor(s, b), (s) => [...new Set([...s.listings.slice(0, 10).map((l) => l.bbl), ...Object.keys(s.approaches ?? {}), ...OTHER, ...held(s)])].map((b) => [b]),
      { prep: prepDisclose, copies: 2, tag: (r) => (!r ? "null" : r.roll ? "roll" : "occ") }),
    // the deed's own roll value, the appeal's ({ ...h, assessed }), none on a lot
    grossTaxYr: q((s, [b, a]) => E.grossTaxYr(rec(s, b), a === undefined ? H(s, b) : { ...H(s, b), assessed: a }, s.econ), (s) => held(s).flatMap((b) => [[b], [b, 0.8 * H(s, b).costBasis], [b, 0]]),
      { prep: prepTax, copies: 2, tag: (r) => (r ? "bill" : "0") }),
    incomeValueAsIs: q((s, [b, c, i]) => E.incomeValueAsIs(rec(s, b), s.econ, c, i), (s) => anyBbls(s).flatMap((b) => grades(s, b)), { prep: prepOcc, copies: 2, tag: (r) => sign(r) }),
    lotStatementYr: q((s, [b, site]) => E.lotStatementYr(rec(s, b), s.econ, site), (s) => lots(s).flatMap((b) => [[b], [b, true], [b, false]]),
      { prep: prepSite, copies: 2, tag: (r, [b, site]) => `${site ? "site" : "lot"} park ${r.park > 0 ? "+" : "0"} noi ${sign(r.noi)}` }),
    noiLines: q((s, [b, c, st, i]) => E.noiLines(rec(s, b), s.econ, c, st, i), (s) => anyBbls(s).flatMap((b) => grades(s, b).map(([, c, i]) => [b, c, pick([false, true, undefined]), i])),
      { prep: prepOcc, copies: 2, tag: (r) => (r.rentable > 0 ? `noi ${sign(r.noi)}` : "no feet") }),
    ownedHoldingNoiYrFromRec: q((s, [b]) => {
      const r = rec(s, b), h = H(s, b), lot = r.class === "land" || !r.bldgArea;
      noiBranch = h.groundLeased ? "leased fee" : lot && !(h.renovatingUntilM !== undefined && s.month < h.renovatingUntilM) ? (E.siteAtWork(s, b) ? "site" : "lot") : "building";
      return E.ownedHoldingNoiYrFromRec(s, r, h);
    }, (s) => held(s).filter((b) => rec(s, b)).map((b) => [b]), { prep: prepSite, copies: 3, tag: (r) => `${noiBranch} ${sign(r)}` }),
    siteAtWork: q((s, [b]) => E.siteAtWork(s, b), (s) => siteBbls(s).map((b) => [b]), { prep: prepSite, copies: 2, tag: (r) => String(r) }),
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

export default {
  // ---- READ-ONLY QUERIES (engine-rs actions/queries.rs): the interface's calls, a parcel record passed as its
  // bbl (resolveRec, as the interface resolves it) and a holding as its bbl. `noWhy`: the TS result has no `why`,
  // so there is no refused side to reach.
  ...QUERIES(),
};
