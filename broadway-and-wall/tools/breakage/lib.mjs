// Shared parts of the breakage hunt (FINDINGS_BREAKAGES.md): a random player, and what is checked after every move.
// Test script only. It calls the engine through test/rs-engine.mjs with the arguments the page's store sends.
import { dangling, stuck, numbers } from "../../test/long-game-checks.mjs";
import { audit } from "../../test/month-audit.mjs";

export function rng(seed) { let a = seed >>> 0; const f = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; f.get = () => a; f.set = (x) => { a = x; }; return f; }

const IN = ["noi", "sold", "interest", "borrowed", "lpCalled", "fees"], OUT = ["debtSvc", "leasing", "capex", "dev", "taxes", "bought", "ga", "lpDistributed"];
export function cashSide(g) {
  let booked = 0, dep = 0; const by = {};
  for (const y of g.books ?? []) { for (const k of IN) { booked += y[k] ?? 0; by[k] = (by[k] ?? 0) + (y[k] ?? 0); } for (const k of OUT) { booked -= y[k] ?? 0; by[k] = (by[k] ?? 0) - (y[k] ?? 0); } }
  for (const h of Object.values(g.holdings)) for (const t of h.tenants) dep += t.deposit ?? 0;
  return { cash: g.cash + (g.fund?.cash ?? 0), booked, loc: g.loc?.balance ?? 0, dep, by };
}
export function gap(a, b) { return b.cash - a.cash - (b.booked - a.booked) - (b.loc - a.loc) - (b.dep - a.dep); }
export function split(a, b) { const o = { cash: Math.round(b.cash - a.cash), loc: Math.round(b.loc - a.loc), dep: Math.round(b.dep - a.dep) }; for (const k of [...IN, ...OUT]) { const d = Math.round((b.by[k] ?? 0) - (a.by[k] ?? 0)); if (d) o[k] = d; } return o; }

