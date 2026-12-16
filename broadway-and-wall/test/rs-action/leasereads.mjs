// THE PLAYER'S ACTIONS IN RUST, the leasing desk's reads (leasing.ts; engine-rs actions/leasereads.rs): this module's
// entries in test/rs-action.mjs's ACTIONS, with their states' preps. A record or a holding passed as its bbl, a
// letter whole, a tenant as (bbl, its index). `noWhy`: no result here carries a `why`, so there is no refused side.
import { bbls, E, H, held, parcels, rand, rec, someBbls, USES, usesOf } from "./common.mjs";

const LOTS = bbls.filter((b) => parcels[b].class === "land" && parcels[b].lotArea > 5000).slice(0, 40);

/** The holdings' shapes the reads turn on: marketed space (a `mktSince` per use), make-ready floors (some with no
 * use recorded), staff grown or shrunk against the suite, service and plant run up or down. */
function prepDesk(x) {
  const m = x.month;
  for (const h of Object.values(x.holdings ?? {})) {
    if (rand() < 0.5) { h.mktSince = {}; for (const u of USES) if (rand() < 0.5) h.mktSince[u] = { m: m - Math.floor(rand() * 30), sf: Math.round(8000 * rand()) }; }
    if (rand() < 0.5) h.makeReady = [...(h.makeReady ?? []), { sf: 3000 * rand(), readyM: m + Math.floor(rand() * 6) - 2, ...(rand() < 0.6 ? { use: USES[Math.floor(rand() * 4)] } : {}) }];
    if (rand() < 0.4) h.svcIdx = rand() * 1.4;
    if (rand() < 0.4) h.condIdx = rand();
    if (rand() < 0.4) h.autoLease = true;
    if (rand() < 0.2) h.autoCaps = { ...(rand() < 0.6 ? { free: 2 * rand() } : {}), ...(rand() < 0.6 ? { ti: 2 * rand() } : {}), ...(rand() < 0.4 ? { mkt: true } : {}), ...(rand() < 0.4 ? { maxSf: Math.round(2e4 * rand()) } : {}) };
    if (rand() < 0.1) h.groundLeased = true;
    for (const t of h.tenants ?? []) {
      if (rand() < 0.4) t.staff = 0.3 + rand() * 1.5;
      if (rand() < 0.3) t.staffSign = rand() < 0.2 ? 0 : 0.3 + rand();
      if (rand() < 0.2) delete t.use;
      if (rand() < 0.3) t.deposit = Math.round(5e4 * rand());
      if (rand() < 0.4) t.endM = m + Math.floor(rand() * 84) - 6;
    }
    if (rand() < 0.15) h.tenants = [];
  }
  if (rand() < 0.3) x.autoLeaseNew = rand() < 0.5;
  if (rand() < 0.6) {
    const bb = held(x), vs = ["signed", "passed", "walked", "referred"];
    x.autoLeaseLog = Array.from({ length: Math.floor(rand() * 14) }, () => ({ m: m - Math.floor(rand() * 16), bbl: bb[0] ?? "x", v: vs[Math.floor(rand() * 4)],
      ...(rand() < 0.8 ? { ne: 0.7 + rand() * 0.5 } : {}), ...(rand() < 0.7 ? { deal: 0.8 + rand() * 0.3 } : {}), ...(rand() < 0.7 ? { sf: Math.round(9000 * rand()) } : {}) }));
  }
  // a job of yours under way on a free lot (as test/build-studio.mjs writes one), its frame part pre-let
  if (rand() < 0.6) {
    const b = LOTS.find((k) => !x.holdings[k] && !(x.developments ?? {})[k] && !(x.rivals ?? []).some((r) => r.bbls.includes(k)));
    const use = ["office", "retail", "mixed", "industrial", "multifamily"][Math.floor(rand() * 5)];
    const mix = use === "mixed" ? undefined : { [use]: 1 };
    if (b) (x.developments ??= {})[b] = { bbl: b, use, ...(mix ? { mix } : { mix: { retail: 0.2, office: 0.8 } }), sf: 4e4 + Math.round(2e5 * rand()), floors: 4 + Math.floor(12 * rand()),
      costTotal: 1e7, hardCost: 8e6, contract: "gmp", contingency: 5e5, contingencyUsed: 2e5, lender: "A bank", commitment: 6e6, drawn: 1e6, loanBalance: 1.05e6,
      interestReserve: 4e5, reserveUsed: 5e4, equityBudget: 4e6, equitySpent: 4e6, ratePct: 7, startM: m - 4, deliverM: m + 14, baseMonths: 20, events: 0,
      ...(rand() < 0.3 ? { anchors: [{ name: "Anchor Co", sector: "food", credit: 1, use: "retail", sf: 3000, rentPsf: 40, termM: 120, tiPsf: 20, recovery: "nnn", signedM: m - 4 }] } : {}) };
  }
  for (const d of Object.values(x.developments ?? {})) if (rand() < 0.5) d.signed = [{ sf: 2000 + 2e4 * rand(), use: "office", discount: 0.95, name: "Early Co" }];
}
/** Letters: the state's own, and one of each kind written for each deed (and each development's site). */
const letters = (s) => [...(s.lois ?? []), ...[...held(s), ...Object.keys(s.developments ?? {})].flatMap((b) => ["new", "renewal", "expansion", "prelease"].map((kind, i) => ({
  id: 900 + i, bbl: b, kind, name: "Probe Tenant LLC", sector: "law", credit: i % 3, sf: 1500 + 9000 * rand(), rentPsf: 20 + 60 * rand(),
  termM: 36 + Math.floor(rand() * 96), tiPsf: rand() < 0.3 ? 0 : 60 * rand(), freeM: Math.floor(rand() * 8), net: rand() < 0.5, expiresM: s.month + 2,
  ...(rand() < 0.5 ? { bumpPct: rand() < 0.2 ? NaN : 4 * rand() } : {}), ...(rand() < 0.3 ? { openTermM: 24 + Math.floor(rand() * 96) } : {}),
  ...(rand() < 0.3 ? { openTiPsf: 60 * rand() } : {}), ...(rand() < 0.3 ? { referred: true } : {}),
  ...(rand() < 0.5 && (s.holdings[b]?.tenants ?? []).length ? { tenantIdx: Math.floor(rand() * (s.holdings[b].tenants.length + 1)) } : {}),
  ...(rand() < 0.4 ? { use: USES[Math.floor(rand() * 3)] } : {}),
})))];
const tenants = (s) => held(s).flatMap((b) => (H(s, b).tenants ?? []).map((_, i) => [b, i]));
const q = (ts, cases, extra = {}) => ({ read: true, noWhy: true, ts, cases, prep: prepDesk, ...extra });

