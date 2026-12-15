// THE PLAYER'S ACTIONS IN RUST, your sale book (actions.ts; engine-rs actions/sell.rs): this module's entries in
// test/rs-action.mjs's ACTIONS, with their states' preps.
import { E, bbls, held, parcels, pick, rand, rec, reviver } from "./common.mjs";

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
    // an offer taken: from a firm flush or broke, with room to deal or not, signed, re-traded, lapsed, or none
    acceptSaleOffer: { ts: (s, args) => E.acceptSaleOffer(s, parcels, ...args),
      cases: (s) => some([...held(s).filter((b) => s.holdings[b].sale?.offer), held(s)[0] ?? "9999999999", "9999999999"].map((b) => [b]), 6, 3),
      prep: (x) => {
        salePrep(x);
        const m = x.month, byId = Object.fromEntries((x.rivals ?? []).map((r) => [r.id, r]));
        const hs = Object.values(x.holdings).filter((h) => h.sale?.offer);
        hs.forEach((h, i) => {
          const o = h.sale.offer, u = rand();
          if (u < 0.15) o.expiresM = m - 1;
          // a package's close (its buyer booked once for the book), or a buyer gone from the street
          else if (u < 0.3) o.pkg = true;
          else if (u < 0.4) { o.firmId = "gone"; o.from = "Nobody & Co."; }
          // its buyer able to close: flush, a clear year, room on its team; bound by a signed contract or not
          else if (o.firmId && byId[o.firmId] && rand() < 0.7) {
            const r = byId[o.firmId]; r.cash = 1e9; r.deals = []; delete r.stressMs; delete r.failedM;
            if (r.team) { r.team.N = Math.max(r.team.N, 24); r.team.slots = Math.max(r.team.slots, 8); }
            if (rand() < 0.3) o.contract = true;
          }
          // a short sale: the price under a non-recourse loan already in workout, whose lender takes it over a foreclosure
          if (h.loan && rand() < 0.3) {
            // (at about what the deed is worth: under it, the lender's foreclosure recovers more than the sale pays)
            o.price = Math.round(o.price * (1.2 + 0.4 * rand())); h.loan.balance = Math.round(o.price * 1.3); h.loan.recourse = false; delete h.mezz;
            x.workouts = { ...(x.workouts ?? {}), [h.bbl]: { bbl: h.bbl, lender: "First Harbor Bank", startM: m - 2, stage: "notice", cause: "covenant", cure: 1e5, decideM: m + 4, asks: 0, missedMs: 0 } };
          }
          if (i === 0 && rand() < 0.3) x.facility = { bbls: [h.bbl, ...(hs[1] ? [hs[1].bbl] : [])], balance: rand() < 0.5 ? 1e6 : 5e7, drawn: 1e6, ratePct: 6, lender: "First Harbor Bank", productId: "harbor", originM: m - 10, maturityM: m + 40, ioUntilM: m, amortYears: 30, monthlyPmt: 6e3, minDSCR: 1.2, maxLTV: 0.7, recourse: true };
          if (i === 1 && rand() < 0.3) { h.fundOwned = true; x.fund = { raisedM: m - 20, size: 5e7, uncalled: 1e7, cash: 2e6, called: 2e7, distributed: 0, promotePaid: 0, prefAccrued: 0, investEndM: m + 30, lifeEndM: m + 90, pref: 8, promote: 20, gpCommit: 0.02 }; }
          if (i === 2 && rand() < 0.3) (x.groundLeases ??= {})[h.bbl] = { bbl: h.bbl, startM: m - 100, endM: m + 900, rentYr: 3e5, stepPct: 12, stepEveryM: 120, lastStepM: m - 20, tenant: "a grocery chain", use: "retail", sf: 2e4, floors: 2 };
          if (rand() < 0.15) x.workouts = { ...(x.workouts ?? {}), [h.bbl]: { bbl: h.bbl, lender: "First Harbor Bank", startM: m - 2, stage: "notice", cause: "covenant", cure: 1e5, decideM: m + 4, asks: 0, missedMs: 0 } };
        });
        if (rand() < 0.3) x.exits = Array.from({ length: 201 }, (_, i) => ({ bbl: `x${i}`, address: "Gone", boughtM: 0, soldM: 1, price: 1e6, basis: 1e6, gain: 0 }));
      } },
    acceptBid: a("acceptBid", (s) => [...withBids(s), "9999999999"].flatMap((b) => {
      const bids = s.holdings[b]?.sale?.bids ?? [];
      return [...bids.map((_, i) => [b, i]), ...bids.slice(0, 1).map((bd) => [b, 3, bd.name]), [b, 0, "Nobody"], [b, 7]];
    })),
  };
}

export default SALES();
