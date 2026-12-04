// WHO ARE THE BUYERS, AND WHAT MAKES THEM BID WHAT THEY BID? (BUYERS_HANDOFF.md,
// COMPETITORS_REBUILD_PLAN.md step 0). Read only: no engine change, no state
// written back. Builds on tools/buyer-variety.mjs.
//
// For each town (CITIES seeds x SIZES sizes) it runs MONTHS months and reports:
//   1. INVENTORY    every living firm: style, profile, sheet, the parameters a
//                   bid reads (paramsOf, bidderOf, builderMargin, firmOutlook), its
//                   money and its book; by style, and how much one style's
//                   firms differ; whether a firm's sheet matches its own book
//   2. TRAITS       on a fixed set of deals (let, half-empty, empty, worn
//                   buildings of each class, vacant lots), each trait moved to
//                   1 and to 100 on every firm with a sheet: how far its own
//                   number (maxPrice / landMaxPrice) moves, and how often the
//                   move puts it in or out of the room
//   3. ROOM         for every building deal and every living firm, the first
//                   gate of bidRound that keeps it out, by style
//   4. PLAN         which plan each bidder is pricing: the income, or the
//                   builder's land floor max(V, v.land); rooms where every
//                   bidder sits on that one shared number
//   5. HEADROOM     each bid against its bidder's walk-away; what today's
//                   counter rule (actions.ts counterBid) answers to +1..+20%
//   6. HOLDERS      the private register: kinds, tiers, what a holder's floor
//                   and exit hazard are built from
//
//   pnpm engine && node tools/buyer-personalities.mjs
//   CITIES=3 SIZES=town,city,metro MONTHS=24 N=80 (defaults)
//   OUT=path.json also writes the raw tables
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const E = await import(process.env.ENGINE ? join(process.cwd(), process.env.ENGINE) : join(ROOT, "test", ".engine.mjs"));
const { loadCity } = await import(join(ROOT, "test", "city.mjs"));
const MONTHS = Number(process.env.MONTHS ?? 24), N = Number(process.env.N ?? 80);
const CITIES = Number(process.env.CITIES ?? 3);
const SIZES = (process.env.SIZES ?? "town,city,metro").split(",");

const q = (a, p) => { const b = [...a].filter(Number.isFinite).sort((x, y) => x - y); return b.length ? b[Math.floor(p * (b.length - 1))] : NaN; };
const pct = (x, d = 1) => Number.isFinite(x) ? (x * 100).toFixed(d) + "%" : "—";
const f2 = (x) => Number.isFinite(x) ? x.toFixed(2) : "—";
const M = (x) => Number.isFinite(x) ? (Math.abs(x) >= 1e6 ? (x / 1e6).toFixed(1) + "M" : Math.round(x / 1e3) + "K") : "—";
const inc = (o, k, v = 1) => { o[k] = (o[k] ?? 0) + v; };
const BUILT = ["office", "retail", "multifamily", "industrial"];
// The margin column is the firm's own build margin (plans.ts builderMargin, the
// number its land bid and start test read) on one reference scheme: flats, two
// years in the ground ([S~] Census Survey of Construction: buildings of 5+
// units take about 16-22 months from start to completion), exiting at the
// town's flats cap, before tax and upkeep (zero: a reference, not a site).
// It replaced the style-band firmMargin, which nothing in the engine read.
const MARGIN_SCHEME = (g) => ({ use: "multifamily", years: 2, exitYield: E.capForSpread(g.econ, "multifamily"), tax: 0, upkeep: { leaseShare: 0, load: 0, locG: 0 } });

const raw = { towns: [] };
const ALL = { firms: [], traits: {}, gates: {}, plans: { income: 0, landFloor: 0, rooms: 0, allLand: 0, distinct: [] }, gaps: { b: [], l: [] }, counters: {}, holders: [] };

