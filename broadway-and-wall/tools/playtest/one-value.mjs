// ONE BUILDING, HOW MANY VALUES? (LENDER_APPRAISAL_PLAN.md step 3.) At each
// sample month, for every building a firm owns, read every value the engine
// gives it and the income behind each, at the grade the firm keeps it:
//   book   rivals.ts markAsset(fresh) — the firm's appraisal (conveyedValue on its roll)
//   appr   value.ts marketAppraisal — the city's appraisal (book × marketAdj for a street deed)
//   class  value.ts assetValue — the class model (market rent, class occupancy, class cap)
// and the income: in-place NOI on the roll (inPlace) and its occupancy against
// the class model's occupancy. Where the gap is: income (in-place NOI over the
// class model's NOI) or cap (book yield against the class cap).
//   SEED=4242 AT=24,60,120 node tools/playtest/one-value.mjs
// Prints one JSON line per month; SEEDS run in parallel via xargs.
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const E = await import(pathToFileURL(process.env.ENGINE ?? join(ROOT, "test", ".engine.mjs")).href);
const { makeCity } = await import(pathToFileURL(join(ROOT, "src", "citygen", "index.mjs")).href);
const { appWhere } = await import(pathToFileURL(join(ROOT, "test", "city.mjs")).href);
const SEED = Number(process.env.SEED ?? 4242), AT = (process.env.AT ?? "24,60,120").split(",").map(Number);
const built = makeCity("somewhere", 1, {}); E.normalizeParcels(built.parcels);
const parcels = built.parcels, adjacency = built.adjacency, bbls = Object.keys(parcels);
let g = E.firstListings(E.newGame(SEED, parcels, undefined, undefined, appWhere({ size: built.size, parcels, adjacency, bbls })), parcels, bbls);
const med = (a) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? +s[Math.floor((s.length - 1) / 2)].toFixed(4) : null; };
const last = Math.max(...AT);
for (let m = 1; m <= last; m++) {
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  if (!AT.includes(m)) continue;
  const by = {};
  for (const r of g.rivals ?? []) {
    if (r.failedM !== undefined) continue;
    for (const b of r.bbls ?? []) {
      const rec = E.resolveRec(parcels, g, b);
      if (!rec || !(rec.bldgArea > 0) || rec.class === "land") continue;
      const cond = E.assetGrade(r, rec);
      const mk = E.markAsset(g, r, rec, true);
      const book = mk.v;
      const appr = E.marketAppraisal(g, rec, b, cond, parcels);
      const cls = E.assetValue(rec, g.econ, cond);
      const cap = E.capRateFor(rec, g.econ, cond);
      const ip = E.inPlace(rec, g, b, book);
      const clsOcc = E.occupancy(rec, g.econ);
      const k = rec.class;
      const o = (by[k] ??= { n: 0, bookCls: [], apprCls: [], apprBook: [], ipYieldBook: [], ipYieldCls: [], cap: [], occ: [], clsOcc: [], ipOverCls: [], markNoiYield: [], madj: [], rawBook: [] });
      o.n++;
      o.bookCls.push(book / cls); o.apprCls.push(appr / cls); o.apprBook.push(appr / book);
      o.ipYieldBook.push(ip.noi / book); o.ipYieldCls.push(ip.noi / cls); o.cap.push(cap);
      o.occ.push(ip.occ); o.clsOcc.push(clsOcc);
      o.ipOverCls.push(ip.noi / (cls * cap / 100));   // capRateFor is in percent
      o.markNoiYield.push(mk.noi / book);
      o.madj.push(E.marketAdj(g, rec));   // the sales ratio the city's appraisal applies
      o.rawBook.push(E.rawMarketAppraisal(g, rec, b, cond, parcels) / book);   // the appraisal before the sales check, over the book
    }
  }
  const row = { seed: SEED, m, rate: +g.econ.indexRate.toFixed(2), classes: {} };
  for (const [k, o] of Object.entries(by)) {
    row.classes[k] = { n: o.n };
    for (const [f, a] of Object.entries(o)) if (Array.isArray(a)) row.classes[k][f] = med(a);
  }
  console.log(JSON.stringify(row));
}
