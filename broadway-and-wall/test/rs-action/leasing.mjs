// THE PLAYER'S ACTIONS IN RUST, the leasing desk: letters, tenants' asks, auto-lease, spec suites, blend-and-extend,
// buyouts (engine-rs actions/leasing.rs): this module's entries in test/rs-action.mjs's ACTIONS, with their states'
// preps.
import { ACTIONS, adjacency, appWhere, b64, bbls, city, E, EARLIER, H, held, OTHER, parcels, pick, rand, rec, replacer, reseed, reviver, someBbls, USES, usesOf } from "./common.mjs";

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

export default {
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
};