for (const size of SIZES) for (let ci = 0; ci < CITIES; ci++) {
  process.env.BW_SIZE = size;
  const c = loadCity(ci, E.normalizeParcels);
  let g = E.firstListings(E.newGame(7919 + ci, c.parcels), c.parcels, c.bbls);
  const t0 = Date.now();
  for (let m = 0; m < MONTHS; m++) g = E.advanceQuarter(g, c.parcels, c.bbls, c.adjacency);
  const P = c.parcels;
  const live = E.livingRivals(g);
  const town = { size, city: ci, month: g.month, firms: live.length, secs: (Date.now() - t0) / 1000 };
  raw.towns.push(town);
  console.error(`${size} #${ci}: ${live.length} firms at month ${g.month} (${town.secs.toFixed(0)}s)`);

  // ------------------------------------------------------------ 1. inventory
  const recs = c.bbls.map((b) => E.resolveRec(P, g, b)).filter(Boolean);
  const anyBld = recs.find((r) => r.class !== "land" && r.bldgArea > 20000);
  for (const r of live) {
    const p = E.paramsOf(r);
    const b = anyBld ? E.bidderOf(g, r, anyBld) : {};
    const book = {};
    for (const bbl of r.bbls) { const rec = P[bbl]; if (rec) inc(book, rec.class); }
    const nb = r.bbls.length;
    const top = Object.entries(book).sort((x, y) => y[1] - x[1])[0]?.[0];
    // the class the sheet likes most (built classes only), against the class it owns most
    const clsTrait = { office: "office", multifamily: "residential", retail: "retail", industrial: "industrial" };
    const favourite = r.sheet ? BUILT.slice().sort((x, y) => r.sheet[clsTrait[y]] - r.sheet[clsTrait[x]])[0] : undefined;
    ALL.firms.push({
      town: `${size}#${ci}`, id: r.id, name: r.name, style: r.style, profile: r.profile ?? "", sheet: !!r.sheet,
      build: p.build, classes: p.classes ? p.classes.join("/") : "all", maxLtv: p.maxLtv, holdM: p.holdM,
      lease: p.care?.lease ?? 1, capex: p.care?.capex ?? 1, hurdle: p.hurdle, patience: p.patience,
      eqPrem: b.eqPrem, ltvCap: b.ltvCap, fileSpread: b.fileSpread, lean: b.lean, builds: b.builds,
      margin: E.builderMargin(g, r, MARGIN_SCHEME(g)), deals: r.sheet ? E.dealsPerYear(r.sheet) : Infinity,
      cash: r.cash, aum: r.aum ?? 0, debt: r.debt, equity: Math.max(0, (r.aum ?? 0) - r.debt + r.cash),
      ticket: E.minTicket(r), nb, book, top, favourite,
      fund: r.fundSize ? { size: r.fundSize, endM: r.fundEndM, deployed: r.fundDeployed } : null,
      rules: r.rules ?? [], quirks: r.quirks ?? [],
      sheetVals: r.sheet ? { ...r.sheet } : null,
    });
  }

  // -------------------------------------------------- deals: a fixed set
  const views = [];
  for (const rec of recs) {
    if (rec.class === "land" || !(rec.bldgArea > 20000) || g.holdings[rec.bbl]) continue;
    const ask = E.marketAppraisal(g, rec, rec.bbl, undefined, P);
    const v = E.dealView(g, rec, rec.bbl, ask);
    if (!v) continue;
    const occ = v.stabPre > 0 ? v.noiPre / v.stabPre : 1;
    const kind = v.cond === "worn" || v.cond === "obsolete" ? "worn" : occ >= 0.9 ? "let" : occ >= 0.4 ? "half-empty" : "empty";
    views.push({ rec, ask, v, kind });
  }
  // up to N/4 of each kind, spread over the classes
  const pick = [];
  for (const kind of ["let", "half-empty", "empty", "worn"]) {
    const xs = views.filter((x) => x.kind === kind);
    const byCls = BUILT.map((k) => xs.filter((x) => x.rec.class === k));
    for (let i = 0; pick.filter((x) => x.kind === kind).length < N / 4 && i < 50; i++) for (const ys of byCls) if (ys[i]) pick.push(ys[i]);
  }
  const lots = recs.filter((r) => r.class === "land" && r.lotArea > 3000 && !g.holdings[r.bbl]).slice(0, Math.ceil(N / 4))
    .map((rec) => ({ rec, ask: E.marketAppraisal(g, rec, rec.bbl, undefined, P), kind: "lot" }));
  town.deals = Object.fromEntries(["let", "half-empty", "empty", "worn"].map((k) => [k, pick.filter((x) => x.kind === k).length]));
  town.deals.lot = lots.length;

  // ------------------------------------------------------------ 2. traits
  // Each trait to 1 and to 100, every firm with a sheet, on a subset of deals.
  const sheeted = live.filter((r) => r.sheet);
  const sub = [...pick.filter((_, i) => i % 3 === 0), ...lots.filter((_, i) => i % 2 === 0)];
  const tkeys = E.TRAITS.map((t) => t.key);
  const numOf = (r, d) => {
    if (d.kind === "lot") return E.landMaxPrice(g, r, d.rec);
    const st = E.paramsOf(r);
    if (st.classes && !st.classes.includes(d.rec.class)) return 0;
    return E.maxPrice(g.econ, d.v, E.bidderOf(g, r, d.rec), E.beliefSignals(g, r)).max;
  };
  const inRoom = (r, d) => {
    const st = E.paramsOf(r);
    if (st.classes && !st.classes.includes(d.rec.class)) return false;
    return E.fitOf(g, P, r, d.rec, false) > 0;
  };
  for (const r of sheeted) {
    const base = sub.map((d) => ({ max: numOf(r, d), room: inRoom(r, d) }));
    for (const k of tkeys) {
      const T = (ALL.traits[k] ??= { moves: [], flips: 0, n: 0, moved: 0 });
      for (const val of [1, 100]) {
        const r2 = { ...r, sheet: { ...r.sheet, [k]: val } };
        sub.forEach((d, i) => {
          const m2 = numOf(r2, d), m1 = base[i].max;
          const rm2 = inRoom(r2, d);
          T.n++;
          if (rm2 !== base[i].room) T.flips++;
          if (m1 > 0 || m2 > 0) {
            const mv = Math.abs(m2 - m1) / Math.max(m1, m2);
            T.moves.push(mv);
            if (mv > 0.005) T.moved++;
          }
        });
      }
    }
  }
  // the committee's misread: a fresh hash per firm, deed and month
  const mis = [];
  for (const r of sheeted) for (const d of pick.slice(0, 10)) for (const m of [g.month, g.month + 1]) mis.push(E.misreadShare(r.sheet, `${r.id}:${d.rec.bbl}:${m}`));
  ALL.mis = (ALL.mis ?? []).concat(mis);

  // ------------------------------------------------------------ 3. room gates
  // bidRound's own gates, in its own order, for a listing at the appraisal.
  for (const d of pick) {
    const li = { bbl: d.rec.bbl, ask: d.ask };
    const floor = E.purseFloor(li);
    const seller = E.ownerOf(g, d.rec.bbl);
    for (const r of live) {
      const G = (ALL.gates[r.style] ??= {});
      const out = (why) => { inc(G, why); };
      if (r === seller) { out("is the seller"); continue; }
      if (r.stressMs || r.failedM !== undefined || r.homeBy !== undefined) { out("stressed/failing"); continue; }
      const st = E.paramsOf(r);
      if (st.classes && !st.classes.includes(d.rec.class)) { out("class not in mandate"); continue; }
      if (E.dealRoom(g, r, d.rec.bbl) <= 0) { out("team full (dealRoom)"); continue; }
      if (li.ask < E.minTicket(r)) { out("under its ticket"); continue; }
      if (r.sheet && E.fitOf(g, P, r, d.rec, false) <= 0) { out("sheet says no (fitOf)"); continue; }
      const b = E.bidderOf(g, r, d.rec);
      const { max } = E.maxPrice(g.econ, d.v, b, E.beliefSignals(g, r));
      if (!(max > 0)) { out("values it at 0"); continue; }
      const afford = E.affordable(g, P, r, d.v, b);
      if (afford < floor && afford < max) { out("cannot fund the floor"); continue; }
      const bid = Math.min(max, afford);
      const debt = Math.min(d.v.debtA, b.ltvCap) * bid;
      const aumAfter = (r.aum ?? 0) + bid;
      const reserve = Math.max(500_000 * E.dollarLevel(g.econ), Math.max(0, r.cash) * 0.05);
      const short = Math.max(0, bid * 1.02 - debt + reserve - (r.cash - E.contractedEquity(g, P, r, d.rec.bbl)));
      const draw = Math.max(0, short - E.callForShort(g, r, short));
      if (aumAfter > 0 && (r.debt + debt + draw) / aumAfter > st.maxLtv - E.disciplineCushion(r)) { out("over its leverage ceiling"); continue; }
      if (debt > 0 && !E.deskWithRoom(g, r.id, debt, false)) { out("no lender desk with room"); continue; }
      // value under the ask is still a bid (evidence), but it will not win at the appraisal
      out(max < d.ask * 0.9 ? "bids, under 90% of ask" : "bids, near or over ask");
    }
  }

  // ------------------------------------------------- 4/5. plan and headroom
  const rounds = pick.map((d) => ({ d, rd: E.bidRound(g, P, d.rec, { bbl: d.rec.bbl, ask: d.ask, raw: true }) }));
  for (const { d, rd } of rounds) {
    if (!rd.bids.length) continue;
    ALL.plans.rooms++;
    let onLand = 0;
    for (const bd of rd.bids) {
      const b = E.bidderOf(g, bd.r, d.rec);
      const inc0 = E.valueTo(g.econ, d.v, { ...b, builds: false }, E.beliefSignals(g, bd.r)).V;
      const land = b.builds && d.v.land >= inc0;
      if (land) { ALL.plans.landFloor++; onLand++; } else ALL.plans.income++;
      ALL.gaps.b.push({ gap: E.walkOf(bd) / bd.bid - 1, style: bd.r.style, n: rd.bids.length, kind: d.kind });
    }
    if (onLand === rd.bids.length && rd.bids.length > 1) ALL.plans.allLand++;
    ALL.plans.distinct.push(new Set(rd.bids.map((b) => Math.round(b.bid / 1000))).size / rd.bids.length);
    // after best and final (finalRound, the player's own sale): the leader's room left
    if (rd.bids.length) {
      const xs = rd.bids.map((b) => ({ b, price: b.bid, walk: E.walkOf(b), dropped: false }));
      const lead = E.finalRound(xs, 3).find((x) => !x.dropped);
      if (lead) (ALL.postFinal ??= []).push(lead.walk / lead.price - 1);
    }
    // today's counter rule, on the top bid and on every bid
    rd.bids.forEach((bd, i) => {
      const walk = E.walkOf(bd);
      for (const up of [0.01, 0.03, 0.05, 0.10, 0.20]) {
        const px = bd.bid * (1 + up), lim = Math.max(bd.bid, walk);
        for (const key of i === 0 ? ["top", "all"] : ["all"]) {
          const C = ((ALL.counters[key] ??= {})[up] ??= { accept: 0, final: 0, walk: 0 });
          if (px <= lim) C.accept++; else if (px <= lim * 1.05) C.final++; else C.walk++;
        }
      }
    });
  }
  for (const d of lots) {
    let rd;
    try { rd = E.landBidRound(g, P, d.rec, { bbl: d.rec.bbl, ask: d.ask }, true); } catch { continue; }
    for (const bd of rd.bids) ALL.gaps.l.push({ gap: E.walkOf(bd) / bd.bid - 1, style: bd.r.style, n: rd.bids.length, kind: "lot" });
  }

  // ------------------------------------------------------------ 6. holders
  const reg = E.register(g, P);
  for (const h of reg) {
    const n = E.holdingsOf(g, P, h.id).length;
    const sh = E.holderSheet(g, h);
    const prof = E.sellerProfile(h.kind);
    ALL.holderKeys ??= Object.keys(h);
    ALL.holders.push({ town: `${size}#${ci}`, kind: h.kind, tier: h.tier, since: h.since, n, floor: prof.floor, patience: prof.patience, dawdle: prof.dawdle, ...sh });
  }
  town.holders = reg.length;
}

