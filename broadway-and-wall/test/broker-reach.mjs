// A LISTING BROKER BUYS REACH, AND IS PAID ON NEW LEASES (owner, 2026-12-11:
// "I'd like the broker back ... when you pay them 6% they hopefully bring more
// tenants to your space").
//
// What the exclusive buys is reach (leasing.ts reachOf): the share of the
// town's tenant reps who know a leg's space is on the market. The owner's own
// desk spreads the word month by month; a listing house launches it to every
// shop at once. Checked here:
//
//   1. the law: an exclusive reaches LISTED_REACH from month 0, the desk
//      starts below it and climbs toward it;
//   2. the bookkeeping: an emptied building's legs come on the market
//      (Holding.mktSince) and age a month a month;
//   3. the fee: an exclusive takes 6% of a NEW lease's term base rent in place
//      of the tenant's broker's 4%; a renewal stays at 2%;
//   1b. the rule: it pays on fresh space let on a short term, not otherwise;
//   4. the mandate: setBroker signs one on a commercial building and refuses
//      flats; it lapses once the building has nothing left to let.
//
//   pnpm engine && node test/broker-reach.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const ok = (c, msg) => { console.log(`  ${c ? "OK  " : "FAIL"} ${msg}`); if (!c) bad++; };

const { parcels, bbls, adjacency, seed } = loadCity(0, E.normalizeParcels);
let g = E.newGame(seed, parcels);
g = E.firstListings(g, parcels, bbls);
g.cash = 5e8;

// 1. the law
const ex0 = E.reachOf(0, true), in0 = E.reachOf(0, false), in3 = E.reachOf(3, false), in24 = E.reachOf(24, false);
ok(ex0 === E.LISTED_REACH, `an exclusive reaches ${E.LISTED_REACH} the month it lists (${ex0})`);
ok(in0 < ex0 && in0 < in3 && in3 < in24 && in24 <= ex0, `the desk climbs: month 0 ${in0.toFixed(3)}, month 3 ${in3.toFixed(3)}, month 24 ${in24.toFixed(3)}`);
let avg = 0;
for (let t = 0; t < 15; t++) avg += E.reachOf(t, false) / E.reachOf(t, true) / 15;
ok(Math.abs(1 / avg - Math.exp(0.0667)) < 0.005, `over a 15-month spell the exclusive's reach is ${(1 / avg).toFixed(3)}x the desk's (target exp(0.0667) = ${Math.exp(0.0667).toFixed(3)})`);

// 1b. when it pays (exclusivePays, the rule every firm and the lever read):
// fresh space gains about a month; the extra two points cost 0.02 x term months
const g0 = E.exclusiveGainM(0, 12), g8 = E.exclusiveGainM(8, 12);
ok(g0 > 0.5 && g0 < 1.2 && g8 < 0.05, `fresh space lets ${g0.toFixed(2)} months sooner with a house; space 8 months on, ${g8.toFixed(2)}`);
ok(E.exclusivePays(0, 12, 36) && !E.exclusivePays(0, 12, 96) && !E.exclusivePays(8, 12, 36), "it pays on fresh space let for three years, not for eight, and not on space that has sat");

// 1c. the bargaining: a firm opens under its settling rent by what it holds back; a brokered letter opens halfway to it
{
  const opt = { post: 30, res: 26, joint: 3, u: 0 }, alt = { post: 30, res: 28, joint: 2 };
  const alone = E.tourOpen(opt, alt, 30, 0.4), sold = E.tourOpen(opt, alt, 30, 0.2), done = E.tourOpen(opt, alt, 30, 0);
  ok(sold.bid > alone.bid && Math.abs(done.bid * 30 - E.dealEff(opt, alt)) < 1e-9 && Math.abs(sold.bid - (alone.bid + done.bid) / 2) < 1e-9 && sold.res === alone.res,
    `a firm that would open at $${(alone.bid * 30).toFixed(2)} opens at $${(sold.bid * 30).toFixed(2)}, halfway to the street's own deal at $${(done.bid * 30).toFixed(2)}, and its most does not move`);
}

// 2-4 on a real building
let bbl = null;
// (no office may be for sale the day the town opens: about thirty listings in all, #2078, #2088)
for (let m = 0; m < 24 && !bbl; m++) {
  if (m) g = E.advanceMonth(g, parcels, bbls, adjacency);
  for (const l of g.listings) {
    const r = E.resolveRec(parcels, g, l.bbl);
    if (!r || r.class !== "office") continue;
    const b = E.buyListing(g, parcels, l.bbl, "cash", 1);
    if (!b.err && b.s.holdings[l.bbl]) { g = b.s; bbl = l.bbl; break; }
  }
}
ok(!!bbl, `bought an office building (${bbl})`);
const rec = E.resolveRec(parcels, g, bbl);
const h = g.holdings[bbl];
const orig = structuredClone(h.tenants);
h.tenants = []; if (h.occ !== undefined) h.occ = 0;
E.ageMarketedSpace(rec, h, g.month);
const since = h.mktSince?.office;
ok(!!since && since.m === g.month, `the emptied office leg comes on the market this month (${JSON.stringify(since)})`);
E.ageMarketedSpace(rec, h, g.month + 2);
ok(E.marketedAgeM(h, "office", g.month + 2) === 2, `and is two months old two months on (${E.marketedAgeM(h, "office", g.month + 2)})`);

