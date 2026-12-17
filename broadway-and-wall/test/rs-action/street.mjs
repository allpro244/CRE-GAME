// THE PLAYER'S ACTIONS IN RUST, the street's small reads: a holder who will not take your call, the tape's cap read,
// the street's distress, a tenant's free-rent ceiling, the brokers, a builder's name, a story's rank, a delivery
// worth the ceremony (engine-rs actions/street.rs): this module's entries in test/rs-action.mjs's ACTIONS, with
// their states' preps.
import { ACTIONS, bbls, E, held, OTHER, parcels, rand } from "./common.mjs";

const USES = ["office", "retail", "industrial", "multifamily"];
/**
 * States for the street reads: holders cold on the player (and one warm again), defaults on the log, firms failed
 * and banks gone lately (and long ago), brokers on the ledger with fees and ignores (fresh or faded), a cap read
 * stale or with its debt and bid-ask, a builder failed.
 */
function streetState(x) {
  const m = x.month;
  for (const b of [...held(x), ...bbls.filter((_, i) => i % 157 === 11).slice(0, 6)]) {
    const h = E.holderOf(x, parcels, b);
    if (h && rand() < 0.5) (x.holderRel ??= {})[h.id] = { ...(x.holderRel?.[h.id] ?? {}), coldUntilM: m + (rand() < 0.7 ? 4 : -1) };
  }
  for (const b of bbls.filter((_, i) => i % 263 === 5).slice(0, 4)) (x.propertyLog ??= {})[b] = [...(x.propertyLog?.[b] ?? []), { m: m - Math.floor(rand() * 30), kind: "default", party: "First Harbor Bank", amount: 1e6 }];
  for (const r of (x.rivals ?? []).slice(0, 3)) if (rand() < 0.4) { r.failedM = m - Math.floor(rand() * 20); r.endReason = rand() < 0.7 ? "failed" : "absorbed"; }
  if (rand() < 0.5) x.bankFails = [...(x.bankFails ?? []), { lender: "Gone Savings", kind: "bank", m: m - Math.floor(rand() * 20), book: 5e7, delinq: 0.08, yours: 0 }];
  for (const id of ["b0", "b1", "b2"]) if (rand() < 0.6) (x.brokerRel ??= {})[id] = { name: `Shop ${id}`, fees: Math.floor(rand() * 5), lastFeeM: m - Math.floor(rand() * 80), ignores: Math.floor(rand() * 4) };
  for (const k of USES) { const r = x.econ.capRead?.[k]; if (!r) continue; const v = rand(); if (v < 0.25) r.win = 0; else if (v < 0.5) delete r.debt; else if (v < 0.7) delete r.bidAsk; }
  const firms = x.econ.gcs?.firms ?? [];
  if (firms.length && rand() < 0.4) firms[0].failedM = m - 2;
}
/** streetState, and the city's jobs in each kind of trouble: orphaned (listed or not), the lender seized, a draw missed, the developer stressed, stalled in the queue, overdue. */
function jobState(x) {
  streetState(x);
  const m = x.month;
  (x.cityJobs ?? []).forEach((j, i) => {
    const k = i % 8;
    if (k === 0) { j.orphaned = true; if (rand() < 0.5) j.listedM = m - 1; }
    else if (k === 1) { j.repudiatedM = m - 2; if (rand() < 0.5) j.lender = "First Harbor Bank"; else delete j.lender; }
    else if (k === 2) j.slipCash = 1e5;
    else if (k === 3) { const f = (x.rivals ?? []).find((r) => r.id === j.firmId); if (f) f.stressMs = 1 + Math.floor(rand() * 3); }
    else if (k === 4) j.deliverM = m - 1;
    else if (k === 5) (x.econ.deliveryQueue ??= []).forEach((p) => { if (p.bbl === j.bbl) p.status = "stalled"; });
  });
}
/** Holders with a dated situation: retired, divorcing, a partnership dissolved (lately or long ago), a buyout owed; street loans falling due with a gap or in default. */
function pressureState(x) {
  const m = x.month;
  for (const st of Object.values(x.holderLife ?? {})) {
    const v = rand();
    if (v < 0.1) st.retiredM = m - (rand() < 0.7 ? 2 : 30);
    else if (v < 0.2) st.divorce = { m: m - (rand() < 0.7 ? 1 : 20), how: rand() < 0.5 ? "buyout" : "sale" };
    else if (v < 0.3) st.dissolvedM = m - (rand() < 0.7 ? 3 : 40);
    else if (v < 0.38) (st.needs ??= []).push({ dueM: m + 6, usd: 2e6, ratePct: 7, sinceM: m - 1, what: "buyout", to: "the co-heirs" });
  }
  for (const l of Object.values(x.streetLoans ?? {})) {
    const v = rand();
    if (v < 0.25) { l.maturityM = m + Math.floor(rand() * 10); l.gap = rand() < 0.6 ? 5e5 : 0; }
    else if (v < 0.3) l.status = "default";
  }
}
const someDeeds = (s) => [...held(s), ...OTHER, ...bbls.filter((_, i) => i % 157 === 11).slice(0, 6), "0-none"];