// ===================================================================== report
const out = [];
const say = (s = "") => { out.push(s); console.log(s); };
say(`# Buyer personalities probe — ${new Date().toISOString().slice(0, 10)}`);
say(`towns: ${raw.towns.map((t) => `${t.size}#${t.city} (${t.firms} firms, ${t.holders} holders, month ${t.month})`).join(" · ")}`);

say(`\n## 1. Inventory: who the firms are (${ALL.firms.length} firm-towns)`);
const styles = [...new Set(ALL.firms.map((f) => f.style))].sort((a, b) => ALL.firms.filter((f) => f.style === b).length - ALL.firms.filter((f) => f.style === a).length);
say(`| style | firms | share | sheet | builds | eqPrem p10-p90 | maxLtv p10-p90 | lease p10-p90 | hold yrs p10-p90 | margin p10-p90 | lean p10-p90 | deals/yr med | equity med |`);
say(`|---|---|---|---|---|---|---|---|---|---|---|---|---|`);
const rng2 = (xs, f = f2) => `${f(q(xs, 0.1))}–${f(q(xs, 0.9))}`;
for (const st of styles) {
  const fs = ALL.firms.filter((f) => f.style === st);
  say(`| ${st} | ${fs.length} | ${pct(fs.length / ALL.firms.length, 0)} | ${pct(fs.filter((f) => f.sheet).length / fs.length, 0)} | ${pct(fs.filter((f) => f.build > 0).length / fs.length, 0)} | ${rng2(fs.map((f) => f.eqPrem))} | ${rng2(fs.map((f) => f.maxLtv))} | ${rng2(fs.map((f) => f.lease))} | ${rng2(fs.map((f) => f.holdM / 12), (x) => x.toFixed(0))} | ${rng2(fs.map((f) => f.margin), (x) => pct(x, 0))} | ${rng2(fs.map((f) => f.lean))} | ${q(fs.map((f) => f.deals).filter(Number.isFinite), 0.5)} | ${M(q(fs.map((f) => f.equity), 0.5))} |`);
}
const byTown = {};
for (const f of ALL.firms) (byTown[f.town] ??= []).push(f);
say(`\nper town (size#city): firms · builders (build > 0) · styles`);
for (const [t, fs] of Object.entries(byTown)) {
  const ct = {};
  for (const f of fs) inc(ct, f.style);
  say(`- ${t}: ${fs.length} firms · ${fs.filter((f) => f.build > 0).length} build · ${Object.entries(ct).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ")}`);
}
const named = ALL.firms.filter((f) => /\bHomes\b/.test(f.name ?? ""));
say(`\nfirms named "...Homes": ${named.length} (${[...new Set(named.map((f) => f.name))].slice(0, 8).join(", ")})`);
const sh = ALL.firms.filter((f) => f.sheet && f.nb >= 3 && f.top && f.top !== "land");
const mism = sh.filter((f) => f.favourite && f.favourite !== f.top);
say(`sheet against book (firms with a sheet and 3+ buildings): the class its sheet likes most is NOT the class it owns most in ${mism.length} of ${sh.length} (${pct(mism.length / Math.max(1, sh.length), 0)})`);
for (const f of mism.slice(0, 6)) say(`  - ${f.name} (${f.style}/${f.profile}): sheet favours ${f.favourite}; owns ${Object.entries(f.book).map(([k, v]) => `${v} ${k}`).join(", ")}`);
const prof = {};
for (const f of ALL.firms.filter((f) => f.sheet)) inc(prof, `${f.style}→${f.profile}`);
say(`style → profile: ${Object.entries(prof).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(" · ")}`);
say(`firms with a fund vehicle: ${ALL.firms.filter((f) => f.fund).length} of ${ALL.firms.length}`);

say(`\n## 2. What each trait does to a firm's own number`);
say(`Each trait set to 1 and to 100 on every firm with a sheet, on a fixed set of let / half-empty / empty / worn buildings and vacant lots. "moves" = |change in maxPrice| over the larger; "room flips" = the change put the firm in or out of the room (mandate, fitOf).`);
say(`| trait | median move | p90 move | share of cases moved >0.5% | room flips |`);
say(`|---|---|---|---|---|`);
const tr = Object.entries(ALL.traits).sort((a, b) => q(b[1].moves, 0.9) - q(a[1].moves, 0.9));
for (const [k, T] of tr) say(`| ${k} | ${pct(q(T.moves, 0.5))} | ${pct(q(T.moves, 0.9))} | ${pct(T.moved / Math.max(1, T.n))} | ${pct(T.flips / Math.max(1, T.n))} |`);
const deco = tr.filter(([, T]) => T.moved / Math.max(1, T.n) < 0.01 && T.flips / Math.max(1, T.n) < 0.01).map(([k]) => k);
say(`decoration (moves no bid and no room on any tested deal): ${deco.join(", ") || "none"}`);
say(`the committee's misread (misreadShare, a fresh hash per firm, deed and month): p10 ${pct(q(ALL.mis, 0.1))} · median ${pct(q(ALL.mis, 0.5))} · p90 ${pct(q(ALL.mis, 0.9))}`);

say(`\n## 3. Who reaches a building's room, and the gate that stops the rest`);
say(`Every living firm, every sampled building listed at its appraisal; the first of bidRound's gates it fails.`);
const gateNames = [...new Set(Object.values(ALL.gates).flatMap((G) => Object.keys(G)))];
say(`| style | ${gateNames.join(" | ")} |`);
say(`|---|${gateNames.map(() => "---").join("|")}|`);
for (const st of styles) {
  const G = ALL.gates[st] ?? {};
  const tot = Object.values(G).reduce((a, b) => a + b, 0) || 1;
  say(`| ${st} | ${gateNames.map((k) => (G[k] ? pct(G[k] / tot, 0) : "")).join(" | ")} |`);
}

say(`\n## 4. Which plan each bidder prices`);
say(`building bids: ${ALL.plans.income} on the income, ${ALL.plans.landFloor} on the builder's land floor max(V, v.land) — ${pct(ALL.plans.landFloor / Math.max(1, ALL.plans.income + ALL.plans.landFloor))}`);
say(`rooms of 2+ where every bidder sits on the one shared land number: ${ALL.plans.allLand} of ${ALL.plans.rooms}`);
say(`distinct bids per bidder in a room (rounded to $1K): median ${pct(q(ALL.plans.distinct, 0.5), 0)}, p10 ${pct(q(ALL.plans.distinct, 0.1), 0)}`);

say(`\n## 5. Each bid against its bidder's walk-away`);
for (const [lab, xs] of [["buildings", ALL.gaps.b], ["vacant lots", ALL.gaps.l]]) {
  const gs = xs.map((x) => x.gap);
  say(`${lab} (${xs.length} bids): p10 ${pct(q(gs, 0.1))} · p25 ${pct(q(gs, 0.25))} · median ${pct(q(gs, 0.5))} · p75 ${pct(q(gs, 0.75))} · p90 ${pct(q(gs, 0.9))} · under 1%: ${pct(gs.filter((x) => x < 0.01).length / Math.max(1, gs.length))}; bidders per room median ${q(xs.map((x) => x.n), 0.5)}`);
  const bySt = {};
  for (const x of xs) (bySt[x.style] ??= []).push(x.gap);
  say(`  by style: ${Object.entries(bySt).sort((a, b) => b[1].length - a[1].length).map(([k, v]) => `${k} ${v.length} (med ${pct(q(v, 0.5))})`).join(" · ")}`);
}
if (ALL.gaps.b.length) {
  const byK = {};
  for (const x of ALL.gaps.b) (byK[x.kind] ??= []).push(x.gap);
  say(`  buildings by kind: ${Object.entries(byK).map(([k, v]) => `${k} ${v.length} (med ${pct(q(v, 0.5))})`).join(" · ")}`);
}
say(`after best and final (finalRound) the leader's walk-away over its price: median ${pct(q(ALL.postFinal ?? [], 0.5))} · p75 ${pct(q(ALL.postFinal ?? [], 0.75))} · at 0: ${pct((ALL.postFinal ?? []).filter((x) => x <= 0.0005).length / Math.max(1, (ALL.postFinal ?? []).length))} of ${(ALL.postFinal ?? []).length} rooms`);
say(`today's counter rule (counterBid) on the top bid of each room — share of answers:`);
say(`| counter over the bid | top bid: accept / "final" / walk | any bid: accept / "final" / walk |`);
say(`|---|---|---|`);
const cell = (C) => { const t = C.accept + C.final + C.walk || 1; return `${pct(C.accept / t, 0)} / ${pct(C.final / t, 0)} / ${pct(C.walk / t, 0)}`; };
for (const up of Object.keys(ALL.counters.all ?? {})) say(`| +${(up * 100).toFixed(0)}% | ${cell(ALL.counters.top[up])} | ${cell(ALL.counters.all[up])} |`);

say(`\n## 6. Private holders`);
const hk = {};
for (const h of ALL.holders) (hk[`${h.kind}`] ??= []).push(h);
say(`| kind | holders | major/middle/small | buildings med (max) | floor (share of ask) | patience | dawdle/mo | readiness p10-p90 | attachment p10-p90 |`);
say(`|---|---|---|---|---|---|---|---|---|`);
for (const [k, hs] of Object.entries(hk).sort((a, b) => b[1].length - a[1].length)) {
  const tiers = ["major", "middle", "small"].map((t) => hs.filter((h) => h.tier === t).length).join("/");
  say(`| ${k} | ${hs.length} | ${tiers} | ${q(hs.map((h) => h.n), 0.5)} (${Math.max(...hs.map((h) => h.n))}) | ${hs[0].floor} | ${hs[0].patience} | ${hs[0].dawdle} | ${q(hs.map((h) => h.readiness), 0.1)}–${q(hs.map((h) => h.readiness), 0.9)} | ${q(hs.map((h) => h.attachment), 0.1)}–${q(hs.map((h) => h.attachment), 0.9)} |`);
}
say(`A holder record carries: ${(ALL.holderKeys ?? []).join(", ")} — no basis, no debt, no heirs, no deadline, no income need. Its floor is its kind's row; readiness and attachment are hashes (±25 around the kind's centre).`);

if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify({ raw, firms: ALL.firms, holders: ALL.holders }, null, 1));
if (process.env.MD) writeFileSync(process.env.MD, out.join("\n") + "\n");
