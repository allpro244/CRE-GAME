// WHY THE CREDIT WINDOW NEVER MOVES (PLAYTEST_ECONOMY.md, finding 3).
//
// Monthly, for every desk (lenders.ts tickLenders): its capital ratio over its
// target, the appetite the capital curve alone would give ((raw - 0.55)/0.45,
// before the 1.15 cap), the appetite it has, and the factor the margin /
// watch list / deposits took off (appetite / min(1.15, capital curve)); what
// its parent put in and what it paid out. The town's loan book by status, the
// balloons falling due, and every January the senior loans' loan-to-value on
// today's value of the building (assetValue). One JSON row a month to
// tools/out/playtest/credit-<seed>.jsonl.
//   SEED=4242 MONTHS=600 node tools/playtest/credit-why.mjs
import { mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const E = await import(pathToFileURL(process.env.ENGINE ?? join(ROOT, "test", ".engine.mjs")).href);
const { makeCity } = await import(pathToFileURL(join(ROOT, "src", "citygen", "index.mjs")).href);
const { appWhere } = await import(pathToFileURL(join(ROOT, "test", "city.mjs")).href);
const SEED = Number(process.env.SEED ?? 4242), MONTHS = Number(process.env.MONTHS ?? 600);
const OUT = process.env.OUT ?? join(ROOT, "tools", "out", "playtest");
mkdirSync(OUT, { recursive: true });
const file = join(OUT, `credit-${SEED}.jsonl`);
writeFileSync(file, "");
const built = makeCity("somewhere", 1, {}); E.normalizeParcels(built.parcels);
const parcels = built.parcels, adjacency = built.adjacency, bbls = Object.keys(parcels);
let g = E.firstListings(E.newGame(SEED, parcels, undefined, undefined, appWhere({ size: built.size, parcels, adjacency, bbls })), parcels, bbls);
const r4 = (x) => (Number.isFinite(x) ? +x.toFixed(4) : null);
const pct = (a, p) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.floor(p * (s.length - 1))] : NaN; };
const t0 = Date.now();
for (let i = 0; i < MONTHS; i++) {
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  const e = g.econ, m = g.month;
  const desks = (g.lenders ?? []).map((l) => {
    const tgt = E.targetCapital(l.name), cr = E.capitalRatio(l);
    const curve = (cr / Math.max(0.01, tgt) - 0.55) / 0.45;
    const capped = Math.max(0, Math.min(1.15, curve));
    return { n: l.name, k: l.kind, f: l.failedM !== undefined ? 1 : 0, cr: r4(cr / tgt), curve: r4(curve), app: r4(l.appetite),
      fac: r4(capped > 0 ? l.appetite / capped : NaN), nim: r4((l.bookYield ?? NaN) - (l.fundCost ?? 0) - (l.panicBps ?? 0)),
      book: Math.round(l.book), par: Math.round(l.parentYr ?? 0), div: Math.round(l.divYr ?? 0), co: Math.round(l.chargeOffsTotal ?? 0), dq: Math.round(l.delinquent ?? 0) };
  });
  const bk = E.cityLoanBook(g, parcels);
  const st = {}; for (const x of bk) { const key = `${x.kind}/${x.status}`; st[key] = (st[key] ?? 0) + x.balance; }
  for (const key of Object.keys(st)) st[key] = Math.round(st[key]);
  const due12 = bk.filter((x) => x.maturityM !== undefined && x.maturityM > m && x.maturityM <= m + 12).reduce((a, x) => a + x.balance, 0);
  const row = { m, rate: r4(e.indexRate), unemp: r4(e.unemployment), credit: r4(e.creditIdx), phase: e.phase, cb: g.creditBook ? { ...g.creditBook } : null,
    fcl: (g.bankFcls ?? []).length, st, due12: Math.round(due12), desks };
  if (m % 12 === 0) {
    const ltv = [];
    for (const x of bk) {
      if (x.kind !== "senior" || !x.bbl) continue;
      const r = E.resolveRec(parcels, g, x.bbl);
      if (!r || !(r.bldgArea > 0)) continue;
      const v = E.assetValue(r, e, "good");
      if (v > 0) ltv.push(x.balance / v);
    }
    row.ltv = { n: ltv.length, p50: r4(pct(ltv, 0.5)), p90: r4(pct(ltv, 0.9)), over80: r4(ltv.filter((v) => v > 0.8).length / Math.max(1, ltv.length)), over100: r4(ltv.filter((v) => v > 1).length / Math.max(1, ltv.length)) };
  }
  appendFileSync(file, JSON.stringify(row) + "\n");
  if (i % 120 === 119) console.error(`credit-${SEED} y${(i + 1) / 12} ${((Date.now() - t0) / 1000 / (i + 1)).toFixed(2)}s/mo`);
}
console.error(`credit-${SEED} done`);
