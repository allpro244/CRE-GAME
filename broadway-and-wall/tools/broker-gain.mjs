// WHAT A LEASING BROKER'S BARGAINING IS WORTH, letter by letter: buys and empties a few buildings of each use in a generated
// town, plays on with a broker at each, and sets what every letter gained (tourRead.bid over firstBid) against the
// commission's two extra points. "read" lines: what the lever (brokerRead) said on the way.
//   BW_SIZE=town CITY_SEEDS=1 node tools/broker-gain.mjs <run> on <months> <months played first>     (PER=<buildings a use>)
import { fixtureEngine } from "../test/fixture-engine.mjs";
import { loadCity } from "../test/city.mjs";
const E = await fixtureEngine();
const seed0 = +process.argv[2] || 0, broker = process.argv[3] !== "off", MONTHS = +process.argv[4] || 18, age = +process.argv[5] || 1;
const { parcels, bbls, adjacency, seed } = loadCity(seed0, E.normalizeParcels);
let g = E.firstListings(E.newGame(seed, parcels, 5e9), parcels, bbls);
for (let i = 0; i < age; i++) g = E.advanceMonth(g, parcels, bbls, adjacency);
const mine = [];
for (const use of ["office", "retail", "industrial"]) {
  let n = 0;
  for (const b of bbls) {
    if (n >= (+process.env.PER || 2)) break;
    const r = E.resolveRec(parcels, g, b);
    if (!r || r.class !== use || E.isCivicLand(g, b) || g.holdings[b] || E.useRentableSf(r, use) < 15000) continue;
    const x = E.executePurchase(g, parcels, b, Math.round(E.assetValue(r, g.econ, E.initialCondition(r))), "cash", false, 1);
    if (x.err) continue;
    g = x.s; mine.push([b, use]); n++;
  }
}
for (const [b] of mine) { g.holdings[b].tenants = []; g.holdings[b].broker = broker || undefined; }
g.lois = []; g.cash = 5e9; E.touched(g);
const reads = [];
const look = () => { for (const [b, u] of mine) { const t0 = performance.now(), a = E.brokerRead(g, parcels, b); if (a) reads.push({ u, ms: performance.now() - t0, ...a }); } };
const seen = new Set(), rows = [];
for (let m = 0; m < MONTHS; m++) {
  if (m > 0 && m % 3 === 0) look();
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  for (const l of g.lois) if (l.kind === "new" && !seen.has(l.id)) { seen.add(l.id);
    rows.push({ m, use: l.use, sf: l.sf, term: l.termM, bid: l.tourRead?.bid, first: l.tourRead?.firstBid, pat: l.patienceM, usd: (l.tourRead?.bid - l.tourRead?.firstBid) * l.tourRead?.post * l.termM / 12, cost: 0.02 * l.rentPsf * l.termM / 12 }); }
  g.lois = g.lois.filter((l) => l.kind !== "new"); g.cash = 5e9; E.touched(g);
}
const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
for (const u of ["office", "retail", "industrial"]) {
  const r = rows.filter((x) => x.use === u);
  if (!broker) { console.log(JSON.stringify({ seed0, broker, u, n: r.length, early: r.filter((x) => x.m < 3).length })); continue; }
  const M={office:12,retail:10,industrial:6}[u], gap=r.map((x)=>{const h=x.pat/(x.pat+M);return h>0?(x.bid-x.first)/h:NaN;}), pos=r.map((x,i)=>gap[i]/(1-(x.bid-gap[i]))).filter(Number.isFinite), resS=r.map((x,i)=>x.bid-gap[i]).filter(Number.isFinite);
  const gain = r.map((x) => (x.bid - x.first) * x.term), cost = r.map((x) => 0.02 * x.term);
  const s = [...gain].sort((a, b) => a - b), q = (p) => +(s[Math.floor(p * (s.length - 1))] ?? NaN).toFixed(2);
  console.log(JSON.stringify({ seed0, u, n: r.length, early: r.filter((x) => x.m < 3).length, vac: +(g.econ.cityVac?.[u] ?? 0).toFixed(3), bid: +mean(r.map((x) => x.bid)).toFixed(3), first: +mean(r.map((x) => x.first)).toFixed(3), term: +mean(r.map((x) => x.term)).toFixed(0), pat: +mean(r.map((x) => x.pat)).toFixed(1), res:+mean(resS).toFixed(3),pos:+mean(pos).toFixed(2), gainMo: +mean(gain).toFixed(2), costMo: +mean(cost).toFixed(2), p10: q(.1), p50: q(.5), p90: q(.9), usd: +mean(r.map((x) => x.usd)).toFixed(2), usdCost: +mean(r.map((x) => x.cost)).toFixed(2), pays: +mean(r.map((x) => +(x.usd > x.cost))).toFixed(2) }));
}
for (const u of ["office", "retail", "industrial"]) {
  const r = reads.filter((x) => x.u === u), k = (f) => +mean(r.map(f)).toFixed(2);
  console.log("read", JSON.stringify({ seed0, u, n: r.length, firms: k((x) => x.firms), bargain: k((x) => x.bargain), sooner: k((x) => x.sooner), extra: k((x) => x.extra), worth: k((x) => +(x.bargain + x.sooner > x.extra)), ms: Math.round(Math.max(0, ...r.map((x) => x.ms))) }));
}
