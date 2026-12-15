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
  return out;
}

/**
 * YOUR SALE BOOK (engine-rs actions/sell.rs): its settings (standing instructions, the ask, the leasing exclusive)
 * and its negotiation (your counter to an offer or to one bidder, best and final, a bid taken). The months' player
 * holds a few let buildings; SALE_PREP gives it more, puts some on the market (marketed or quiet), with an offer
 * from a firm or a bid list from living firms (dropped, countered, called this month, after a best and final),
 * and leaves the firms flush or broke, with room to deal or not.
 */
let BUILT, FLATS;
const OWN_ODD = "0-split-since"; // a deed on sale the parcel table does not know (a lot split since)
const onSale = (s) => held(s).filter((b) => s.holdings[b].sale);
function salePrep(x) {
  BUILT ??= bbls.filter((b) => parcels[b].class !== "land" && parcels[b].bldgArea > 0);
  FLATS ??= BUILT.filter((b) => !E.isCommercial(parcels[b]));
  const owned = new Set((x.rivals ?? []).flatMap((r) => r.bbls));
  for (let i = 0; i < 6; i++) {
    // a block of flats now and then (no commercial space for a leasing broker)
    const b = pick(i === 0 && FLATS.length ? FLATS : BUILT);
    if (owned.has(b) || x.holdings[b]) continue;
    x.holdings[b] = { bbl: b, boughtM: x.month - 12, costBasis: 2e6 + Math.round(2e7 * rand()), loan: null, condition: "standard", tenants: [], cfHistory: [] };
  }
  const m = x.month, live = (x.rivals ?? []).filter((r) => r.failedM === undefined);
  // the offers and bids are priced off what the building appraises at (a firm's plan for it is worth about that,
  // so some can close at your counter), the cost basis where it does not appraise
  const sv = JSON.parse(JSON.stringify(x), reviver);
  const worth = (b) => { try { const a = E.marketAppraisal(sv, rec(sv, b), b, sv.holdings[b].condition, parcels); return a > 0 ? a : 0; } catch { return 0; } };
  for (const h of Object.values(x.holdings)) {
    const v = worth(h.bbl) || h.costBasis || 3e6, u = rand();
    if (rand() < 0.3) h.broker = true;
    if (rand() < 0.1) h.groundLeased = true;
    if (u < 0.15) h.sale = { ask: 1e6 + Math.round(9e6 * rand()), listedM: m - 2, mode: rand() < 0.5 ? "marketed" : "quiet" };
    else if (u < 0.45 && live.length) {
      h.sale = { ask: Math.round(v * 1.1), listedM: m - 4, mode: "marketed", ...(rand() < 0.3 ? { round: 1 } : {}), ...(rand() < 0.3 ? { callM: m - 1 } : {}) };
      h.sale.bids = Array.from({ length: 1 + Math.floor(rand() * 4) }, () => {
        const r = pick(live);
        return { name: r.name, ...(rand() < 0.9 ? { firmId: r.id } : {}), price: Math.round(v * (0.7 + (rand() < 0.3 ? 1.5 : 0.4) * rand())), credibility: 0.7, note: "x",
          ...(rand() < 0.15 ? { dropped: true } : {}), ...(rand() < 0.15 ? { counterM: m } : {}), ...(rand() < 0.5 ? { max: Math.round(v * (0.8 + 0.5 * rand())) } : {}),
          ...(rand() < 0.3 ? { open: Math.round(v * 0.6), atM: m - (rand() < 0.4 ? 40 : 3) } : {}), ...(rand() < 0.2 ? { countered: true } : {}) };
      });
    } else if (u < 0.8 && live.length) {
      const r = pick(live);
      h.sale = { ask: Math.round(v * 1.1), listedM: m - Math.floor(rand() * 8), mode: rand() < 0.7 ? "marketed" : "quiet", ...(rand() < 0.15 ? { unsolicited: true } : {}) };
      h.sale.offer = { price: Math.round(v * (0.6 + 0.5 * rand())), expiresM: m + 1, from: r.name, ...(rand() < 0.9 ? { firmId: r.id } : {}),
        ...(rand() < 0.4 ? { open: Math.round(v * 0.55), atM: m - (rand() < 0.4 ? 40 : 3) } : {}), ...(rand() < 0.1 ? { countered: true } : {}), ...(rand() < 0.1 ? { contract: true } : {}),
        ...(rand() < 0.1 ? { retrade: "their committee would not approve the number" } : {}), ...(rand() < 0.1 ? { counterM: m } : {}), ...(rand() < 0.1 ? { held: true } : {}),
        ...(rand() < 0.2 ? { asm: Math.round(v * (0.9 + 0.5 * rand())) } : {}), ...(rand() < 0.3 ? { rivals: 2 } : {}) };
    }
    if (h.sale && rand() < 0.3) h.sale.instructions = { acceptAtOrAbove: 4e6 };
  }
  // firms with room to deal: a clear year (rivals.ts dealLog), a wider team; flush or broke
  for (const r of live) {
    // flush, broke, or a purse that funds some deals and not others (its walk-away then the cheque, not the plan)
    const c = rand(); if (c < 0.35) r.cash = 1e9; else if (c < 0.45) r.cash = 1e4; else if (c < 0.6) r.cash = 1e6 * (0.5 + 5 * rand());
    if (rand() < 0.7) { r.deals = []; delete r.stressMs; if (r.team) { r.team.N = Math.max(r.team.N, 24); r.team.slots = Math.max(r.team.slots, 8); } }
  }
  if (rand() < 0.3 && live.length) {
    const r = pick(live);
    x.holdings[OWN_ODD] = { bbl: OWN_ODD, boughtM: m - 12, costBasis: 3e6, loan: null, condition: "standard", tenants: [], cfHistory: [],
      sale: { ask: 4e6, listedM: m - 1, offer: { price: 3e6, expiresM: m + 1, from: r.name, firmId: r.id }, bids: [{ name: r.name, firmId: r.id, price: 3e6, credibility: 0.7, note: "x" }] } };
  }
}
const withBids = (s) => held(s).filter((b) => s.holdings[b].sale?.bids?.length);
/** A few of the argument lists (each case parses the whole state twice): `n` drawn, the first `keep` always kept. */
const some = (xs, n = 6, keep = 0) => { const out = xs.slice(0, keep), rest = xs.slice(keep); while (out.length < n && rest.length) out.push(rest.splice(Math.floor(rand() * rest.length), 1)[0]); return out; };
function SALES() {
  const a = (name, cases, n = 6) => ({ ts: (s, args) => E[name](s, parcels, ...args), cases: (s) => some(cases(s), n), prep: salePrep });
  return {
    // a deed listed quietly or with a broker (a campaign withdrawn lately), with instructions or ill-formed ones; a
    // deed under renovation or construction, in an assemblage or a portfolio sale, not held, not in the table
    listForSale: { ts: (s, args) => E.listForSale(s, parcels, ...args),
      prep: (x) => {
        salePrep(x);
        for (const [i, b] of held(x).entries()) {
          const h = x.holdings[b], u = rand();
          if (u < 0.1) h.renovatingUntilM = x.month + 2; else if (u < 0.15) h.renovatingUntilM = x.month;
          else if (u < 0.3) h.lastCampaignM = x.month - Math.floor(rand() * 5);
          // a job of its own on the deed (a record shaped as test/build-studio.mjs builds one)
          if (i === 0 && rand() < 0.3) x.developments[b] = { bbl: b, use: "office", mix: { office: 1 }, sf: 6e4, floors: 6, costTotal: 1e7, hardCost: 8e6, contract: "gmp",
            contingency: 5e5, contingencyUsed: 0, commitment: 6e6, drawn: 1e6, loanBalance: 1e6, interestReserve: 4e5, reserveUsed: 0, equityBudget: 4e6, equitySpent: 4e6,
            ratePct: 7, startM: x.month - 4, deliverM: x.month + 16, baseMonths: 20, events: 0 };
          if (i === 1 && rand() < 0.3) x.merged = { ...(x.merged ?? {}), [b]: held(x)[2] ?? b };
        }
        const hs = held(x);
        if (hs.length > 3 && rand() < 0.4) x.portfolioSale = { bbls: [hs[3], hs[4] ?? hs[3]], ask: 1e7, listedM: x.month - 1, sumOfParts: 1e7, bids: rand() < 0.5 ? [{ name: "Cobalt Partners", price: 9e6, expiresM: x.month + 1 }] : [], ...(rand() < 0.5 ? { unsolicited: true } : {}) };
      },
      cases: (s) => some([...held(s), "9999999999"].flatMap((b) => [[b, 5e6], [b, 5e6 + 0.4, "marketed"], [b, 5e6, "quiet", { acceptAtOrAbove: 6e6 }], [b, 5e6, "marketed", { declineBelow: 4e6, acceptAtOrAbove: 3e6 }],
        [b, 5e6, "marketed", {}], [b, -1], [b, null, "marketed"], [b, 5e6, "quiet", { acceptAtOrAbove: null }]]), 8) },
    setSaleInstructions: { ts: (s, args) => E.setSaleInstructions(s, ...args), prep: salePrep,
      cases: (s) => some( [...onSale(s), "9999999999"].flatMap((b) => [null, {}, { acceptAtOrAbove: 3e6 }, { declineBelow: 1.5e6 }, { acceptAtOrAbove: 3e6, declineBelow: 1.5e6 },
        { acceptAtOrAbove: 1e6, declineBelow: 2e6 }, { acceptAtOrAbove: -5 }, { declineBelow: 0 }, { acceptAtOrAbove: null }, { declineBelow: null }, { acceptAtOrAbove: 2.4e6 + 0.4 }].map((i) => [b, i]))) },
    repriceListing: a("repriceListing", (s) => [...onSale(s), "9999999999"].flatMap((b) => { const ask = s.holdings[b]?.sale?.ask ?? 5e6; return [ask * 0.8, ask * 1.2, ask, -1, 0, null, ask + 0.4].map((p) => [b, p]); })),
    setBroker: a("setBroker", (s) => [...held(s), "9999999999"].flatMap((b) => [[b, true], [b, false]])),
    setBrokerAll: a("setBrokerAll", () => [[true], [false]]),
    counterSale: a("counterSale", (s) => [...held(s).filter((b) => s.holdings[b].sale?.offer), held(s)[0] ?? "9999999999", "9999999999"].flatMap((b) => {
      const o = s.holdings[b]?.sale?.offer, px = o?.price ?? 2e6;
      // an assembler's limit is its number for the block (offer.asm): your counter at it, one tick under its limit,
      // is the one a firm past its horizon answers with its final number
      if (o?.asm > px) return [[b, o.asm], [b, o.asm - 1]];
      return [px * 1.001, px * 1.01, px * 1.03, px * 1.15, px * 1.4, px * 3, px, px * 0.9, null, -5].map((p) => [b, p]);
    }), 10),
    counterBid: a("counterBid", (s) => [...withBids(s), "9999999999"].flatMap((b) => {
      const bids = s.holdings[b]?.sale?.bids ?? [];
      return [...bids.flatMap((bd, i) => [1.001, 1.01, 1.03, 1.15, 1.4, 3, 1, null].map((k) => [b, i, k === null ? null : bd.price * k])), [b, 7, 2e6]];
    }), 10),
    bestAndFinal: a("bestAndFinal", (s) => [...withBids(s), held(s)[0] ?? "9999999999", "9999999999"].map((b) => [b])),
    acceptBid: a("acceptBid", (s) => [...withBids(s), "9999999999"].flatMap((b) => {
      const bids = s.holdings[b]?.sale?.bids ?? [];
      return [...bids.map((_, i) => [b, i]), ...bids.slice(0, 1).map((bd) => [b, 3, bd.name]), [b, 0, "Nobody"], [b, 7]];
    })),
  };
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
  // ---- YOUR SALE BOOK (engine-rs actions/sell.rs)
  ...SALES(),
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
