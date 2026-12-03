// WHO OWNS THE TOWN (COMPETITORS_REBUILD_PLAN.md step 2b).
//
// For each map size: the investor firms by kind of money (firmMind.ts
// sourceOf), the builder firms, and the share of the town's built stock they
// hold, at the opening and again after MONTHS. This is the "before" the step-2b
// opening is set against; the step-2b tables (CBECS, KSV, CBP) add the target
// beside it later.
//
// Stock value is the step-2b design's yardstick: assetValue(rec, econ,
// initialCondition(rec)) over every built deed with a value, in game dollars.
// Flats under way is the multifamily pipeline over the multifamily stock, in
// feet. Read only; nobody plays.
//
//   node tools/town-mix.mjs          (SIZES=hamlet,town,city,metro,giant SEED=7919 MONTHS=12)
//   WHERE=0 node tools/town-mix.mjs  the old harness path: no map size passed (test/city.mjs appWhere)
//   JSON=1                           one JSON line per size and month as well
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const E = await import(process.env.ENGINE ? join(process.cwd(), process.env.ENGINE) : join(ROOT, "test", ".engine.mjs"));
const { loadCity, appWhere } = await import(join(ROOT, "test", "city.mjs"));
const SIZES = (process.env.SIZES ?? "hamlet,town,city,metro,giant").split(",");
const SEED = Number(process.env.SEED ?? 7919);
const MONTHS = Number(process.env.MONTHS ?? 12);

// firmMind.ts CapitalSource, in its own order
const KINDS = ["pension_sma", "core_open_end", "reit_listed", "reit_nontraded", "value_add_fund", "opportunity_fund", "family_office",
  "syndicator", "private_operator", "owner_user", "merchant_builder", "developer_owner", "land_fund", "cross_border"];
const pct = (a, b) => (b > 0 ? +(100 * a / b).toFixed(1) : null);

function census(g, P, c) {
  const live = E.livingRivals(g);
  const owner = new Map();
  for (const r of live) for (const b of r.bbls) owner.set(b, r);
  let stock = 0, inv = 0, bld = 0, deeds = 0, invDeeds = 0, bldDeeds = 0;
  for (const b of c.bbls) {
    const rec = E.resolveRec(P, g, b);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
    const v = E.assetValue(rec, g.econ, E.initialCondition(rec));
    if (!(v > 0)) continue;
    deeds++; stock += v;
    const r = owner.get(b);
    if (r?.builderProf) { bld += v; bldDeeds++; } else if (r) { inv += v; invDeeds++; }
  }
  const kinds = {};
  for (const r of live) if (!r.builderProf) { const k = E.sourceOf(r); kinds[k] = (kinds[k] ?? 0) + 1; }
  const e = g.econ;
  return {
    m: g.month, pop: e.population ?? null, deeds, stockM: Math.round(stock / 1e6),
    investors: live.length - live.filter((r) => r.builderProf).length,
    builders: live.filter((r) => r.builderProf).length,
    dealers: (g.builders ?? []).filter((b) => b.failedM === undefined).length,
    records: (g.rivals ?? []).length, ceiling: E.firmCeiling(g),
    firmPct: pct(inv + bld, stock), investorPct: pct(inv, stock), builderPct: pct(bld, stock), invDeeds, bldDeeds,
    flatsUnderWayPct: pct(e.pipeline?.multifamily ?? 0, e.stock?.multifamily ?? 0),
    kinds: Object.fromEntries(KINDS.filter((k) => kinds[k]).map((k) => [k, kinds[k]])),
  };
}

const rows = [];
for (const size of SIZES) {
  process.env.BW_SIZE = size;
  const c = loadCity(0, E.normalizeParcels);
  const P = JSON.parse(JSON.stringify(c.parcels));   // the engine writes to its table; keep the cached city clean
  const t0 = Date.now();
  let g = E.firstListings(E.newGame(SEED, P, undefined, undefined, appWhere(c)), P, c.bbls);
  const open = { size, lots: c.bbls.length, openS: Math.round((Date.now() - t0) / 1000), ...census(g, P, c) };
  rows.push(open);
  if (process.env.JSON) console.log(JSON.stringify(open));
  console.error(`${size}: opened in ${open.openS}s`);
  if (MONTHS > 0) {
    const t1 = Date.now();
    for (let i = 0; i < MONTHS; i++) {
      g = E.advanceQuarter(g, P, c.bbls, c.adjacency);
      if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
    }
    const later = { size, lots: c.bbls.length, sPerMonth: +((Date.now() - t1) / 1000 / MONTHS).toFixed(1), ...census(g, P, c) };
    rows.push(later);
    if (process.env.JSON) console.log(JSON.stringify(later));
  }
}

const L = [];
L.push(`Who owns the town: seed ${SEED}, city 0, ${process.env.WHERE === "0" ? "old harness path (WHERE=0)" : "app path (map size passed)"}`, "");
L.push("| size | month | pop | built deeds | stock $M | firm share | investors' | builders' | investors | builders | records | ceiling | flats under way |");
L.push("|---|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const r of rows) {
  L.push(`| ${r.size} | ${r.m} | ${r.pop ?? "—"} | ${r.deeds} | ${r.stockM} | ${r.firmPct}% | ${r.investorPct}% | ${r.builderPct}% | ${r.investors} | ${r.builders} | ${r.records} | ${r.ceiling} | ${r.flatsUnderWayPct}% |`);
}
L.push("", "Investor firms by kind of money (sourceOf):", "");
const used = KINDS.filter((k) => rows.some((r) => r.kinds[k]));
L.push(`| size | month | ${used.join(" | ")} |`, `|---|---|${used.map(() => "---").join("|")}|`);
for (const r of rows) L.push(`| ${r.size} | ${r.m} | ${used.map((k) => r.kinds[k] ?? 0).join(" | ")} |`);
console.log(L.join("\n"));
