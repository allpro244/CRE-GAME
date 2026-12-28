// A BUILDING WORTH LESS THAN ITS LOAN: the creditors leave it.
//
//   node test/seizure-shortfall.mjs
//
// Creditors owed your overdraft used to take the most valuable building whatever it owed. On one worth less than its loan
// that paid them nothing, the lender wrote off the shortfall or you paid it on your guarantee, and cash stayed below zero.
// They take what pays them (insolvency.rs pays_creditors). Its own lender deals with it, on its own file (auction.rs).
//
// Three runs from one state, differing in the loan's recourse and in whether the creditors may act this month:
//   control        the same month with no creditors
//   non-recourse   the building stays, cash and the lender's losses are the control's to the dollar
//   recourse       the same, and nothing is charged on your guarantee
//   with a mezz    the same, and Cordage loses nothing
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
import {creditEngine} from "./credit-engine.mjs";
const E=await creditEngine();
const { loadCity } = await import(pathToFileURL(join(HERE, "city.mjs")).href);
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const K = (x) => `${x < 0 ? "-" : ""}$${Math.round(Math.abs(x) / 1000)}K`;
const clone = (x) => structuredClone(x);
const TOL = 2;   // rounding at the edge of a dollar

// One let building bought with a note, then the note written up to well over
// anything a forced sale could fetch.
function setUp(seed) {
  let g = E.firstListings(E.newGame(seed, parcels, 6_000_000), parcels, bbls);
  const pick = (gg) => gg.listings.map((l) => ({ l, rec: E.resolveRec(parcels, gg, l.bbl) }))
    .filter((x) => x.rec && x.rec.class !== "land" && x.rec.bldgArea > 4000 && x.l.ask > 600_000 && x.l.ask < 3_500_000)
    .filter((x) => (E.buyQuote(gg, parcels, x.l.bbl, x.l.ask, "harbor", 1).principal ?? 0) > 0)
    .sort((a, b) => b.l.ask - a.l.ask)[0];
  let li;
  for (let m = 0; m < 36 && !(m >= 3 && (li = pick(g))); m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
  li ??= pick(g);
  if (!li) throw new Error("nothing a lender will write a note on in three years");
  const r = E.executePurchase(g, parcels, li.l.bbl, li.l.ask, "harbor", false, 1);
  if (r.err) throw new Error(r.err);
  g = clone(r.s);
  const h = g.holdings[li.l.bbl];
  h.loan.balance = h.loan.principal = Math.round(li.l.ask * 1.6);   // underwater at any price up to the mark
  g.cash = -30_000;
  { const lim = E.locLimit(g, parcels); g.loc = { balance: lim, drawnTotal: lim, interestPaid: 0 }; }
  return { g, bbl: li.l.bbl };
}

function run(g0, bbl, { recourse, seize, mezz = 0 }) {
  let g = clone(g0);
  g.holdings[bbl].loan.recourse = recourse;
  // A mezz behind the senior: Cordage's note, on the senior's own terms.
  if (mezz > 0) g.holdings[bbl].mezz = { ...g.holdings[bbl].loan, holder: "Cordage Debt Partners", balance: mezz, principal: mezz, recourse: false, monthlyPmt: Math.round(mezz * 0.01) };
  const mezzOff0 = E.lenderByName(g, "Cordage Debt Partners")?.chargeOffsTotal ?? 0;
  g.insolventMs = seize ? 5 : 0; g.underwaterMs = seize ? 5 : 0;
  const lender = g.holdings[bbl].loan.holder ?? E.productById(g.holdings[bbl].loan.product).lender;
  const off0 = E.lenderByName(g, lender)?.chargeOffsTotal ?? 0;
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  const ex = (g.exits ?? []).find((x) => x.bbl === bbl && x.forced);
  return { g, ex, cash: g.cash, chargedOff: (E.lenderByName(g, lender)?.chargeOffsTotal ?? 0) - off0,
    mezzOff: (E.lenderByName(g, "Cordage Debt Partners")?.chargeOffsTotal ?? 0) - mezzOff0 };
}

console.log("\nA BUILDING WORTH LESS THAN ITS LOAN: the creditors leave it\n");

for (const seed of (process.env.SEEDS ?? "4242,11").split(",").map(Number)) {
  const { g, bbl } = setUp(seed);
  const mark = E.ownedHoldingValue(g, parcels, g.holdings[bbl]);
  const lien = g.holdings[bbl].loan.balance;
  check(lien > mark, `seed ${seed}: the building owes ${K(lien)} and is worth ${K(mark)}`);
  for (const [name, recourse, mezz] of [["non-recourse", false, 0], ["recourse", true, 0], ["with a mezzanine loan behind", false, 300_000]]) {
    const ctl = run(g, bbl, { recourse, seize: false, mezz }), r = run(g, bbl, { recourse, seize: true, mezz });
    check(!r.ex && !!r.g.holdings[bbl], `${name}: it would pay the creditors nothing, and they leave it`);
    check(Math.abs(r.cash - ctl.cash) <= TOL, `${name}: it costs you nothing (${K(r.cash)} against ${K(ctl.cash)} with no creditors)`);
    check(r.chargedOff === ctl.chargedOff && r.mezzOff === ctl.mezzOff, `${name}: and no lender a dollar (${K(r.chargedOff - ctl.chargedOff)}, ${K(r.mezzOff - ctl.mezzOff)})`);
    check(!r.g.gameOver && r.g.news.some((n) => /creditors took nothing/.test(n.text)), `${name}: the news says so, and the firm goes on`);
    const inv = E.checkInvariants(r.g, parcels);
    check(inv.length === 0, `${name}: invariants hold${inv.length ? ` (${inv.slice(0, 2).map((v) => v.code ?? v).join("; ")})` : ""}`);
  }
}

console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);
