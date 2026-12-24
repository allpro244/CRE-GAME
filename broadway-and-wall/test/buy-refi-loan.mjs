// ONE RENT ROLL, ONE CUT. A lender refinancing a building lends less where one tenant pays most of the rent, the leases
// are about to end or the tenants' industry is shrinking (month/balloon.rs collateral_haircut_why). The same lender
// lending on the same building the same month to its buyer did not: 87% to buy and 70% to refinance (PLAYTEST_RICHES.md
// section 4, item 5). Buys each listed building for cash and asks its lenders to refinance it that day.
//
//   RS_TYPED=<dir> node test/buy-refi-loan.mjs
import { rsEngine } from "./rs-engine.mjs";
import { makeCity } from "../src/citygen/index.mjs";
const E = await rsEngine();
let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
let n = 0, cutN = 0, far = 0, gap = 0, worst = 0, closed = 0, off = 0;
for (const [run, city] of [[12007, 7], [4242, 11], [31337, 23]]) {
  const { parcels: P, adjacency: adj } = makeCity("somewhere", city, { size: "town", density: "village", streets: "natural" });
  const bbls = Object.keys(P);
  E.normalizeParcels(P);
  let g = E.firstListings(E.newGame(run, P, 60_000_000), P, bbls);
  E.loadTown(P, adj);
  for (let m = 0; m < 9; m++) {
    if (m % 4 === 0) for (const l of g.listings.slice(0, 40)) {
      const rec = E.resolveRec(P, g, l.bbl);
      if (!rec || rec.class === "land" || !l.roll?.length || l.ask > 12_000_000) continue;
      const own = E.executePurchase(g, P, l.bbl, l.ask, "cash", false, 1);
      if (own.err || !own.s.holdings[l.bbl]) continue;
      const refi = E.refiQuotes(own.s, P, l.bbl), cost = own.s.holdings[l.bbl].costBasis;
      for (const r of refi.quotes) {
        if (r.id === "land" || !r.available || !(r.maxProceeds > 0)) continue;
        const b = E.buyQuote(g, P, l.bbl, l.ask, r.id, 1);
        if (!(b.principal > 0)) continue;
        const buy = b.principal / b.uwBasis, re = r.maxProceeds / Math.min(refi.value, cost);
        n++; if (r.haircut < 0.95) cutN++;
        gap += buy - re; worst = Math.max(worst, buy - re); if (buy - re > 0.06) far++;
        // the loan that closes is the loan quoted, its payment struck on that balance
        if (r.haircut < 0.95 && closed < 20) {
          const d = E.executePurchase(g, P, l.bbl, l.ask, r.id, false, 1), loan = d.s?.holdings?.[l.bbl]?.loan;
          if (loan) { closed++; if (Math.abs(loan.balance - b.principal) > 1 || !(loan.monthlyPmt > 0) || loan.monthlyPmt > loan.balance * 0.02) off++; }
        }
      }
    }
    g = E.advanceMonth(g, P, bbls, adj);
  }
}
console.log(`  ..    ${n} loans, ${cutN} on buildings whose leases cut a refinance; buying lends ${(100 * gap / n).toFixed(1)} points more on average, ${(100 * worst).toFixed(0)} at most, over 6 more on ${far}`);
check(cutN > 20, `buildings with such leases were tested (${cutN} loans)`);
check(far <= n * 0.03, `a lender lends no more than 6 points more to buy than to refinance (${far} of ${n} do)`);
check(closed > 0 && off === 0, `the loan that closes is the loan quoted (${off} of ${closed} differ)`);
if (bad) { console.error(`\nFAIL: ${bad}`); process.exit(1); }
console.log("\nok, buying and refinancing read the same rent roll the same way");
