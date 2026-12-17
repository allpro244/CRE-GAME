// THE PLAYER'S ACTIONS IN RUST, the replay's shared part (test/rs-action.mjs): the engine and the city, the
// harness's random sequence (reseeded per action by the runner, so which actions run beside one never moves its
// states), the parcels a case is asked about, the helpers more than one module's actions use, and ACTIONS itself
// (filled by the runner from the modules' files, so a prep may call another module's).
import { assertFreshBundle } from "../fresh.mjs";

assertFreshBundle();
// RS_ACTION_E: another bundle of the engine (test/rs-iface.mjs: the engine with the interface switch's wrappers)
export const E = await import(process.env.RS_ACTION_E ?? "../.engine.mjs");
const { loadCity, appWhere } = await import("../city.mjs");
export { appWhere };
export const city = loadCity(0, E.normalizeParcels);
export const { parcels, bbls, adjacency } = city;
/** Every module's actions, merged by the runner (test/rs-action.mjs). */
export const ACTIONS = {};
/** The month-0 state and the month before this one (periodRecap's earlier side), as JSON. */
export const EARLIER = { first: null, prev: null };
let lcg = 0x5bd1e995;
export const rand = () => ((lcg = (Math.imul(lcg, 1664525) + 1013904223) >>> 0) / 4294967296);
export const pick = (xs) => xs[Math.floor(rand() * xs.length)];

/** The parcels a query is asked about: the player's deeds, a few listings, a bare lot and a building nobody lists. */
export const OTHER = [bbls.find((b) => parcels[b].class === "land" && parcels[b].lotArea > 4000), bbls.find((b) => parcels[b].class === "office" && parcels[b].bldgArea > 20000)].filter(Boolean);
export const held = (s) => Object.keys(s.holdings ?? {});
export const someBbls = (s) => [...held(s), ...s.listings.slice(0, 3).map((l) => l.bbl), ...OTHER];
export const rec = (s, b) => E.resolveRec(parcels, s, b);
export const H = (s, b) => s.holdings[b];
export const USES = ["office", "retail", "industrial", "multifamily"];
export const usesOf = (s, b) => { const r = rec(s, b); return r ? [...new Set([...E.uses(r), "multifamily"])] : []; };
/**
 * Each action: how TypeScript calls it (`ts(s, args)` returns its result object), the argument lists to try on
 * a state (`cases(s)`), and a PREP for odd fuzz copies.
 */
/** The player's first few buildings (the settings' cases). */
export const ownSome = (s) => Object.keys(s.holdings ?? {}).slice(0, 2);
/**
 * States for the filings: raises open on the player's lots; assessments well over the market (and not), an appeal
 * already filed or lately decided, a fee leased out, an empty account and no line (the fee unpaid).
 */
export function filingsState(x) {
  const own = Object.keys(x.holdings ?? {});
  x.raises = {};
  for (const b of own.slice(0, 2)) x.raises[b] = { bbl: b, target: 1e7, openedM: x.month - 2, deadlineM: x.month + 4, committed: {}, legal: 5e4,
    job: { use: "office", floors: 10, coverage: 0.6, contract: "gmp", spec: 0.5 } };
  own.forEach((b, i) => {
    const h = x.holdings[b];
    const u = rand();
    if (i === 0 || u < 0.5) h.assessed = Math.round((h.costBasis ?? 1e6) * (1.6 + rand()));
    else if (u < 0.6) h.taxAppeal = { filedM: x.month - 1, decideM: x.month + 8, assessedAtFile: 2e6, target: 1.5e6, fee: 9000, odds: 0.5 };
    else if (u < 0.7) h.lastTaxAppealM = x.month - 10;
    if (i === 2 && rand() < 0.5) h.groundLeased = true;
  });
  // the account empty and the line drawn to the hilt: the fee cannot be paid
  if (rand() < 0.4) { x.cash = 0; x.loc = { ...(x.loc ?? {}), balance: 1e12, drawnTotal: 1e12 }; }
}
/**
 * States for the partners: a partner in one deed, a fund deed, one pledged to the facility, one on the market, one
 * being renovated, one on a ground lease; depreciation taken (the recapture); a site with no tenants; a fund
 * investing (flush or not, past its investment period, settled), and the account and line thin.
 */
export function jvState(x) {
  const own = Object.keys(x.holdings ?? {});
  const m = x.month;
  own.forEach((b, i) => {
    const h = x.holdings[b];
    if (rand() < 0.5) h.deprTaken = Math.round((h.costBasis ?? 1e6) * 0.1 * rand());
    if (i === 1 || rand() < 0.15) h.jv = { partner: "Merrow Endowment", share: rand() < 0.5 ? 0.25 : 0.49, sinceM: m - 6, price: 1e6 };
    else if (i === 2 && rand() < 0.5) { if (rand() < 0.5) h.fundOwned = true; else h.fundShare = 0.4; }
    else if (i === 3 && rand() < 0.4) h.sale = { ask: 4e6, listedM: m - 1, mode: "marketed" };
    else if (rand() < 0.1) h.renovatingUntilM = m + 3;
    else if (rand() < 0.08) h.groundLeased = true;
  });
  // a site: a deed with no tenants (the fund buys into a site, not a let building)
  if (own.length && rand() < 0.7) x.holdings[own[0]].tenants = [];
  if (own.length > 2 && rand() < 0.3) x.facility = { bbls: [own[2]], balance: 1e6, drawn: 1e6, ratePct: 6, lender: "First Harbor Bank", productId: "harbor", originM: m - 10, maturityM: m + 40, ioUntilM: m, amortYears: 30, monthlyPmt: 6e3, minDSCR: 1.2, maxLTV: 0.7, recourse: true };
  const u = rand();
  if (u < 0.6) x.fund = { raisedM: m - 20, size: 5e7, uncalled: rand() < 0.2 ? 0 : 3e7 * rand(), cash: rand() < 0.3 ? 0 : 2e6 * rand(), called: 2e7, distributed: 0, promotePaid: 0, prefAccrued: 0,
    investEndM: rand() < 0.15 ? m - 1 : m + 30, lifeEndM: m + 90, pref: 8, promote: 20, gpCommit: 0.02, ...(rand() < 0.1 ? { settled: true } : {}) };
  if (rand() < 0.25) { x.cash = 0; x.loc = { ...(x.loc ?? {}), balance: 1e12, drawnTotal: 1e12 }; }
}
/**
 * States for the books and the fund's views: jvState's partners and fund, the fund's own ledger (deployed or not, a
 * pref owed, capital back, an advance from its GP, a deployment it cannot say, a period the LPs ended), a fund on the
 * road or one wound up and returned, and a December stamped on the sheet.
 */