const HEADS = ["loi", "tenant-ask", "portfolio-bid", "watch", "broker", "fund-idle", "fund-review", "delivered", "bank-seized", "ti-book-fund", "reo", "early-look", "offer", "sale-bids", "contract-close", "nonrenew", "lease-roll", "capital-plan", "tenant-dark", "balloon", "sweep", "arrears", "renewed", "mezz-arrears", "mezz-balloon", "facility-balloon", "facility-sweep", "facility-arrears", "facility-called", "facility-accel", "facility-renewed", "capital-call", "workout", "contract", "talks", "exchange", "note", "npl", "private-ask", "private-borrow", "street-book", "take-private", "line-over", "cash-runway", "cash", "ti-book", "sheet-review", "over", "unknown-kind"];
export default {
  bidRound: { read: true, refused: (r) => r === null || !r.bids.length, ts: (s, [b, ask, c, i]) => {
    const rec = E.resolveRec(parcels, s, b);
    if (!rec) return null;
    const rd = E.bidRound(s, parcels, rec, { bbl: b, ask, reserve: 0, cond: c, condIdx: i });
    return { bids: rd.bids.map((x) => ({ firm: x.r.id, max: x.max, bid: x.bid, afford: x.afford, plan: x.plan, kind: x.kind })), n: rd.n };
  }, cases: (s) => [...held(s), ...s.listings.slice(0, 3).map((l) => l.bbl), "0-none"].flatMap((b) => { const p = s.holdings[b]?.costBasis ?? s.listings.find((l) => l.bbl === b)?.ask ?? 2e6; return [[b, p], [b, p * 1.3, "worn", 0.5]]; }) },
  // the property file's best bid: the round's top bid, 0 where no firm has a number
  streetBestBid: { read: true, refused: (r) => !(r > 0), ts: (s, [b, li]) => { const rec = E.resolveRec(parcels, s, b); return rec ? E.streetBestBid(s, parcels, rec, li) : 0; },
    cases: (s) => ACTIONS.bidRound.cases(s).map(([b, ask, cond, condIdx]) => [b, { bbl: b, ask, ...(cond ? { cond, condIdx } : {}) }]) },
  bestPlan: { read: true, refused: (r) => r === null, ts: (s, [id, b]) => { const r = s.rivals.find((x) => x.id === id), rec = E.resolveRec(parcels, s, b); return r && rec ? E.bestPlan(s, parcels, r, rec) : null; },
    cases: (s) => (s.rivals ?? []).filter((r) => r.failedM === undefined).slice(0, 4).flatMap((r) => [...held(s).slice(0, 2), ...s.listings.slice(0, 3).map((l) => l.bbl), ...OTHER].map((b) => [r.id, b])) },
  leaseOutlook: { read: true, refused: (r) => r === null, ts: (s, [b, u]) => E.leaseOutlook(s, parcels, b, u),
    prep: (x) => { for (const h of Object.values(x.holdings ?? {})) { if (rand() < 0.5) h.tenants = h.tenants.filter(() => rand() < 0.4); if (rand() < 0.3) delete h.ask; } },
    cases: (s) => [...held(s), "0-none"].flatMap((b) => [...USES, "lab"].map((u) => [b, u])) },
  situationCard: { read: true, refused: (r) => r === null, ts: (s, [b]) => { const r = E.resolveRec(parcels, s, b), h = E.holderOf(s, parcels, b); return r && h && h.kind !== "lender" ? E.situationCard(s, r, b, h) : null; },
    prep: (x) => { streetState(x); for (const [id] of Object.entries(x.holderExit ?? {}).slice(0, 2)) x.holderExit[id] = x.month - 2; },
    cases: (s) => [...s.listings.slice(0, 6).map((l) => l.bbl), ...bbls.filter((_, i) => i % 157 === 11).slice(0, 6), ...held(s).slice(0, 1), "0-none"].map((b) => [b]) },
  holdersUnderPressure: { read: true, refused: (r) => !r.length, ts: (s) => E.holdersUnderPressure(s, parcels), prep: pressureState, copies: 2, cases: () => [[]] },
  streetReader: { read: true, noWhy: true, ts: (s, a) => E.streetReader(...a), cases: () => [["you"], ["you", "Harbor & Pine"], ["r7", "Somebody"]] },
  ownReadOf: { read: true, noWhy: true, ts: (s, [b, p, c, i]) => { const r = E.resolveRec(parcels, s, b); return r ? E.ownReadOf(s, E.streetReader("you", s.firm?.short), r, b, p, c, i) : NaN; },
    prep: (x) => ACTIONS.saleProceedsToSeller.prep(x),
    cases: (s) => [...held(s), ...s.listings.slice(0, 3).map((l) => l.bbl), ...OTHER].flatMap((b) => { const p = s.holdings[b]?.costBasis ?? s.listings.find((l) => l.bbl === b)?.ask ?? 2e6; return [[b, p], [b, p, "worn"], [b, p * 1.4, "good", 0.9]]; }) },
  assignTenantFloors: { read: true, refused: (r) => r === null, ts: (s, [b]) => { const h = s.holdings[b], r = h && E.resolveRec(parcels, s, b); if (!r) return null; const fl = h.tenants.map((t) => ({ ...t })); E.assignTenantFloors(r, fl); return fl; },
    cases: (s) => [...held(s), "0-none"].map((b) => [b]) },
  blocksOf: { read: true, refused: (r) => r === null, ts: (s, [b]) => { const h = s.holdings[b], r = h && E.resolveRec(parcels, s, b); return r ? E.blocksOf(r, { ...h, tenants: h.tenants.map((t) => ({ ...t })) }) : null; },
    cases: (s) => [...held(s), "0-none"].map((b) => [b]) },
  holdVsSell: { read: true, refused: (r) => r === null, ts: (s, [b, p]) => { const h = s.holdings[b], r = h && E.resolveRec(parcels, s, b); return r ? E.holdVsSell(s, parcels, r, h, p) : null; },
    prep: (x) => ACTIONS.saleProceedsToSeller.prep(x), cases: (s) => [...held(s), "0-none"].flatMap((b) => { const c = Math.max(1e5, s.holdings[b]?.costBasis ?? 1e6); return [Math.round(c * 0.6), c, Math.round(c * 1.5)].map((p) => [b, p]); }) },
  routeAttention: { read: true, noWhy: true, ts: (s, [k]) => E.routeAttention(k, s), prep: (x) => ACTIONS.answerAsk.prep(x),
    cases: (s) => [...HEADS.map((h) => [`${h}:${held(s)[0] ?? "1000010001"}`]), ...HEADS.slice(0, 6).map((h) => [h]), ...(s.asks ?? []).slice(0, 3).map((a) => [`tenant-ask:${a.id}`]), ["tenant-ask:x"], ["tenant-ask:"]] },
  lookingFor: { read: true, noWhy: true, ts: (s, [u]) => E.lookingFor(s, u), cases: () => [...USES, "lab"].map((u) => [u]) },
  jobTrouble: { read: true, refused: (r) => r === null, ts: (s, [i]) => (s.cityJobs?.[i] ? E.jobTrouble(s, s.cityJobs[i]) : null), prep: jobState,
    cases: (s) => (s.cityJobs ?? []).slice(0, 16).map((_, i) => [i]) },
  coldOnDeed: { read: true, refused: (r) => r === null, ts: (s, [b]) => E.coldOnDeed(s, parcels, b), prep: streetState, cases: (s) => someDeeds(s).map((b) => [b]) },
  coldRefuseMsg: { read: true, noWhy: true, ts: (s, [n]) => E.coldRefuseMsg({ name: n }), cases: () => [["Harrow Ground Trust"], ["the Okafor family"]] },
  capReadLine: { read: true, refused: (r) => r === null, ts: (s, [k]) => E.capReadLine(s.econ, k), prep: streetState, cases: () => [...USES, "land"].map((k) => [k]) },
  distressTally: { read: true, noWhy: true, ts: (s, a) => E.distressTally(s, ...a), prep: streetState, cases: () => [[], [3], [36], [600]] },
  freeCeilM: { read: true, noWhy: true, ts: (s, [t, k]) => E.freeCeilM(t, k), cases: () => [12, 36, 60, 120, 0].flatMap((t) => [...USES, "lab"].map((k) => [t, k])) },
  brokerScore: { read: true, noWhy: true, ts: (s, [id]) => E.brokerScore(s, id), prep: streetState, cases: () => ["b0", "b1", "b2", "bx"].map((id) => [id]) },
  houseBrokerName: { read: true, noWhy: true, ts: (s, [i]) => E.houseBrokerName(s, i), cases: () => [0, 1, 2, 3, 7].map((i) => [i]) },
  contractorName: { read: true, refused: (r) => r === null, ts: (s, a) => E.contractorName(s.econ, ...a), prep: streetState,
    cases: (s) => [[], [-1], ...(s.econ.gcs?.firms ?? []).slice(0, 3).map((f) => [f.id]), [987654]] },
  storyRank: { read: true, noWhy: true, ts: (s, [st, m]) => E.storyRank(st, m), cases: (s) => [[{ score: 4, m: s.month }, s.month], [{ score: 1, m: s.month - 40 }, s.month], [{ score: 2, m: s.month + 5 }, s.month]] },
  deliveryWorthCeremony: { read: true, refused: (r) => !r, ts: (s, [b]) => E.deliveryWorthCeremony(s, parcels, b), cases: (s) => {
    const big = Object.keys(parcels).sort((a, b) => parcels[b].bldgArea - parcels[a].bldgArea).slice(0, 2);
    return [...big, ...held(s), ...OTHER, "0-none"].map((b) => [b]);
  } },
};
