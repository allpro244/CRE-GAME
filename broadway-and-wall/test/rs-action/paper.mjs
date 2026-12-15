// THE PLAYER'S ACTIONS IN RUST, the paper (stories.ts writePaper; engine-rs actions/paper.rs): this module's entry in
// test/rs-action.mjs's ACTIONS, with its states' prep.
//
// A few months' game has no history to write about, so the prep writes one: years on the clock and a record behind
// them (deed histories with flips, haircuts, curses, stopped cranes, conversions and short lives; the comps folded in,
// some already in the log; the player's exits and what came after; the player's block; failed and spun-out firms and
// a buyer on a spree; height records and demolitions; swans, stations, rezonings; the market's history ten years back,
// its delivery queue, the league table, failed banks and tenant moves). Each piece is random, so the replays reach a
// story's branches and the paths around it.
import { bbls, E, parcels, pick, rand } from "./common.mjs";

const PARTIES = ["Halvorsen Capital", "Brightline Partners", "a pension fund out of Hartford", "a doctors' partnership", "The city",
  "The courthouse steps", "A receiver", "Kestrel Equity", "an estate"];
const OUTCOMES = ["distress sale", "off-market", "marketed", undefined];
const USES4 = ["office", "retail", "multifamily", "industrial", undefined];
const ri = (a, b) => a + Math.floor(rand() * (b - a + 1));

/** One deed's history: a run of events, oldest first or not (histories sorts). */
function history(x, me, m0, m1) {
  const out = [];
  let m = ri(m0, m0 + 24), price = 4e5 + rand() * 2e7;
  const n = ri(2, 9);
  for (let i = 0; i < n && m <= m1; i++) {
    const v = rand();
    const party = rand() < 0.12 ? me : pick(PARTIES);
    if (v < 0.4) {
      price = price * (rand() < 0.5 ? 0.4 + rand() * 0.4 : 1.2 + rand() * 1.5);
      out.push({ m, kind: "trade", party, ...(rand() < 0.7 ? { otherParty: rand() < 0.5 ? (out.findLast((e) => e.kind === "trade")?.party ?? pick(PARTIES)) : pick(PARTIES) } : {}),
        ...(rand() < 0.9 ? { amount: rand() < 0.05 ? 0 : Math.round(price) } : {}), ...(rand() < 0.8 ? { outcome: pick(OUTCOMES) ?? "marketed" } : {}) });
    } else if (v < 0.52) out.push({ m, kind: "build-start", ...(rand() < 0.8 ? { party } : {}), ...(rand() < 0.8 ? { use: pick(USES4) ?? "office" } : {}), ...(rand() < 0.85 ? { floors: ri(2, 90) } : {}), ...(rand() < 0.6 ? { sf: 1e4 + rand() * 4e5 } : {}) });
    else if (v < 0.64) out.push({ m, kind: "delivered", ...(rand() < 0.7 ? { party } : {}), ...(rand() < 0.8 ? { use: pick(USES4) ?? "retail" } : {}), ...(rand() < 0.85 ? { floors: rand() < 0.15 ? ri(60, 140) : ri(1, 40) } : {}) });
    else if (v < 0.76) out.push({ m, kind: "default", ...(rand() < 0.85 ? { party: `${pick(PARTIES)} / ${pick(["First Harbor Bank", "Cordage Debt"])}` } : {}), ...(rand() < 0.6 ? { outcome: pick(["deed in lieu; the bank took title", "foreclosed on", "the lender took it"]) } : {}) });
    else if (v < 0.82) out.push({ m, kind: "demolished" });
    else if (v < 0.87) out.push({ m, kind: "converted", ...(rand() < 0.7 ? { use: pick(USES4) ?? "office" } : {}), ...(rand() < 0.6 ? { sf: 2e4 + rand() * 3e5 } : {}), ...(rand() < 0.5 ? { outcome: "its owner is turning the offices into flats" } : {}) });
    else if (v < 0.92) out.push({ m, kind: "major-lease", ...(rand() < 0.7 ? { party } : {}), ...(rand() < 0.7 ? { sf: 1e4 + rand() * 1e5 } : {}) });
    else if (v < 0.96) out.push({ m, kind: "planning", ...(rand() < 0.5 ? { outcome: "rezoned for towers" } : {}) });
    else out.push({ m, kind: "tenant-out", ...(rand() < 0.7 ? { party } : {}) });
    m += rand() < 0.4 ? ri(0, 6) : ri(6, 40);
  }
  return out;
}

