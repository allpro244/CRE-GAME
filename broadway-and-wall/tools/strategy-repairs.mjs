// DOES REPLACING WORN PARTS PAY? (FINDINGS_STRATEGIES.md) A buyer with $60M buys up to 15 listed buildings in poor
// condition for cash, twice over the same town: once with "Replace parts when due" off (the game's default), once on.
//   node tools/strategy-repairs.mjs <market seed> <map seed> [months]
import { rsEngine } from "../test/rs-engine.mjs";
import { makeCity } from "../src/citygen/index.mjs";
const [econ, city, months = 60] = process.argv.slice(2).map(Number);
const E = await rsEngine();
const arm = (on) => {
  const c = makeCity("somewhere", city, { size: "town", density: "village", streets: "natural", parks: "medium" });
  const P = c.parcels, B = Object.keys(P); E.normalizeParcels(P);
  let g = E.firstListings(E.newGame(econ, P, 60_000_000, undefined, { citySize: "town", cityLots: B.length }), P, B); E.loadTown(P, c.adjacency);
  g.autoLeaseNew = true; E.touched(g);
  let paid = 0, due = 0, repl = 0; const got = [];
  for (const l of [...g.listings]) {
    const r = E.resolveRec(P, g, l.bbl);
    if (got.length >= 15 || r.class === "land" || !r.bldgArea || l.halfBuilt || l.ask > 6e6 || !["worn", "obsolete"].includes(l.cond ?? E.initialCondition(r))) continue;
    const x = E.executePurchase(g, P, l.bbl, l.ask, "cash", false, 1);
    if (x.err || !x.s.holdings[l.bbl]) continue;
    g = x.s; got.push(l.bbl); paid += l.ask;
    for (const row of E.partSchedule(g, r, g.holdings[l.bbl], 1)) if (row.m <= g.month) due += row.cost;
    if (on) g = E.setOps(g, l.bbl, { autoReplace: true });
  }
  const snap = () => got.reduce((a, b) => { const h = g.holdings[b]; if (h) { a.v += E.ownedHoldingValue(g, P, h); a.noi += E.ownedHoldingNoiYr(g, P, h); a.c += h.condIdx / got.length; } return a; }, { v: 0, noi: 0, c: 0 });
  const s0 = snap(), rows = [];
  for (let m = 1; m <= months; m++) {
    g = E.advanceMonth(g, P, B, c.adjacency);
    for (const l of [...g.lois]) if (g.holdings[l.bbl] && E.loiNeedsPrincipal(g, l)) { const x = E.respondLOI(g, P, l.id, "accept", true); if (!x.err) g = x.s; }
    if (m % 12 === 0) { const k = g.books.reduce((a, y) => a + y.capex, 0), n = g.books.reduce((a, y) => a + y.noi - y.leasing, 0); rows.push({ m, ...snap(), capex: k, income: n }); }
  }
  return { n: got.length, paid, due, s0, rows };
};
const off = arm(false), on = arm(true);
console.log(JSON.stringify({ econ, n: off.n, paid: off.paid, due: off.due, start: off.s0, off: off.rows, on: on.rows }));
process.exit(0);
