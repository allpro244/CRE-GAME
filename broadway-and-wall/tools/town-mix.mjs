// WHO OWNS THE TOWN, AGAINST WHAT THE DATA SAYS (step 2b of
// COMPETITORS_REBUILD_PLAN.md §9; the tables are src/engine/composition.ts).
//
// For each map size it prints:
//   - the opening stock and the firm count CBP gives it, capped under the
//     street's ceiling less the builders the town opens with;
//   - the target split of the stock: firms by kind (seats, share of firm
//     value, expected deeds, book and equity per firm) and holders by type;
//   - the opening the game deals today against that target, by kind of
//     money, floor-area band, RCA value band and class;
//   - the NES count of one-building lessors against the holder register;
//   - with --drift, the drift alarm: the firm share after those years against
//     the target for the town as it then stands (holders never buy today, so
//     it drifts). It reports the gap; it does not judge it.
//
// The arithmetic is worked again here and checked against composition.ts's
// own functions: a slip in either copy prints as a mismatch instead of
// passing in silence. The raw tables are not copied: both read the ones
// composition.ts exports, and test/town-mix.mjs pins those through deeds
// worked by hand from the design.
//
//   node tools/town-mix.mjs                   SIZES=hamlet,town,city,metro,giant SEEDS=7919
//   node tools/town-mix.mjs --harness         without `where` (the harnesses' opening, not the app's)
//   node tools/town-mix.mjs --drift           the drift alarm at years 10, 30 and 50, the design's years (slow: a 50-year run per size and seed)
//   node tools/town-mix.mjs --drift=1,5       ... at the years given
//   node tools/town-mix.mjs --write=src/data/openingFirms.json   the per-size table the setup page reads (step 2b PR5)
//   CITY_SEEDS=1 SEEDS=1,2,3,4,5 ...          a different town for each seed
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertFreshBundle } from "../test/fresh.mjs";
assertFreshBundle();
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const E = await import(join(ROOT, "test", ".engine.mjs"));
const { loadCity } = await import(join(ROOT, "test", "city.mjs"));

const arg = (k) => process.argv.find((a) => a === `--${k}` || a.startsWith(`--${k}=`))?.split("=")[1];
const SIZES = (process.env.SIZES ?? "hamlet,town,city,metro,giant").split(",");
const SEEDS = (process.env.SEEDS ?? "7919").split(",").map(Number);
const HARNESS = process.argv.includes("--harness");
const DRIFT = process.argv.includes("--drift") ? [10, 30, 50]
  : arg("drift") ? arg("drift").split(",").map(Number).sort((a, b) => a - b) : [];
const WRITE = arg("write");

const pct = (x) => (100 * x).toFixed(1);
const $M = (x) => (x / 1e6).toFixed(1);
const pad = (s, n) => String(s).padEnd(n);
const lpad = (s, n) => String(s).padStart(n);

// ------------------------------------------------ the arithmetic, worked again
const KINDS = E.FIRM_KINDS, HOLDERS = E.HOLDER_KINDS, PARTIES = [...KINDS, ...HOLDERS];
const FAMILY = { reit_listed: "reit", reit_nontraded: "reit", pension_sma: "inst", core_open_end: "inst",
  value_add_fund: "repe", cross_border: "foreign", syndicator: "private", private_operator: "private" };
