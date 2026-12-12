// DO THE DESKS DIFFER IN THEIR TERMS, ON ONE APPRAISAL? (lender plan step 4,
// 2026-12-12). Read-only. At each sample month, a spread of the street's
// buildings, each priced as if it were the player's to refinance (a clone
// carrying the building as a holding on its owner's roll: value.ts asIfOwned,
// debt.ts refiQuotes), every desk quoting it. Per desk: the share of
// buildings it lends on, its median advance on the one appraisal, coupon and
// coverage at its maximum, and what binds. Per building: the spread of
// proceeds and coupon between the desks that lend, and that every desk read
// the same value (refiQuotes' one `value`).
//   SEED=4242 AT=60,120 N=40 node tools/playtest/desk-terms.mjs
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const E = await import(pathToFileURL(process.env.ENGINE ?? join(ROOT, "test", ".engine.mjs")).href);
const { makeCity } = await import(pathToFileURL(join(ROOT, "src", "citygen", "index.mjs")).href);
const { appWhere } = await import(pathToFileURL(join(ROOT, "test", "city.mjs")).href);
const SEED = Number(process.env.SEED ?? 4242), AT = (process.env.AT ?? "60,120").split(",").map(Number), N = Number(process.env.N ?? 40);
const built = makeCity("somewhere", 1, {}); E.normalizeParcels(built.parcels);
const parcels = built.parcels, adjacency = built.adjacency, bbls = Object.keys(parcels);
let g = E.firstListings(E.newGame(SEED, parcels, undefined, undefined, appWhere({ size: built.size, parcels, adjacency, bbls })), parcels, bbls);
const q = (a, p) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? +s[Math.floor(p * (s.length - 1))].toFixed(3) : null; };
const sd = (a) => { const n = a.length; if (n < 2) return NaN; const m = a.reduce((x, y) => x + y, 0) / n; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (n - 1)); };
const last = Math.max(...AT);
for (let m = 1; m <= last; m++) {
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  if (!AT.includes(m)) continue;
  const cand = [];
  for (const r of g.rivals ?? []) if (r.failedM === undefined) for (const b of r.bbls ?? []) {
    const rec = E.resolveRec(parcels, g, b);
    if (rec && rec.bldgArea > 0 && rec.class !== "land") cand.push({ r, b, rec });
  }
  cand.sort((a, b) => (a.b < b.b ? -1 : 1));
  const step = Math.max(1, Math.floor(cand.length / N));
  const byDesk = {}, perB = [];
  for (let i = 0; i < cand.length; i += step) {
    const { r, b, rec } = cand[i];
    const grade = E.assetGrade(r, rec), ci = E.deedCondIdx(g, r, rec);
    const d = E.ownerDisclosure(g, rec, b, grade, ci);
    if (!d) continue;
    const book = E.conveyedValue(g, rec, b, false, grade);
    const s2 = { ...g, holdings: { ...g.holdings, [b]: { ...E.asIfOwned(g, b, book, d, rec), boughtM: g.month - 24 } } };
    let out;
    try { out = E.refiQuotes(s2, parcels, b); } catch (e) { continue; }
    if (!out?.quotes?.length || !(out.value > 0)) continue;
    const lend = out.quotes.filter((x) => x.maxProceeds > 0);
    for (const x of out.quotes) {
      const D = (byDesk[x.id] ??= { n: 0, lends: 0, ltv: [], rate: [], dscr: [], bind: {} });
      D.n++;
      if (x.maxProceeds > 0) { D.lends++; D.ltv.push(x.maxProceeds / out.value); D.rate.push(x.ratePct); D.dscr.push(x.dscrAtMax); D.bind[x.binding] = (D.bind[x.binding] ?? 0) + 1; }
    }
    if (lend.length >= 2) perB.push({ sdLogP: sd(lend.map((x) => Math.log(x.maxProceeds))), rateRange: Math.max(...lend.map((x) => x.ratePct)) - Math.min(...lend.map((x) => x.ratePct)), desks: lend.length });
  }
  const desks = {};
  for (const [id, D] of Object.entries(byDesk)) desks[id] = { lends: +(D.lends / Math.max(1, D.n)).toFixed(2), ltv: q(D.ltv, 0.5), rate: q(D.rate, 0.5), dscr: q(D.dscr, 0.5), bind: D.bind };
  console.log(JSON.stringify({ seed: SEED, m, buildings: perB.length, between: { sdLogProceeds: q(perB.map((x) => x.sdLogP), 0.5), rateRangePts: q(perB.map((x) => x.rateRange), 0.5), desksLending: q(perB.map((x) => x.desks), 0.5) }, desks }));
}