export function viewState(x) {
  jvState(x);
  const f = x.fund;
  if (f) {
    if (rand() < 0.8) f.flows = { call: 2e7, purchase: -Math.round(4e7 * rand()), build: -Math.round(5e6 * rand()) };
    f.deedInvested = Math.round(3e6 * rand());
    if (rand() < 0.4) f.prefAccrued = Math.round(2e6 * rand());
    if (rand() < 0.3) f.capReturned = Math.round(5e6 * rand());
    if (rand() < 0.3) f.gpAdvance = Math.round(4e6 * rand());
    if (rand() < 0.1) f.deployUnmeasured = true;
    if (rand() < 0.1) f.lpEndedM = x.month - 3;
    if (f.settled && rand() < 0.5) { f.distributed = 3e7; if (rand() < 0.3) f.failed = true; }
  } else if (rand() < 0.3) x.fundRaise = { m: x.month - 4, target: 2e7 };
  if (rand() < 0.4) x.fundsRaised = Math.floor(3 * rand());
  if (rand() < 0.5) (x.balanceHistory ??= []).push(E.captureBalanceSnapshot(x, parcels));
}
/**
 * States for a recap: syndicates on the player's deeds, seasoned (delivered a year ago, or formed two years ago) or
 * not, one on the market, one under construction; the investors' waterfall at its various stages, a control share
 * (the transfer tax) or a minority one; the sponsor's band; the account and the line thin.
 */
export function recapState(x) {
  const own = Object.keys(x.holdings ?? {});
  const m = x.month;
  x.syndications = {};
  own.forEach((b, i) => {
    if (i > 0 && rand() < 0.3) return;
    const lpC = 1e6 + rand() * 4e6, called = lpC * (rand() < 0.4 ? 1 : 0.5 + 0.5 * rand());
    const hurdles = rand() < 0.5 ? [0.08] : [0.1, 0.12, 0.18];
    const w = { bbl: b, investor: rand() < 0.5 ? "Friends and family" : "Local private investors", formedM: m - (rand() < 0.8 ? 30 : 10), lpShare: 0.8,
      lpCommit: lpC, lpCalled: called, lpDist: rand() * called * 0.5, gpIn: called / 4, gpDist: 0, hurdles, promotes: hurdles.map((_, k) => [0, 0.2, 0.3][k] ?? 0.2),
      lpBal: hurdles.map(() => called * (1 + rand() * 0.3)), gpBal: rand() < 0.3 ? 0 : 3e5, lpCap: called, gpCap: rand() < 0.5 ? called / 4 : called * 2,
      pending: 0, tagged: 0, settled: 0, lpFlows: [m - 30, -called] };
    if (rand() < 0.4) w.sources = { ff: lpC * 0.4, local: lpC * 0.6 };
    x.syndications[b] = w;
    const h = x.holdings[b];
    const u = rand();
    if (u < 0.5) h.deliveredM = m - 13 - Math.floor(rand() * 20);
    else if (u < 0.65) h.deliveredM = m - 3;
    else if (u < 0.72) h.sale = { ask: 4e6, listedM: m - 1, mode: "marketed" };
  });
  if (x.reputation && rand() < 0.5) x.reputation.band = ["Unknown", "Emerging", "Proven", "Institutional"][Math.floor(rand() * 4)];
  if (rand() < 0.25) { x.cash = 0; x.loc = { ...(x.loc ?? {}), balance: 1e12, drawnTotal: 1e12 }; }
}
/** The state as JSON with its typed arrays (the Rust side reads them back the same way). */
export function b64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }
export const replacer = (_k, v) => ArrayBuffer.isView(v) && !(v instanceof DataView) ? { __ta: v.constructor.name, b64: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v;
const NONFINITE = { "\u0000NaN": NaN, "\u0000Infinity": Infinity, "\u0000-Infinity": -Infinity };
export const reviver = (_k, v) => {
  if (typeof v === "string" && v.charCodeAt(0) === 0 && v in NONFINITE) return NONFINITE[v];
  if (v && typeof v === "object" && typeof v.__ta === "string" && typeof v.b64 === "string") {
    const bin = atob(v.b64); const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new globalThis[v.__ta](u8.buffer);
  }
  return v;
};
/** The runner reseeds the sequence for each action (FNV-1a of the action, the seed, the month and the copy). */
export const reseed = (h) => { lcg = h || 1; };