const tierMean = (t) => t.popM * 1e6 / t.areas;
function tier(pop, f) {
  const T = E.CBP_TIERS;
  if (pop <= tierMean(T[0])) return f(T[0]);
  for (let i = 1; i < T.length; i++) if (pop <= tierMean(T[i])) {
    const u = Math.log(pop / tierMean(T[i - 1])) / Math.log(tierMean(T[i]) / tierMean(T[i - 1]));
    return f(T[i - 1]) + u * (f(T[i]) - f(T[i - 1]));
  }
  return f(T[T.length - 1]);
}
const rate = (pop) => tier(pop, (t) => t.apt + t.nonres);
const empOf = (pop) => { const c = tier(pop, (t) => t.apt + t.nonres + t.storage + t.other); return c / (c + tier(pop, (t) => t.nes)); };
const nesOf = (pop) => tier(pop, (t) => t.nes) * pop / 1e5;
// syndicators: a year's Form D raises x the CAPITAL hold, grossed up by its ltv, over the four classes' stock
const SYN_ROW = E.capitalRow("syndicator"), mid = ([a, b]) => (a + b) / 2;
const SYN = E.FORM_D_2025.offerings * mid(SYN_ROW.hold) * E.FORM_D_2025.medianTargetM / (1 - mid(SYN_ROW.ltv)) / (E.FOUR_CLASS_STOCK_T * 1e6);
const bandOf = (sf) => E.CBECS_4B.findIndex((b) => sf <= b.maxSf);   // CBECS bands include their top
const ksvOf = (v12) => E.KSV9.findIndex((b) => v12 < b.maxV);
function sharesOf(d, emp, dl) {
  const b = E.CBECS_4B[bandOf(d.sf)], rci = b.reit + b.corp + b.indiv;
  const [pR, pC, pI] = [b.reit, b.corp, b.indiv].map((x) => (1 - E.NP) * x / rci);
  const occC = Math.min(1, E.OCC_SOME.corp * E.CLASS_OCC[d.k]), occI = Math.min(1, E.OCC_SOME.indiv * E.CLASS_OCC[d.k]);
  const r = E.KSV9[ksvOf(d.v / dl * E.CPI_2012_PER_2024)];
  const t = r.oodl + r.oodn + r.repe + r.inst + r.foreign;
  const lease = pC * (1 - occC), inst = pR * E.REIT_SPLIT.private + lease * r.inst / t;
  return { reit_listed: pR * E.REIT_SPLIT.listed, reit_nontraded: pR * E.REIT_SPLIT.nontraded,
    pension_sma: inst * (1 - E.CORE_OF_INST), core_open_end: inst * E.CORE_OF_INST,
    value_add_fund: lease * r.repe / t, cross_border: lease * r.foreign / t, syndicator: 0,
    private_operator: lease * (r.oodn + r.oodl * emp) / t,
    nonprofit: E.NP, occupier: pC * occC + pI * occI, individual: pI * (1 - occI), local_llc: lease * r.oodl * (1 - emp) / t };
}
function hamilton(n, w) {
  const tot = Object.values(w).reduce((a, x) => a + x, 0);
  const q = Object.fromEntries(Object.entries(w).map(([k, x]) => [k, n * x / tot]));
  const out = Object.fromEntries(Object.keys(q).map((k) => [k, Math.floor(q[k])]));
  let left = n - Object.values(out).reduce((a, x) => a + x, 0);
  for (const k of Object.keys(q).sort((a, b) => (q[b] - Math.floor(q[b])) - (q[a] - Math.floor(q[a])) || w[b] - w[a])) { if (left <= 0) break; out[k]++; left--; }
  return out;
}
/** The target for a town: shares per deed, the syndicators' carve, totals, seats and the fold. */
function target(deeds, pop, dl, builders0) {
  const emp = empOf(pop);
  const rows = deeds.map((d) => ({ ...d, s: sharesOf(d, emp, dl) }));
  const stock = rows.reduce((a, r) => a + r.v, 0);
  const po = rows.reduce((a, r) => a + r.v * r.s.private_operator, 0);
  const cut = Math.min(po, SYN * stock) / po;
  const V = Object.fromEntries(PARTIES.map((p) => [p, 0])), D = { ...V };
  for (const r of rows) {
    r.s.syndicator = r.s.private_operator * cut; r.s.private_operator -= r.s.syndicator;
    for (const p of PARTIES) { V[p] += r.v * r.s[p]; D[p] += r.s[p]; }
  }
  const ncbp = Math.round(rate(pop) * pop / 1e5);
  const n = Math.min(ncbp, E.FIRM_CEILING_MAX - builders0);
  const seats = hamilton(n, Object.fromEntries(KINDS.map((k) => [k, D[k]])));
  // an unseated kind folds into a seated one of its own money, else stays with the holders
  const Vs = { ...V }, Ds = { ...D };
  let folded = 0;
  for (const k of KINDS) if (!seats[k] && Vs[k] > 0) {
    const sib = KINDS.find((j) => j !== k && FAMILY[j] === FAMILY[k] && seats[j] > 0);
    if (sib) { Vs[sib] += Vs[k]; Ds[sib] += Ds[k]; } else folded += Vs[k];
    Vs[k] = 0; Ds[k] = 0;
  }
  const firm = KINDS.reduce((a, k) => a + V[k], 0);
  return { emp, rows, stock, V, D, Vs, Ds, ncbp, n, seats, firm, folded, rate: rate(pop) };
}