function prepPaper(x) {
  const me = E.firmShort(x);
  const M = (x.month = ri(30, 260));
  const log = (x.propertyLog ??= {});
  const held = Object.keys(x.holdings ?? {});
  // the player's block: the deeds that share one of the player's
  const block = held.flatMap((b) => { const r = parcels[b]; return r ? bbls.filter((o) => o !== b && parcels[o].district === r.district && parcels[o].block === r.block).slice(0, 4) : []; });
  // a station's neighbourhood: the deeds near one site
  const site = pick(bbls), here = parcels[site].centroid;
  const near = bbls.filter((b) => { const c = parcels[b].centroid; return Math.hypot((c[0] - here[0]) * 84000, (c[1] - here[1]) * 110540) < 260; }).slice(0, 14);
  const deeds = [...new Set([...held, ...block, ...near, ...Array.from({ length: 50 }, () => pick(bbls))])];
  for (const b of deeds) if (rand() < 0.85) log[b] = [...(log[b] ?? []), ...history(x, me, Math.max(0, M - 160 - ri(0, 60)), M)];
  // recent cranes and defaults next door, and a district's burst of building
  for (const b of block) if (rand() < 0.6) (log[b] ??= []).push(rand() < 0.5 ? { m: M - ri(0, 20), kind: "build-start", party: pick(PARTIES), use: parcels[b].class, floors: ri(3, 30), ...(rand() < 0.5 ? { sf: 5e4 } : {}) } : { m: M - ri(0, 20), kind: "default", outcome: pick(["deed in lieu; the bank took title", "foreclosed"]) });
  const hotD = parcels[pick(bbls)].district;
  for (const b of bbls.filter((o) => parcels[o].district === hotD).slice(0, ri(0, 8))) (log[b] ??= []).push({ m: M - ri(0, 34), kind: "build-start", party: pick(PARTIES), floors: ri(3, 20) });
  // comps: some the log already has, some new
  const comps = (x.comps ??= []);
  const comp = (o) => ({ cls: "office", sf: 1e4, psf: 300, capRate: 0.06, distress: undefined, offMarket: undefined, ...o });
  for (const [b, l] of Object.entries(log).slice(0, 12)) {
    const t = l.find((e) => e.kind === "trade" && e.amount);
    if (t && rand() < 0.5) comps.push(comp({ m: t.m, bbl: b, address: parcels[b]?.address ?? "", price: t.amount, buyer: t.party ?? "x", seller: "y", ...(rand() < 0.3 ? { distress: true } : {}) }));
  }
  for (let i = 0; i < 6; i++) { const b = pick(bbls); comps.push(comp({ m: M - ri(0, 30), bbl: b, address: parcels[b].address, price: Math.round(1e6 + rand() * 9e6), buyer: pick(PARTIES), seller: pick(PARTIES), ...(rand() < 0.3 ? { distress: true } : rand() < 0.3 ? { offMarket: true } : {}) })); }
  // a buyer on a spree
  if (rand() < 0.5) for (let i = 0; i < ri(6, 12); i++) { const b = pick(bbls); (log[b] ??= []).push({ m: M - ri(0, 22), kind: "trade", party: "Kestrel Equity", amount: Math.round(1e6 + rand() * 5e6), ...(rand() < 0.5 ? { outcome: "distress sale" } : {}) }); }
  // the player's exits, and what came after
  for (let i = 0; i < 6; i++) {
    const b = pick(bbls), soldM = M - ri(3, 80), price = Math.round(5e5 + rand() * 8e6);
    x.exits.push({ bbl: b, address: rand() < 0.5 ? "" : parcels[b].address, boughtM: soldM - 30, soldM, price, basis: price * 0.8, gain: price * 0.2 });
    const v = rand();
    (log[b] ??= []).push(v < 0.25 ? { m: soldM + ri(5, 40), kind: "delivered", floors: ri(3, 30), use: "office", ...(rand() < 0.5 ? { party: pick(PARTIES) } : {}) }
      : v < 0.5 ? { m: soldM + ri(1, 70), kind: "trade", party: pick(PARTIES), amount: Math.round(price * (1.5 + rand())) }
        : v < 0.7 ? { m: soldM + ri(1, 40), kind: "default", outcome: "deed in lieu; the bank took title" }
          : { m: soldM + ri(1, 40), kind: "trade", party: pick(PARTIES), amount: Math.round(price * (0.4 + rand() * 0.5)) });
    if (rand() < 0.3) log[b].push({ m: soldM + ri(1, 60), kind: "trade", party: pick(PARTIES), amount: Math.round(price * 2) });
  }
  // the firms: failed, spun out, taken over, and their year-end equity
  const rs = x.rivals ?? [];
  rs.forEach((r, i) => {
    r.bornM = Math.max(0, M - ri(10, 200));
    const v = rand();
    if (v < 0.25) { r.failedM = M - ri(0, 70); if (rand() < 0.5) r.distributed = 1e7 * rand(); if (rand() < 0.5) r.taxPaid = 1e6 * rand(); if (rand() < 0.15) r.takenOverBy = rs[0].id; }
    else if (v < 0.5 && i > 0) { const p = rs[ri(0, i - 1)]; r.spawnedFrom = { firmId: p.id, firmName: p.name }; }
    if (rand() < 0.2 && i > 0) r.name = rs[0].name === r.name ? r.name : (rand() < 0.5 ? "Kestrel Equity" : r.name);
    r.eqHist = Array.from({ length: Math.floor(M / 12) + 1 }, (_, y) => [y, Math.round(1e7 * (1 + i * rand()) * (1 + y * (rand() - 0.3)))]).filter(() => rand() < 0.95);
  });
  x.nwHistory = Array.from({ length: M + 1 }, (_, m) => (x.nwHistory?.[m] ?? 4e7) * (1 + m * 0.01 * (rand() - 0.2)));
  // swans, lines, rezonings
  x.swanLog = Array.from({ length: ri(0, 4) }, (_, i) => ({ m: M - 12 * ri(1, 11) - (rand() < 0.3 ? ri(1, 11) : 0), family: "use", key: `k${i}`, dir: 1, mult: 1.1, glideM: ri(12, 90), title: `The ${["remote work", "port", "campus"][i % 3]} shift` }));
  x.econ.blackSwans = [...(x.econ.blackSwans ?? []), ...Array.from({ length: ri(0, 3) }, () => ({ m: M - 12 * ri(1, 15), kind: "fire", size: 1, sf: 1e5, ...(rand() < 0.8 ? { title: "The warehouse fire" } : {}), ...(rand() < 0.6 ? { bbls: [pick(bbls)] } : {}) }))];
  x.lines = [{ id: "L1", cx: 0, cy: 0, name: "Fulton", annM: M - ri(20, 100), openM: M + ri(-30, 30), pts: 1, ...(rand() < 0.5 ? { siteBbl: site } : { bbl: site }), ...(rand() < 0.5 ? { kind: pick(["station", "park", "bridge"]) } : {}) }];
  for (const b of near) for (let k = 0; k < ri(0, 3); k++) (log[b] ??= []).push({ m: x.lines[0].annM + ri(-40, 40), kind: rand() < 0.6 ? "trade" : "build-start", party: pick(PARTIES), amount: 1e6 });
  x.zoneLog = { ...(x.zoneLog ?? {}), [hotD]: { m: M - ri(10, 80), dir: rand() < 0.5 ? 1 : -1, adj: 1 } };
  // the market ten years back, the queue, the absorption
  const h = x.econ.history, last = h[h.length - 1];
  const len = pick([40, 70, 130]);
  x.econ.history = Array.from({ length: len }, (_, i) => {
    const f = 0.6 + (i / len) * rand() * 1.2;
    const by = (o) => Object.fromEntries(["office", "retail", "multifamily", "industrial"].map((k) => [k, (o?.[k] ?? 1e6) * (0.6 + rand() * 0.9)]));
    return { ...last, q: M - len + i, jobs: (last.jobs ?? 1e5) * f, population: rand() < 0.8 ? (last.population ?? 3e5) * f : undefined,
      occupied: rand() < 0.95 ? by(last.occupied ?? last.stock) : undefined, stock: by(last.stock), ...(rand() < 0.7 ? { vac: by({ office: 0.1, retail: 0.1, multifamily: 0.05, industrial: 0.07 }) } : {}) };
  });
  const st = x.econ.history.at(-1).stock;
  x.econ.deliveryQueue = Array.from({ length: ri(0, 8) }, (_, i) => ({ id: `p${i}`, source: "rival", startM: M - 10, deliverM: M + ri(-2, 22), status: rand() < 0.85 ? "active" : "stalled",
    sfByUse: { [pick(["office", "retail", "multifamily", "industrial"])]: (st.office ?? 1e6) * rand() * 0.08 } }));
  for (const k of ["office", "retail", "multifamily", "industrial"]) x.econ.absorb12[k] = (st[k] ?? 1e6) * (rand() * 0.12 - 0.03);
  // the banks, the tenants, the tall jobs, the landmarks
  x.bankFails = Array.from({ length: ri(0, 3) }, (_, i) => ({ lender: ["Harbor Savings", "Cordage Life", "Union Conduit"][i], kind: ["bank", "life", "conduit"][i], m: M - ri(0, 130),
    book: 1e8 * rand(), delinq: 0.3 * rand(), yours: rand() < 0.4 ? 5e6 * rand() : 0, ...(rand() < 0.4 ? { reopenedM: M - ri(0, 10) } : {}),
    ...(rand() < 0.6 ? { sold: ri(1, 9), soldFace: 4e7 * rand(), ...(rand() < 0.8 ? { soldAsk: 2e7 * rand() } : {}) } : {}) }));
  x.tenantMoves = Array.from({ length: ri(0, 8) }, () => {
    const kind = pick(["walk", "leave", "sign"]);
    return { m: M - ri(0, 14), kind, sf: 5e3 + rand() * 6e4, who: pick(["Acme Law", "Pinnacle Bank", "Halvorsen Capital"]),
      ...(kind !== "walk" ? { bbl: rand() < 0.8 && held.length ? pick(held) : pick(bbls) } : {}), ...(kind === "leave" && rand() < 0.5 ? { to: "Midtown" } : {}), ...(kind === "walk" && rand() < 0.7 ? { pts: ri(1, 9) } : {}) };
  });
  for (const j of x.cityJobs ?? []) if (rand() < 0.3) j.floors = 150;
  for (const d of Object.values(x.developments ?? {})) if (rand() < 0.3) d.floors = 150;
  for (const l of Object.values(log)) for (const e of l) if (e.kind === "demolished" && rand() < 0.3) (x.landmarks ??= {})[pick(Object.keys(log))] = 1;
}

export default {
  // (story, month) on the paper's own stories, at this month, a year on and before the story's month
  storyRank: {
    read: true, noWhy: true, copies: 2,
    ts: (s, [st, m]) => E.storyRank(st, m),
    cases: (s) => E.writePaper(s, parcels).stories.slice(0, 12).flatMap((st) => [[st, s.month], [st, s.month + 12], [st, st.m - 3]]),
    prep: prepPaper,
  },
  writePaper: {
    read: true, noWhy: true, copies: 6,
    ts: (s) => E.writePaper(s, parcels),
    cases: () => [[]],
    prep: prepPaper,
    // which stories a state printed (their kinds), so a run shows the branches it reached
    tag: (r) => `${r.stories.length} stories, ${r.almanac.length} almanac, ${r.numbers.filter((x) => x.flag).length} flagged`.replace(/\d+ stories/, (t) => (parseInt(t) ? "some stories" : "no stories")).replace(/\d+ almanac/, (t) => (parseInt(t) ? "almanac" : "no almanac")).replace(/\d+ flagged/, (t) => (parseInt(t) ? "records" : "no records")),
  },
};
