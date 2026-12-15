// FLATS AT AN ASK OVER THE MARKET: buy blocks of flats, set each one's ask to
// +0/+25/+50/+100% of the market (or PCTS=-10,-5,0,5,10,15,20), and watch
// occupancy, the city's flat vacancy, and the rent the roll signs at against
// the market rent the file shows. DOOR=1 also prints each block's door every
// month: leads toured, would pay the ask, signed, moved out.
//   CITY_SEEDS=1 SEED=0 MONTHS=36 [N=8] [MAXK=20] [PCTS=...] [FREEW=0,4,8] [SCORE=top|bottom] [DOOR=1] node tools/flats-ask.mjs
import * as E from "../test/.engine.mjs";
import { loadCity } from "../test/city.mjs";

const MONTHS = +(process.env.MONTHS ?? 36), seedIx = +(process.env.SEED ?? 0);
const PCTS = (process.env.PCTS ?? "0,25,50,100").split(",").map(Number);
// FREEW=0,4,8,...: weeks free posted on each block in turn (the flats card's concessions, FLATS_SEARCH_PLAN step 6)
const FREEW = process.env.FREEW ? process.env.FREEW.split(",").map(Number) : null;
const { parcels, bbls, adjacency, seed } = loadCity(seedIx, E.normalizeParcels);
let g = E.newGame(seed, parcels);
g = E.firstListings(g, parcels, bbls);
g.cash = 5e8;
const mine = [];
const flatLetters = [];
// SCORE=top|bottom: buy the listed blocks with the best (or worst) building score first (the whole-town check, FLATS_SEARCH_PLAN step 7)
const scoreOf = (bbl) => { const r = E.resolveRec(parcels, g, bbl); return r ? E.overallScore(r, g.econ, "multifamily") : 0; };
const listed = [...g.listings];
if (process.env.SCORE) listed.sort((p, q) => (process.env.SCORE === "bottom" ? 1 : -1) * (scoreOf(p.bbl) - scoreOf(q.bbl)));
for (const l of listed) {
  const r = E.resolveRec(parcels, g, l.bbl);
  if (!r || !((E.mixOf(r).multifamily ?? 0) >= 0.5)) continue;
  // MAXK=20: only blocks of under 20k sf of flats (the small blocks), so the player's own big empty blocks do not move the town
  if (process.env.MAXK && E.useRentableSf(r, "multifamily") >= +process.env.MAXK * 1000) continue;
  const b = E.buyListing(g, parcels, l.bbl, "cash", 1);
  if (!b.err) { g = b.s; mine.push(l.bbl); }
  if (mine.length >= +(process.env.N ?? 8)) break;
}
mine.forEach((bbl, i) => { g.holdings[bbl].stance = E.askStanceOfPct(PCTS[i % PCTS.length]); if (FREEW) g.holdings[bbl].flatsFreeW = FREEW[i % FREEW.length]; });
const row = (bbl) => {
  const h = g.holdings[bbl], rec = E.resolveRec(parcels, g, bbl);
  const mkt = E.useRentPsfYr(rec, g.econ, h.condition, "multifamily", h.condIdx);
  const sf = E.useRentableSf(rec, "multifamily");
  // the leases in place (households let the player's flats lease by lease: Holding.flats.l), and those signed in the last 6 months
  const L = h.flats?.l ?? [], m = g.month;
  const avg = (ls) => { const sfs = ls.reduce((a, x) => a + x.sf, 0); return sfs > 0 ? ls.reduce((a, x) => a + x.sf * x.rent, 0) / sfs / mkt : NaN; };
  return { ask: E.askPctOfStance(h.stance), sf, occ: h.occ ?? 0, roll: avg(L), fresh: avg(L.filter((x) => x.endM > m + 6)), sc: Math.round(E.overallScore(rec, g.econ, "multifamily", h.condIdx)), fw: h.flats?.fw ?? 0 };
};
const cityVac = () => { const e = g.econ; return 1 - (e.occupied?.multifamily ?? 0) / Math.max(1, e.stock?.multifamily ?? 1); };
console.log(`seed ${seedIx}: ${mine.length} blocks; city flats stock ${Math.round(g.econ.stock?.multifamily ?? 0)} sf`);
for (let m = 0; m <= MONTHS; m++) {
  if (m % 6 === 0) console.log(`m${String(m).padStart(3)} city flat vacancy ${(cityVac() * 100).toFixed(1)}%  ` + mine.map((b) => { const r = row(b); return `[+${r.ask}%${FREEW ? ` ${r.fw}wk` : ""} ${Math.round(r.sf / 1000)}k sc${r.sc} occ ${Math.round(r.occ * 100)}% roll ${r.roll.toFixed(2)} new ${r.fresh.toFixed(2)}]`; }).join(" "));
  if (process.env.DOOR && m > 0) console.log(`  door m${m} ` + mine.map((b, i) => { const f = g.holdings[b]?.flats; return `[${PCTS[i % PCTS.length]}%: ${f && f.m === g.month ? `${f.ld ?? 0} toured ${f.yes} yes ${f.in} in ${f.out} out` : "-"}]`; }).join(" "));
  if (g.gameOver) g = { ...g, gameOver: null, cash: 5e8 };
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  // Flats are let on posted terms: a household takes them or walks. No letter, counter or card
  // ever comes to the player for a flat (FLATS_SEARCH_PLAN.md, owner 2026-12-14); fail if one does.
  for (const l of g.lois ?? []) if (l.use === "multifamily" || (!l.use && mine.includes(l.bbl) && (g.holdings[l.bbl]?.flats))) flatLetters.push({ m: g.month, kind: l.kind, bbl: l.bbl });
  g.cash = Math.max(g.cash, 1e8);
  mine.forEach((bbl, i) => { if (g.holdings[bbl]) { g.holdings[bbl].stance = E.askStanceOfPct(PCTS[i % PCTS.length]); if (FREEW) g.holdings[bbl].flatsFreeW = FREEW[i % FREEW.length]; } });
}
if (flatLetters.length) { console.error(`FAIL: ${flatLetters.length} letters for flats reached the player`, JSON.stringify(flatLetters.slice(0, 5))); process.exit(1); }
console.log("no letters for flats: households took the posted terms or walked");