// ------------------------------------------------ the town's stock, read off the game
// At the opening a deed is valued as rivals.ts initRivals values a book: the parcel's own
// record at its initial condition. Later (`live`) it is the deed as the game reads it then
// (resolveRec: merged, rebuilt, with the town's demand on it), at the same condition.
function stockOf(g, c, live = false) {
  const out = [];
  for (const b of c.bbls) {
    const rec = live ? E.resolveRec(c.parcels, g, b) : c.parcels[b];
    if (!rec || !(rec.class in E.CLASS_OCC) || !(rec.bldgArea > 0)) continue;   // the four built classes
    const v = E.assetValue(rec, g.econ, E.initialCondition(rec));
    if (v > 0) out.push({ id: b, k: rec.class, sf: rec.bldgArea, v });
  }
  return out;
}
function ownersOf(g) {
  const own = new Map();
  for (const r of g.rivals ?? []) if (r.failedM === undefined) for (const b of r.bbls) own.set(b, r);
  return own;
}

/** composition.ts against the copy here: the largest gap in any party's share of the stock, and whether count and seats agree. */
function engineCheck(deeds, pop, dl, builders0, T) {
  const t = E.townTarget(deeds, pop, dl);
  let gap = 0;
  for (const p of PARTIES) gap = Math.max(gap, Math.abs(t.value[p] - T.V[p]) / T.stock);
  const n = E.cbpFirms(pop, builders0);
  const seats = E.apportion(n, Object.fromEntries(E.FIRM_KINDS.map((k) => [k, t.deeds[k]])));
  const same = n === T.n && KINDS.every((k) => seats[k] === T.seats[k])
    && Math.abs(E.syndicatorShare() - SYN) < 1e-12 && Math.abs(E.nesLessors(pop) - nesOf(pop)) < 1e-9;
  return gap < 1e-9 && same ? `composition.ts agrees (largest gap ${(100 * gap).toExponential(1)} points; count, seats, syndicators and NES equal)`
    : `MISMATCH: largest gap ${(100 * gap).toFixed(4)} points; composition.ts N ${n} seats ${JSON.stringify(seats)} syndicators ${E.syndicatorShare()} NES ${E.nesLessors(pop)}`
      + ` vs here N ${T.n} ${JSON.stringify(T.seats)} syndicators ${SYN} NES ${nesOf(pop)}`;
}