const r1 = E.setBroker(g, parcels, bbl, true);
ok(!r1.err && r1.s.holdings[bbl].broker === true, `setBroker signs an exclusive${r1.err ? ": " + r1.err : ""}`);
const hb = r1.s.holdings[bbl];
const loi = { id: 1, bbl, name: "Acme", sector: "tech", credit: 1, net: false, expiresM: g.month + 3, kind: "new", rentPsf: 40, sf: 10_000, termM: 60, tiPsf: 0, freeM: 0 };
const ren = { ...loi, kind: "renewal" };
const base = 40 * 10_000 * 5;
ok(E.exclusiveFeeRate(hb, loi) === 0.06 && E.loiSigningCost(loi, E.exclusiveFeeRate(hb, loi)) === Math.round(base * 0.06), `a new lease under the exclusive pays 6% (${E.loiSigningCost(loi, E.exclusiveFeeRate(hb, loi))})`);
ok(E.loiSigningCost(loi, E.exclusiveFeeRate(h, loi)) === Math.round(base * 0.04), `without one, the tenant's broker's 4% (${E.loiSigningCost(loi, E.exclusiveFeeRate(h, loi))})`);
ok(E.exclusiveFeeRate(hb, ren) === undefined && E.loiSigningCost(ren, E.exclusiveFeeRate(hb, ren)) === Math.round(base * 0.02), `a renewal under the exclusive stays at 2% (${E.loiSigningCost(ren, E.exclusiveFeeRate(hb, ren))})`);

// 5. a tour at a brokered building writes its letter halfway to the settled rent, and says what the firm would have opened at
{
  // the firm that holds back most: a letter's rent is written to ten cents, and a few cents of bargaining rounds away
  const back = (k) => E.holdBack(r1.s, k.fid, "office").share;
  const seek = r1.s.econ.seekers.filter((k) => k.use === "office" && k.from !== bbl && back(k) > 0).sort((a, b) => back(b) - back(a))[0];
  const letterOf = (from, broker) => {
    const s = structuredClone(from);
    s.holdings[bbl].broker = broker || undefined;
    s.lois = [];
    const { face, pkg } = E.letterPost(s, rec, s.holdings[bbl], "office"), post = face * (1 - pkg);
    s.econ.playerTours = [{ fid: seek.fid, bbl, use: "office", want: seek.want, m: s.month,
      opt: { joint: 0.1 * post, post, res: 0.85 * post, u: 0 }, alt: { joint: 0.08 * post, post, res: 0.95 * post } }];
    E.tickLeasing(s);
    return s.lois.find((l) => l.fid === seek.fid);
  };
  const own = letterOf(r1.s, false), sold = letterOf(r1.s, true);
  ok(!!seek, "a firm looking for an office has time left to hold out");
  ok(!!own && own.tourRead.bid === undefined && own.tourRead.firstBid === undefined, "with no broker the letter carries no broker's bargaining");
  E.touched(g); E.hold(g);   // the same building with no broker on it
  ok(!!sold && E.exclusiveFeeRate(h, sold) === 0.06 && E.exclusiveFeeRate(h, own) === undefined, "a letter the broker brought pays it 6% after it is let go; one it did not bring does not");
  const ne = (l) => E.netEffectivePsf(l, l.rentPsf, l.tiPsf, l.freeM, l.bumpPct);
  ok(!!own && !!sold && sold.tourRead.bid > sold.tourRead.firstBid && ne(sold) > ne(own), `with one it opens at ${sold?.tourRead.bid} of the post, not ${sold?.tourRead.firstBid}`);
}

// 6. what the lever reads: in dollars, the same twice, and nothing moves
{
  const before = JSON.stringify(r1.s), a = E.brokerRead(r1.s, parcels, bbl), b = E.brokerRead(r1.s, parcels, bbl);
  ok(!!a && a.use === "office" && a.bargain >= 0 && a.sooner >= 0 && a.extra > 0 && JSON.stringify(a) === JSON.stringify(b) && JSON.stringify(r1.s) === before,
    `the read: $${a?.bargain.toFixed(2)} bargaining (${a?.firms} firms) + $${a?.sooner.toFixed(2)} sooner against $${a?.extra.toFixed(2)} a foot`);
}

let flats = null;
for (const l of r1.s.listings) {
  const r = E.resolveRec(parcels, r1.s, l.bbl);
  if (r?.class === "multifamily" && !E.isCommercial(r)) { const b = E.buyListing(r1.s, parcels, l.bbl, "cash", 1); if (!b.err) { flats = { s: b.s, bbl: l.bbl }; break; } }
}
if (flats) ok(!!E.setBroker(flats.s, parcels, flats.bbl, true).err, "an exclusive on an apartment building is refused");

const full = E.setBroker(g, parcels, bbl, true).s;
// let it back to its own roll, the biggest tenant taking whatever else is empty
full.holdings[bbl].tenants = structuredClone(orig);
const fh = full.holdings[bbl];
if (fh.tenants.length) { fh.tenants.sort((a, b) => b.sf - a.sf); fh.tenants[0].sf += E.vacantSf(rec, fh); fh.tenants[0].endM = full.month + 120; }
// no lease of its own ends in the month played, which would empty space again
for (const x of fh.tenants) x.endM = Math.max(x.endM, full.month + 24);
const after = E.advanceQuarter(full, parcels, bbls, loadCity(0, E.normalizeParcels).adjacency);
ok(!after.holdings[bbl]?.broker, "the exclusive lapses once the building has nothing left to let");

console.log(bad ? `broker-reach: ${bad} FAILED` : "broker-reach: OK");
process.exit(bad ? 1 : 0);