const HOSTILE = [0, -1, -1e6, 1e15, 1e300, 0.5, 0.0001, 1234.5678, NaN, Infinity, -Infinity, null, undefined, "abc", "1000000", "", 9007199254740993];
/** Every move the page can send, as [name, args after (state, parcels)] with `P` where the parcels go. */
let sayer = () => {}; export const onSwallowed = (f) => { sayer = f; };
const say = (what, e, g) => sayer(what, e, g);
export function makePlayer(E, P, A, r, { hostile = 0 } = {}) {
  const pick = (a) => a[Math.floor(r() * a.length)];
  const some = (a, n) => { const c = [...a], o = []; while (c.length && o.length < n) o.push(c.splice(Math.floor(r() * c.length), 1)[0]); return o; };
  const bbls = Object.keys(P);
  let focus = null;
  const own = (g) => Object.keys(g.holdings);
  const mine = (g) => { const o = own(g); if (!o.length) return null; if (focus && g.holdings[focus] && r() < 0.6) return focus; return (focus = pick(o)); };
  const N = (v) => hostile && r() < hostile ? pick(HOSTILE) : v;
  const val = (g, b) => { try { const h = g.holdings[b]; return h ? E.ownedHoldingValue(g, P, h) : E.conveyedValue ? 1e6 : 1e6; } catch (e) { say('ownedHoldingValue ' + b, e, g); return 1e6; } };
  const DESKS = ["harbor", "savings", "savings25", "pelican", "conduit", "harborFloat", "savingsFloat", "agencyArm", "agencyFixed", "ashford", "bowline", "cordage", "land", "tideLand"];
  const USES = ["office", "retail", "multifamily", "industrial"];
  const lev = () => N(pick([0.3, 0.5, 0.8, 1, r()]));
  const buyT = (g) => { const l = g.listings.filter((x) => !g.holdings[x.bbl]); const cheap = l.filter((x) => x.ask < g.cash * 3); return pick(cheap.length && r() < 0.85 ? cheap : l); };
  const money = (x) => N(Math.max(1, Math.round(x * (0.6 + r() * 0.8))));
  const S = "$s", PP = "$p", AA = "$a";
  const M = {
    buyListing: [6, (g) => { const l = buyT(g); return l && [S, PP, l.bbl, r() < 0.4 ? "cash" : pick(DESKS), lev(), r() < 0.5 ? undefined : money(l.ask)]; }],
    negotiate: [3, (g) => { const l = buyT(g); return l && [S, PP, l.bbl, money(l.ask), r() < 0.2]; }],
    acceptCounter: [2, (g) => { const t = pick(Object.keys(g.talks ?? {})); return t && [S, PP, t]; }],
    closeDeal: [3, (g) => { const t = pick(Object.keys(g.talks ?? {})); return t && [S, PP, t, r() < 0.5 ? "cash" : pick(DESKS), lev()]; }],
    walkAway: [0.5, (g) => { const t = pick(Object.keys(g.talks ?? {})); return t && [S, PP, t]; }],
    approachOwner: [3, (g) => { let b = null; const m = mine(g); if (m && r() < 0.6) b = pick((A[m] ?? []).filter((x) => !g.holdings[x])); b ??= pick(bbls); return [S, PP, AA, b]; }],
    submitBlindBid: [1, (g) => { const b = pick(Object.keys(g.approaches ?? {})); return b && [S, PP, b, money(g.approaches[b].ask ?? 1e6)]; }],
    buyOffMarket: [3, (g) => { const c = Object.entries(g.approaches ?? {}).filter(([, a]) => a.ask && !a.refused); const x = pick(c); return x && [S, PP, x[0], r() < 0.5 ? "cash" : pick(DESKS), lev(), r() < 0.5 ? undefined : money(x[1].ask)]; }],
    counterOffMarket: [1, (g) => { const b = pick(Object.keys(g.approaches ?? {})); return b && [S, PP, AA, b, money(g.approaches[b].ask ?? 1e6)]; }],
    listForSale: [3, (g) => { const b = mine(g); return b && [S, PP, b, money(val(g, b)), pick(["quiet", "marketed"])]; }],
    delist: [1, (g) => { const b = mine(g); return b && [S, b]; }],
    repriceListing: [1, (g) => { const b = mine(g); return b && [S, PP, b, money(val(g, b))]; }],
    acceptBid: [4, (g) => { const b = pick(own(g).filter((x) => g.holdings[x].sale?.bids?.length)); if (!b) return null; const i = Math.floor(r() * g.holdings[b].sale.bids.length); return [S, PP, b, N(i), g.holdings[b].sale.bids[i]?.name]; }],
    counterBid: [2, (g) => { const b = pick(own(g).filter((x) => g.holdings[x].sale?.bids?.length)); if (!b) return null; const i = Math.floor(r() * g.holdings[b].sale.bids.length); return [S, PP, b, N(i), money(g.holdings[b].sale.bids[i].price * 1.05)]; }],
    bestAndFinal: [1, (g) => { const b = mine(g); return b && [S, PP, b]; }],
    acceptSaleOffer: [2, (g) => { const b = pick(own(g).filter((x) => g.holdings[x].sale?.offer)); return b && [S, PP, b]; }],
    counterSale: [1, (g) => { const b = pick(own(g).filter((x) => g.holdings[x].sale?.offer)); return b && [S, PP, b, money(val(g, b))]; }],
    declineSaleOffer: [0.5, (g) => { const b = mine(g); return b && [S, b]; }],
    assembleLots: [6, (g) => { const b = mine(g); if (!b) return null; const n = (A[b] ?? []).filter((x) => g.holdings[x]); return n.length ? [S, PP, AA, [b, ...some(n, 2)], { payoff: r() < 0.5 }] : null; }],
    offerGroundLease: [1, (g) => { const b = mine(g); return b && [S, PP, b, N(pick([49, 60, 75, 99])), pick(["fixed", "fmv", "cpi"])]; }],
    pullGroundOffer: [0.4, (g) => { const b = mine(g); return b && [S, b]; }],
    setBroker: [1, (g) => { const b = mine(g); return b && [S, PP, b, r() < 0.7]; }],
    setBrokerAll: [0.2, () => [S, PP, r() < 0.5]],
    startRenovation: [1.5, (g) => { const b = mine(g); return b && [S, PP, b]; }],
    drawLoc: [1.5, (g) => [S, PP, N(Math.round(r() * Math.max(1e5, g.cash)))]],
    repayLoc: [1, (g) => [S, N(Math.round(r() * 2 * (g.loc?.balance ?? 1e5)))]],
    buyRateCap: [0.6, (g) => { const b = mine(g); return b && [S, PP, b]; }],
    payOffLoan: [1, (g) => { const b = mine(g); return b && [S, PP, b]; }],
    paydownLoan: [1, (g) => { const b = mine(g); return b && [S, PP, b, N(Math.round(r() * 1.2 * (g.holdings[b].loan?.balance ?? 1e5)))]; }],
    placeMezz: [1, (g) => { const b = mine(g); return b && [S, PP, b]; }],
    refinance: [3, (g) => { const b = mine(g); return b && [S, PP, b, pick(DESKS), lev()]; }],
    demolish: [0.8, (g) => { const b = mine(g); return b && [S, PP, b]; }],
    proposeBuildToSuit: [0.6, (g) => { const b = mine(g); return b && [S, PP, b, pick(USES), N(1 + Math.floor(r() * 6)), N(0.3 + r() * 0.6), N(pick([10, 15, 20]))]; }],
    clearBuildToSuit: [0.2, (g) => { const b = pick(Object.keys(g.btsProspects ?? {})); return b && [S, b]; }],
    startAdaptiveReuse: [0.8, (g) => { const b = mine(g); return b && [S, PP, b, pick(["multifamily", "mixed"]), undefined]; }],
    startDevelopment: [5, (g) => { const land = own(g).filter((x) => E.resolveRec(P, g, x)?.class === "land"); const b = land.length && r() < 0.8 ? pick(land) : mine(g); return b && [S, PP, b, pick(USES), N(1 + Math.floor(r() * 5)), N(0.3 + r() * 0.6), pick(["gmp", "costplus"]), r() < 0.5 ? undefined : N(r() * 0.8), undefined, undefined, 0.5]; }],
    startProgram: [1.5, (g) => { const b = mine(g); return b && [S, PP, b, pick(["roof", "facade", "systems", "lobby"]), r() < 0.5 ? undefined : N(pick([1, 2, 3]))]; }],
    openFacility: [2, (g) => { const o = own(g); return o.length >= 2 ? [S, PP, some(o, 2 + Math.floor(r() * 4)), pick(DESKS), lev()] : null; }],
    refinanceFacility: [0.5, (g) => g.facility ? [S, PP, pick(DESKS), lev()] : null],
    releaseFromFacility: [1, (g) => { const b = pick(g.facility?.bbls ?? []); return b && [S, PP, b]; }],
    repayFacility: [1, (g) => g.facility ? [S, N(Math.round(r() * 1.3 * g.facility.balance)), PP, r() < 0.5] : null],
    raiseFund: [1, (g) => g.fund && !g.fund.settled ? null : [S]],
    callFundCapital: [1, (g) => g.fund ? [S, N(Math.round(r() * 1.2 * (g.fund.uncalled ?? 1e6)))] : null],
    distributeFund: [1, (g) => g.fund ? [S, N(Math.round(r() * 1.2 * (g.fund.cash ?? 1e6)))] : null],
    buyOutPartner: [0.3, (g) => { const b = mine(g); return b && [S, PP, b]; }],
    sellLandLeaseBack: [0.8, (g) => { const b = mine(g); return b && [S, PP, b]; }],
    buyLandBack: [0.8, (g) => { const b = mine(g); return b && [S, PP, b]; }],
    answerAsk: [3, (g) => { const a = pick(g.asks ?? []); return a && [S, PP, a.id, pick(["grant", "decline"])]; }],
    blendExtend: [1.5, (g) => { const b = pick(own(g).filter((x) => g.holdings[x].tenants.length)); return b && [S, PP, b, N(Math.floor(r() * g.holdings[b].tenants.length))]; }],
    buildSpecSuites: [1, (g) => { const b = mine(g); return b && [S, PP, b, pick(USES), N(Math.round(500 + r() * 8000))]; }],
    buyOutTenants: [0.6, (g) => { const b = mine(g); return b && [S, PP, b]; }],
    respondLOI: [8, (g) => { const l = pick(g.lois); if (!l) return null; const a = pick(["accept", "accept", "counter", "decline"]); return [S, PP, l.id, a, r() < 0.2, a === "counter" ? { rentPsf: N(+(l.rentPsf * (0.9 + r() * 0.3)).toFixed(2)), tiPsf: N(Math.round((l.tiPsf ?? 10) * r() * 1.5)), freeM: N(Math.floor(r() * 12)), bumpPct: N(+(r() * 0.05).toFixed(3)), termM: N(12 * (1 + Math.floor(r() * 15))), bestFinal: r() < 0.3 } : undefined]; }],
    buyNote: [4, (g) => { const n = pick((g.noteOffers ?? [])); return n && [S, PP, n.id]; }],
    modifyNote: [1, (g) => { const n = pick((g.notes ?? [])); return n && [S, PP, n.id]; }],
    fileOnNote: [1, (g) => { const n = pick((g.notes ?? [])); return n && [S, PP, n.id]; }],
    sellNote: [1.5, (g) => { const n = pick((g.notes ?? [])); return n && [S, PP, n.id]; }],
    discountedPayoff: [0.6, (g) => { const b = mine(g); return b && [S, PP, b]; }],
    listPortfolio: [1.5, (g) => { const o = own(g); if (o.length < 2) return null; const b = some(o, 2 + Math.floor(r() * 3)); return [S, PP, b, money(b.reduce((a, x) => a + val(g, x), 0))]; }],
    delistPortfolio: [0.2, (g) => g.portfolioSale ? [S] : null],
    repricePortfolio: [0.5, (g) => g.portfolioSale ? [S, money(g.portfolioSale.ask)] : null],
    counterPortfolio: [1, (g) => { const b = pick(g.portfolioSale?.bids ?? []); return b && [S, money(b.price), b.name]; }],
    acceptPortfolioBid: [2, (g) => { const b = pick(g.portfolioSale?.bids ?? []); return b && [S, PP, b.name]; }],
    buyPortfolio: [1.5, (g) => { const p = pick(g.portfolios ?? []); return p && [S, PP, p.id]; }],
    offerStreetBook: [1.5, (g) => { const p = pick(g.portfolios ?? []); return p && [S, PP, p.id, money(p.ask)]; }],
    acceptStreetBook: [1, (g) => { const p = pick(g.portfolios ?? []); return p && [S, PP, p.id]; }],
    fundPrivateAsk: [3, (g) => { const a = pick(g.privateAsks ?? []); return a && [S, PP, a.id]; }],
    declinePrivateAsk: [0.5, (g) => { const a = pick(g.privateAsks ?? []); return a && [S, a.id]; }],
    acceptPrivateBorrowQuote: [3, (g) => { const a = pick(g.privateBorrowQuotes ?? []); return a && [S, PP, a.id]; }],
    declinePrivateBorrowQuote: [0.5, (g) => { const a = pick(g.privateBorrowQuotes ?? []); return a && [S, a.id]; }],
    offerTakePrivate: [2, (g) => { const f = pick(g.rivals.filter((x) => x.failedM == null)); if (!f) return null; let q = null; try { q = E.takePrivateQuote(g, P, f.id); } catch (e) { say('takePrivateQuote ' + f.id, e, g); } return [S, PP, f.id, N(q?.ask ? Math.round(q.ask * pick([0.7, 0.95, 1, 1, 1.1])) : 1e6), pick(["cash", "debt"])]; }],
    fileTaxAppeal: [1, (g) => { const b = mine(g); return b && [S, PP, b]; }],
    contestLandmark: [0.3, (g) => { const b = mine(g); return b && [S, PP, b]; }],
    cureWorkout: [2, (g) => { const b = pick(Object.keys(g.workouts ?? {})); return b && [S, PP, b]; }],
    deedInLieu: [0.6, (g) => { const b = pick(Object.keys(g.workouts ?? {})); return b && [S, PP, b]; }],
    requestForbearance: [1.5, (g) => { const b = pick(Object.keys(g.workouts ?? {})); return b && [S, PP, b]; }],
    serviceWorkout: [1, (g) => { const b = pick(Object.keys(g.workouts ?? {})); return b && [S, b, r() < 0.5, PP]; }],
    setStance: [0.8, (g) => { const b = mine(g); return b && [S, b, N(pick([-1, 0, 1])), undefined]; }],
    setFlatsPricing: [0.2, (g) => { const b = mine(g); return b && [S, b, pick(["office", "set"])]; }],
    setFlatsTerms: [0.4, (g) => { const b = mine(g); return b && [S, b, { freeW: N(pick([0, 4, 8, null])), renew: pick(["turn", "ask"]) }]; }],
    setOps: [0.8, (g) => { const b = mine(g); return b && [S, b, { service: pick([-1, 0, 1]), plan: pick([0, 1]), autoReplace: r() < 0.5 }]; }],
    setAutoLease: [1.5, (g) => { const b = mine(g); return b && [S, PP, b, r() < 0.5]; }],
    setLeasingHold: [0.8, (g) => { const b = mine(g); return b && [S, b, r() < 0.4]; }],
    setMinLeaseSf: [0.5, (g) => { const b = mine(g); return b && [S, b, N(pick([0, 1000, 5000, 20000]))]; }],
    setMinLeaseSfAll: [0.1, () => [S, N(pick([0, 2000]))]],
    hangUpOnCall: [0.3, (g) => { const b = pick(Object.keys(g.approaches ?? {})); return b && [S, b]; }],
  };
  const names = Object.keys(M), total = names.reduce((a, k) => a + M[k][0], 0);
  const choose = (g) => { let x = r() * total; for (const k of names) { x -= M[k][0]; if (x < 0) { const a = M[k][1](g); return a ? [k, a] : null; } } return null; };
  /** Send one move. Returns { s, err, msg }. */
  const send = (g, name, args) => {
    const out = E[name](...args.map((x) => x === S ? g : x === PP ? P : x === AA ? A : x));
    return out && typeof out === "object" && "s" in out ? out : { s: out };
  };
  return { choose, send, names, M, focus: { get: () => focus, set: (f) => { focus = f; } } };
}
export const show = (name, args) => `${name}(${args.filter((x) => !["$s", "$p", "$a"].includes(x)).map((x) => typeof x === "number" && !Number.isFinite(x) ? String(x) : JSON.stringify(x)).join(", ")})`;