const table = {};
for (const size of SIZES) for (const [si, seed] of SEEDS.entries()) {
  process.env.BW_SIZE = size;
  const c = loadCity(si, E.normalizeParcels);
  const where = HARNESS ? undefined : { citySize: size, cityLots: c.bbls.length };
  let g = E.newGame(seed, c.parcels, undefined, undefined, where);
  const pop = g.econ.population, dl = E.dollarLevel(g.econ);
  const builders0 = E.builderTarget(E.openingTrade(g.econ));
  const deeds = stockOf(g, c);
  const T = target(deeds, pop, dl, builders0);
  const own = ownersOf(g);
  const L = [];
  L.push(`\n== ${size} · seed ${seed} · town ${c.seed} · ${HARNESS ? "harness opening (no where)" : "app opening (where)"}} ==`);
  const below = T.rows.filter((r) => r.v / dl * E.CPI_2012_PER_2024 < 2.5e6);
  L.push(`pop ${pop.toLocaleString()} · ${deeds.length} deeds · stock $${(T.stock / 1e6).toFixed(0)}M · dollar level ${dl.toFixed(3)} · below RCA's $2.5M floor: ${pct(below.length / deeds.length)}% of deeds, ${pct(below.reduce((a, r) => a + r.v, 0) / T.stock)}% of value`);
  L.push(`count: CBP ${T.rate.toFixed(2)} per 100k → ${T.ncbp} · builders at the opening ${builders0} · ceiling ${E.FIRM_CEILING_MAX} less builders ${E.FIRM_CEILING_MAX - builders0} → ${T.n} investor firms`);
  L.push(`employer share ${(100 * T.emp).toFixed(2)}% · NES one-building lessors ${Math.round(nesOf(pop))} vs ${E.register(g, c.parcels).length} holders in the register (reported, not enforced)`);
  const today = { firm: 0, n: 0 };
  for (const r of T.rows) if (own.get(r.id) && !own.get(r.id).builderProf) { today.firm += r.v; today.n++; }
  L.push(`firms' target ${pct(T.firm / T.stock)}% of stock · seated ${pct((T.firm - T.folded) / T.stock)}% · folded to holders ${pct(T.folded / T.stock)}% · today ${pct(today.firm / T.stock)}% (${today.n} deeds)`);
  L.push(`holders: ${HOLDERS.map((h) => `${h} ${pct(T.V[h] / T.stock)}`).join(" · ")}`);
  // "% firm $" is each kind's share of all firm value before the fold (the design's mix,
  // sums to 100); "seated %" is its share of the seated firms' value once unseated kinds fold
  L.push(`${pad("kind", 18)}${lpad("seats", 6)}${lpad("% firm $", 10)}${lpad("seated %", 10)}${lpad("deeds", 8)}${lpad("book $M", 9)}${lpad("equity $M", 11)}`);
  const seated = T.firm - T.folded, book = {};
  for (const k of KINDS) {
    if (!T.seats[k]) {
      const sib = KINDS.find((j) => j !== k && FAMILY[j] === FAMILY[k] && T.seats[j] > 0);
      L.push(`${pad(k, 18)}${lpad("–", 6)}${lpad(pct(T.V[k] / T.firm), 10)}${lpad("–", 10)}${lpad(T.D[k].toFixed(1), 8)}  (folded into ${sib ?? "the holders"})`);
      continue;
    }
    const row = E.capitalRow(k), ltv = (row.ltv[0] + row.ltv[1]) / 2;
    book[k] = T.Vs[k] / T.seats[k];
    L.push(`${pad(k, 18)}${lpad(T.seats[k], 6)}${lpad(pct(T.V[k] / T.firm), 10)}${lpad(pct(T.Vs[k] / seated), 10)}${lpad(T.Ds[k].toFixed(1), 8)}${lpad($M(book[k]), 9)}${lpad($M(book[k] * (1 - ltv)), 11)}`);
  }
  // today's firms by the kind of money they run on (firmMind sourceOf), against the target above
  const todayKind = {};
  for (const r of T.rows) { const w = own.get(r.id); if (w && !w.builderProf) todayKind[E.sourceOf(w)] = (todayKind[E.sourceOf(w)] ?? 0) + r.v; }
  L.push(`today by kind (% of firm $): ${Object.entries(todayKind).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${pct(v / today.firm)}`).join(" · ")}`);
  // the opening today against the target, by band and class
  const by = (keyOf, labels) => {
    const acc = {};
    for (const r of T.rows) {
      const k = keyOf(r), a = (acc[k] ??= { v: 0, f: 0, t: 0 });
      a.v += r.v; a.f += r.v * KINDS.reduce((x, j) => x + r.s[j], 0);
      if (own.get(r.id) && !own.get(r.id).builderProf) a.t += r.v;
    }
    return Object.keys(acc).sort((a, b) => (labels ? Number(a) - Number(b) : a < b ? -1 : 1))
      .map((k) => `  ${pad(labels ? labels[k] : k, 12)}${lpad(pct(acc[k].v / T.stock), 6)}% of stock · firms' target ${lpad(pct(acc[k].f / acc[k].v), 5)}% · today ${lpad(pct(acc[k].t / acc[k].v), 5)}%`);
  };
  const sfLabels = E.CBECS_4B.map((b, i) => i === E.CBECS_4B.length - 1 ? "over 1M sf" : `≤${b.maxSf / 1e3}k sf`);
  const vLabels = E.KSV9.map((b) => b.maxV === Infinity ? "over $250M" : `<$${b.maxV / 1e6}M`);
  L.push("by floor area:", ...by((r) => bandOf(r.sf), sfLabels));
  L.push("by RCA value (2012 $):", ...by((r) => ksvOf(r.v / dl * E.CPI_2012_PER_2024), vLabels));
  L.push("by class:", ...by((r) => r.k));
  L.push(`engine check: ${engineCheck(deeds, pop, dl, builders0, T)}`);
  console.log(L.join("\n"));
  if (WRITE && si === 0) {
    // THE SETUP PAGE'S TABLE (rivals.ts competitorOpeningRange): what the
    // opening deals, per field the setup offers, worked with the engine's own
    // functions so the page reads the opening and not a copy of it. A kind's
    // book is the value its seats are dealt, over its seats; its equity is
    // that book less its kind's middle leverage (CAPITAL ltv), before the
    // desks size the loans. Dollars are the opening town's.
    const fields = {};
    for (const f of E.FIELDS) {
      const t = E.townTarget(deeds, pop, dl, !f.drop.includes("value_add_fund"));
      const seats = E.apportion(T.n, Object.fromEntries(KINDS.map((k) => [k, f.drop.includes(k) ? 0 : t.deeds[k]])));
      const party = E.dealDeeds(t.rows, seats);
      const dealt = Object.fromEntries(KINDS.map((k) => [k, 0]));
      for (const r of t.rows) if (party[r.id] in dealt) dealt[party[r.id]] += r.v;
      const firmV = KINDS.reduce((a, k) => a + dealt[k], 0);
      const kinds = {};
      for (const k of KINDS) if (seats[k]) {
        const row = E.capitalRow(k), b = dealt[k] / seats[k];
        kinds[k] = { seats: seats[k], pct: +pct(dealt[k] / firmV), bookM: +$M(b), equityM: +$M(b * (1 - (row.ltv[0] + row.ltv[1]) / 2)) };
      }
      fields[f.id] = { firms: T.n, firmPctOfStock: +pct(firmV / T.stock), kinds };
    }
    table[size] = { pop, cbp: T.ncbp, builders0, fields };
  }

  // the drift: today holders never buy, so the firms' share moves off its target
  if (DRIFT.length) {
    g = E.firstListings(g, c.parcels, c.bbls);
    for (const y of DRIFT) {
      while (g.month < 12 * y) {
        g = E.advanceQuarter(g, c.parcels, c.bbls, c.adjacency);
        if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
      }
      const d = stockOf(g, c, true), o = ownersOf(g), dlNow = E.dollarLevel(g.econ);
      const t = target(d, g.econ.population, dlNow, builders0);
      let firm = 0, builders = 0;
      for (const r of d) { const w = o.get(r.id); if (!w) continue; if (w.builderProf) builders += r.v; else firm += r.v; }
      const live = (g.rivals ?? []).filter((r) => r.failedM === undefined && r.retiredM === undefined);
      console.log(`drift alarm ${size} year ${y}: firms hold ${pct(firm / t.stock)}% of stock (target ${pct(t.firm / t.stock)}%, gap ${(100 * (firm - t.firm) / t.stock).toFixed(1)} points) · builders ${pct(builders / t.stock)}% · ${live.filter((r) => !r.builderProf).length} investor firms (CBP ${t.ncbp}) · ${live.filter((r) => r.builderProf).length} builders`);
    }
  }
}
if (WRITE) {
  const out = { _: "Written by node tools/town-mix.mjs --write=src/data/openingFirms.json (step 2b PR5): the opening each map size deals, read by rivals.ts competitorOpeningRange for the setup page. Seed " + SEEDS[0] + ". Do not edit by hand.", ...table };
  writeFileSync(WRITE, JSON.stringify(out, null, 1) + "\n"); console.log(`\nwrote ${WRITE}`);
}
