// THE PLAYER'S ACTIONS IN RUST, your book sold whole (portfolio.ts, portfoliosale.ts; engine-rs actions/portfolio.rs):
// this module's entries in test/rs-action.mjs's ACTIONS, with their states' preps.
import { bbls, E, held, parcels, pick, rand } from "./common.mjs";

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
const streetIds = (s) => [...(s.portfolios ?? []).map((p) => p.id), "pf-none"];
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
// the desks' reads (actions/portfolio.rs): the card, the desk and the street book's underwriting
Object.assign(BOOK_ACTIONS, {
  onFundBook: { read: true, noWhy: true, ts: (s, a) => E.onFundBook(s, ...a), cases: (s) => [...held(s), "0-not-yours"].map((b) => [b]), prep: (x) => prepBook(x, 0.3) },
  portfolioQuote: {
    // its `why` lists what keeps a deed out of the book: a quote with no deed in it is the refusal
    read: true, refused: (r) => !r.count,
    // `capAtAsk` is a function: the screen calls it with the ask it shows, which the Rust arm takes as a second argument
    ts: (s, [b, ask]) => { const { capAtAsk, ...q } = E.portfolioQuote(s, parcels, b); return ask === undefined ? q : { ...q, capAtAsk: capAtAsk(ask) }; },
    cases: (s) => bookCases(s, [undefined, 0, 5e6, 2e7, 6e7]).map(([b, a]) => (a === undefined ? [b] : [b, a])),
    prep: (x) => { prepBook(x, 0.15); for (const r of (x.rivals ?? []).slice(0, 12)) if (rand() < 0.5) r.cash += 8e7; },
  },
  portfolioSettlement: {
    read: true, noWhy: true, ts: (s, a) => E.portfolioSettlement(s, parcels, ...a),
    cases: (s) => bookCases(s, [0, 5e6, 2e7, 6e7, 1.5e8]), prep: (x) => prepBook(x, 0.3),
  },
  streetBookStats: { read: true, noWhy: true, ts: (s, a) => E.streetBookStats(s, parcels, ...a), cases: (s) => (s.portfolios ?? []).map((p) => [p]), prep: prepStreetBooks },
});
export default BOOK_ACTIONS;