/** Faults of one state on its own. */
export function faults(g, P, prev) {
  const out = [];
  for (const x of [...dangling(g, P), ...stuck(g)]) out.push(x);
  for (const [p, e] of numbers(g).odd) if (p !== "negs.*.T") out.push({ code: "not finite", where: p, detail: e.where });
  if (prev && prev.month === g.month - 1) for (const e of audit(g, prev, P)) { const w = e.split(" ").pop(); out.push({ code: "audit: " + e.slice(0, e.length - w.length).trim(), where: w, detail: "" }); }
  // several things at once on one deed
  for (const [b, h] of Object.entries(g.holdings)) {
    if (h.sale && g.developments?.[b]) out.push({ code: "for sale and under construction", where: b, detail: "" });
    if (h.loan && (g.facility?.bbls ?? []).includes(b)) out.push({ code: "own loan and in the portfolio loan", where: b, detail: "" });
    if (h.sale && g.portfolioSale?.bbls?.includes(b)) out.push({ code: "listed twice (alone and in a package)", where: b, detail: "" });
    if (h.loan && !(h.loan.balance >= 0)) out.push({ code: "bad loan balance", where: b, detail: String(h.loan.balance) });
    if (g.approaches?.[b]) out.push({ code: "approach open on own deed", where: b, detail: "" });
    if (g.listings.some((l) => l.bbl === b)) out.push({ code: "own deed on the tape", where: b, detail: "" });
  }
  for (const b of g.portfolioSale?.bbls ?? []) if (!g.holdings[b]) out.push({ code: "package holds a deed no longer owned", where: b, detail: "" });
  for (const b of Object.keys(g.btsProspects ?? {})) if (!g.holdings[b]) out.push({ code: "build-to-suit on a deed not owned", where: b, detail: "" });
  for (const b of Object.keys(g.syndications ?? {})) if (!g.holdings[b]) out.push({ code: "syndication on a deed not owned", where: b, detail: "" });
  for (const a of g.asks ?? []) if (!g.holdings[a.bbl]) out.push({ code: "tenant ask on a deed not owned", where: a.bbl, detail: "" });
  for (const n of g.notes ?? []) if (g.holdings[n.bbl]) out.push({ code: "loan owned on your own building", where: n.bbl, detail: "" });
  return out;
}
