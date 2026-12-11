// THE SHOWN MARKET RENT AGAINST WHAT TENANTS WILL PAY. Buy what lists with office,
// shop or shed space, sign what comes, and for every letter on the player's space
// record, against the market rent the property file shows (useRentPsfYr, effective):
// the building's posted ask (effective), the letter's opening net effective, and the
// tenant's ceiling (resNE), with the city's vacancy for that use at the time.
//   CITY_SEEDS=1 SEED=0 MONTHS=240 OUT=file.json node tools/market-vs-ceiling.mjs
import * as E from "../test/.engine.mjs";
import { loadCity } from "../test/city.mjs";
import { writeFileSync } from "node:fs";

const MONTHS = +(process.env.MONTHS ?? 120);
const seedIx = +(process.env.SEED ?? 0);
const COMM = ["office", "retail", "industrial"];
const { parcels, bbls, adjacency, seed } = loadCity(seedIx, E.normalizeParcels);
let g = E.newGame(seed, parcels);
g = E.firstListings(g, parcels, bbls);
g.cash = 5e8;
const want = { office: 6, retail: 5, industrial: 4 }, got = { office: 0, retail: 0, industrial: 0 };
const buyAround = () => {
  for (const l of [...(g.listings ?? [])]) {
    const r = E.resolveRec(parcels, g, l.bbl);
    if (!r || g.holdings[l.bbl]) continue;
    const u = E.leasableUses(r).find((x) => COMM.includes(x) && got[x] < want[x]);
    if (!u) continue;
    const b = E.buyListing(g, parcels, l.bbl, "cash", 1);
    if (!b.err) { g = b.s; got[u]++; }
  }
};
buyAround();
const rows = [], years = [], seen = new Set();
const t0 = Date.now();
for (let m = 0; m < MONTHS; m++) {
  if (g.gameOver) g = { ...g, gameOver: null, cash: 5e8 };
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  if (g.cash < 1e8) g.cash = 5e8;
  if (m % 12 === 0) buyAround();
  for (const l of g.lois ?? []) {
    if (!COMM.includes(l.use) || seen.has(l.id)) continue;
    seen.add(l.id);
    const h = g.holdings[l.bbl], rec = E.resolveRec(parcels, g, l.bbl);
    if (!h || !rec) continue;
    const mkt = E.useRentPsfYr(rec, g.econ, h.condition, l.use, h.condIdx);
    if (!(mkt > 0)) continue;
    const postFace = E.currentAskPsfYr(rec, g.econ, h, l.use);
    const postEff = postFace * (1 - E.currentPackage(g.econ, h, l.use));
    const open = E.netEffectivePsf(l, l.rentPsf, l.tiPsf, l.freeM, l.bumpPct ?? 0);
    rows.push({ m: g.month, use: l.use, kind: l.kind, mkt, post: postEff / mkt, open: open / mkt,
      ceil: (l.resNE ?? open) / mkt,
      // the tour's read (leasing.ts tourOpen), each as a share of the shown market:
      // the post it was read at, the firm's surplus here at that post, its surplus at
      // the runner-up at that landlord's post, the runner-up's post and how far it would come down
      ...(l.tourRead ? { tPost: l.tourRead.post / mkt, joint: l.tourRead.joint / mkt, altJoint: l.tourRead.altJoint !== undefined ? l.tourRead.altJoint / mkt : null,
        altPost: l.tourRead.altPost !== undefined ? l.tourRead.altPost / mkt : null, altGive: l.tourRead.altGive !== undefined ? l.tourRead.altGive / mkt : null, taste: l.tasteU ?? null } : {}),
      // ...and the firm's worth in parts (worth = tourMkt x cap x fit x ff - dist; joint = worth + exp - post - move + taste),
      // the money terms as shares of the shown market, the multipliers as they are
      ...(l.tourRead?.why ? (({ mkt: tm, ff, worth, move, cap, fit, dist, exp, taste }) => ({ w: { tourMkt: tm / mkt, ff, cap, fit,
        worth: worth / mkt, dist: dist / mkt, exp: exp / mkt, move: move / mkt, tasteSf: taste / mkt } }))(l.tourRead.why) : {}),
      vac: g.econ.cityVac?.[l.use] ?? null, dark: h.darkMs ?? 0 });
  }
  if (g.month % 12 === 0) years.push({ y: g.month / 12, vac: { ...(g.econ.cityVac ?? {}) }, eff: { ...(g.econ.effRentIdx ?? {}) } });
  // sign what comes, as a player would
  for (let k = 0; k < 40 && (g.lois ?? []).length; k++) {
    const l = g.lois[0];
    const r = E.respondLOI(g, parcels, l.id, "accept");
    if (!r || !r.s || r.err) { const d = E.respondLOI(g, parcels, l.id, "decline"); if (d?.s && !d.err) g = d.s; else break; } else g = r.s;
  }
  if (m % 24 === 23) process.stderr.write(`seed ${seedIx} m${m + 1} ${((Date.now() - t0) / 1000).toFixed(0)}s letters ${rows.length} held ${Object.keys(g.holdings).length}\n`);
}
writeFileSync(process.env.OUT ?? `market-vs-ceiling-${seedIx}.json`, JSON.stringify({ seedIx, rows, years }));