export default {
  askNetFor: q((s, [b, u]) => E.askNetFor(s.econ, rec(s, b), H(s, b), u), (s) => held(s).flatMap((b) => usesOf(s, b).map((u) => [b, u]))),
  autoLeaseRule: q((s, [b, w]) => E.autoLeaseRule(s, H(s, b), w ? rec(s, b) : undefined), (s) => held(s).flatMap((b) => [[b, true], [b, false]])),
  autoLeaseYear: q((s) => E.autoLeaseYear(s), () => [[]]),
  blendExtendQuote: q((s, [b, i]) => E.blendExtendQuote(s, rec(s, b), H(s, b), i), (s) => [...tenants(s), ...held(s).map((b) => [b, 99])]),
  buyoutQuote: q((s, [b]) => E.buyoutQuote(s, b), (s) => [...held(s), "0-not-held"].map((b) => [b])),
  depositAtSigning: q((s, [l]) => E.depositAtSigning(l), (s) => letters(s).map((l) => [l])),
  exclusiveGainM: q((s, [a, k]) => E.exclusiveGainM(a, k), () => [0, 3, 11, 40].flatMap((a) => [0, 1, 6, 30].map((k) => [a, k]))),
  leasableUses: q((s, [b]) => E.leasableUses(rec(s, b)), (s) => someBbls(s).map((b) => [b])),
  letterView: q((s, [l]) => E.letterView(s, parcels, l), (s) => letters(s).map((l) => [l])),
  loiNeedsPrincipal: q((s, [l]) => E.loiNeedsPrincipal(s, l), (s) => letters(s).map((l) => [l])),
  loiOutcome: q((s, [b, l, m]) => E.loiOutcome(rec(s, b), H(s, b), l, m), (s) => letters(s).filter((l) => s.holdings[l.bbl]).map((l) => [l.bbl, l, s.month])),
  marketTiPsfYr: q((s, [u, b]) => (b === undefined ? E.marketTiPsfYr(s, u) : E.marketTiPsfYr(s, u, rec(s, b), H(s, b))),
    (s) => [...USES, "lab"].flatMap((u) => [[u], ...held(s).map((b) => [u, b])])),
  marketedAgeM: q((s, [b, k, m]) => E.marketedAgeM(H(s, b), k, m), (s) => held(s).flatMap((b) => USES.map((k) => [b, k, s.month]))),
  netEffectivePsf: q((s, [l, r, t, f, u]) => E.netEffectivePsf(l, r, t, f, u),
    (s) => letters(s).flatMap((l) => [[l, l.rentPsf, l.tiPsf], [l, l.rentPsf * 0.9, l.tiPsf + 10, 2, 3], [l, l.rentPsf, 0, undefined, 0]])),
  notReadySf: q((s, [b, m, u]) => E.notReadySf(H(s, b), m, u), (s) => held(s).flatMap((b) => [[b, s.month], ...USES.map((u) => [b, s.month, u])])),
  preleasedShare: q((s, [b]) => E.preleasedShare(s, parcels, b), (s) => [...Object.keys(s.developments ?? {}), ...held(s).slice(0, 1)].map((b) => [b])),
  // (its `why` is the reasons' list: refused here is a tenant not on the roll, which the arm answers null)
  renewalIntent: q((s, [b, i]) => { const t = H(s, b).tenants[i]; return t ? E.renewalIntent(s, rec(s, b), H(s, b), t, parcels) : null; },
    (s) => [...tenants(s), ...held(s).slice(0, 2).map((b) => [b, 99])], { noWhy: false, refused: (r) => r === null }),
  specSuiteQuote: q((s, [b, u, f]) => E.specSuiteQuote(s, rec(s, b), H(s, b), u, f), (s) => held(s).flatMap((b) => USES.flatMap((u) => [[b, u, 500], [b, u, 8000], [b, u, 1e6]]))),
  suiteFit: q((s, [b, i]) => E.suiteFit(H(s, b).tenants[i]), tenants),
  suiteSf: q((s, [b]) => E.suiteSf(rec(s, b)), (s) => someBbls(s).map((b) => [b])),
  termBandM: q((s, [c]) => E.termBandM(c), () => [[0], [1], [2]]),
  termPushBands: q((s, [l, t]) => E.termPushBands(l, t), (s) => letters(s).flatMap((l) => [[l, l.termM], [l, l.termM + 24], [l, 12]])),
  unitCount: q((s, [b]) => E.unitCount(rec(s, b)), (s) => someBbls(s).map((b) => [b])),
  unitStatusByUse: q((s, [b, m]) => E.unitStatusByUse(rec(s, b), H(s, b), m), (s) => held(s).flatMap((b) => [[b, s.month], [b, s.month + 3]])),
  unlettableRemainderSf: q((s, [b, u]) => E.unlettableRemainderSf(rec(s, b), H(s, b), u), (s) => held(s).flatMap((b) => [[b], ...usesOf(s, b).map((u) => [b, u])])),
};
