// ONE BUILDING, TWO VALUES? (PLAYTEST_STRATEGY.md). A bot buys every listed
// building whose ask is at or under the lender's appraisal (the number the
// acquisition screen and buyQuote show: value.ts marketAppraisal on a deed the
// player does not own), all cash so no loan sizing gets in the way, and logs,
// per purchase: the price, that appraisal, the deed's live value the month it
// closes (liveHoldingValue: what January's appraisal strikes for an owned
// deed), and the January appraisal it is then carried at (Holding.yrApprV).
// Grouped by the occupancy the listing disclosed and by class.
//
//   SEED_LIST=11,22 YEARS=2 node tools/playtest/buy-mark-probe.mjs
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const S = await import("./strategies.mjs");
const E = await import(join(ROOT, "test", ".engine.mjs"));
const { act, tape, recOf, appraisal, mean, sem, med } = S.kit;
const SEEDS = process.env.SEED_LIST ? process.env.SEED_LIST.split(",").map(Number) : S.ALL_SEEDS.slice(0, Number(process.env.SEEDS ?? 4));
const MONTHS = 12 * Number(process.env.YEARS ?? 2);
const buys = [];
const bot = (x) => {
  // the January appraisal of every deed bought, once struck
  for (const b of buys) if (b.ms === x.ms && b.jan === undefined && x.g.holdings[b.bbl]?.yrApprY !== undefined && x.g.holdings[b.bbl].yrApprY > b.y) b.jan = x.g.holdings[b.bbl].yrApprV;
  for (const li of tape(x)) {
    const A = appraisal(x.g, x.P, li.bbl);
    if (!(li.ask <= A)) continue;
    const q = E.buyQuote(x.g, x.P, li.bbl, li.ask, "cash", 1);
    if (q.equity > x.g.cash * 0.5) continue;
    const rec = recOf(x, li.bbl);
    if (!act(x, E.buyListing(x.g, x.P, li.bbl, "cash", 1), "bought") || !x.g.holdings[li.bbl]) continue;
    const h = x.g.holdings[li.bbl];
    buys.push({ ms: x.ms, bbl: li.bbl, y: Math.floor(x.g.month / 12), cls: rec.class, occ: li.occ ?? NaN, cond: li.cond, reason: li.reason, seller: li.sellerId ? "firm" : li.receiverFor || li.loanBasis !== undefined ? "lender" : "holder",
      px: li.ask, appr: A, live: E.liveHoldingValue(x.g, recOf(x, li.bbl), h, x.P), physOcc: E.physicalOcc(recOf(x, li.bbl), h) });
  }
};
for (const ms of SEEDS) {
  // a run with cash to spare: the strategy harness's bankroll, bought until half the cash is gone per deed
  S.play("buyMark", ms, MONTHS, (x) => { x.ms = ms; bot(x); });
}
const show = (lab, a) => {
  if (!a.length) return;
  const r1 = a.map((b) => b.live / b.px), r2 = a.filter((b) => b.jan).map((b) => b.jan / b.px), r0 = a.map((b) => b.appr / b.px);
  console.log(`${lab.padEnd(26)} n ${String(a.length).padStart(3)}  appraisal/price ${med(r0).toFixed(3)}  live value at close/price ${med(r1).toFixed(3)} (mean ${mean(r1).toFixed(3)} ±${sem(r1).toFixed(3)})  January mark/price ${r2.length ? med(r2).toFixed(3) : "—"} (n ${r2.length}, mean ${r2.length ? mean(r2).toFixed(3) : "—"})  below 0.9: ${r1.filter((v) => v < 0.9).length}`);
};
console.log(`${buys.length} purchases at or under the lender's appraisal, ${SEEDS.length} seeds x ${MONTHS / 12} years`);
show("all", buys);
for (const c of ["office", "retail", "industrial", "multifamily"]) show(c, buys.filter((b) => b.cls === c));
show("listing occ < 50%", buys.filter((b) => b.occ < 0.5));
show("listing occ 50-85%", buys.filter((b) => b.occ >= 0.5 && b.occ < 0.85));
show("listing occ >= 85%", buys.filter((b) => b.occ >= 0.85));
show("listing occ undisclosed", buys.filter((b) => !Number.isFinite(b.occ)));
for (const s of ["holder", "firm", "lender"]) show(`seller ${s}`, buys.filter((b) => b.seller === s));
for (const c of ["poor", "worn", "standard", "good", "excellent"]) show(`cond ${c}`, buys.filter((b) => b.cond === c));
const worst = buys.slice().sort((a, b) => a.live / a.px - b.live / b.px).slice(0, 6);
for (const b of worst) console.log(`   worst: seed ${b.ms} ${b.bbl} ${b.cls} ${b.cond} listing occ ${b.occ} phys occ ${b.physOcc.toFixed(2)} price ${(b.px / 1e3).toFixed(0)}K appraisal ${(b.appr / 1e3).toFixed(0)}K live ${(b.live / 1e3).toFixed(0)}K January ${b.jan ? (b.jan / 1e3).toFixed(0) + "K" : "—"}`);
// the deepest discounts: who sold, and what the deed went on to be worth
const best = buys.slice().sort((a, b) => b.appr / b.px - a.appr / a.px).slice(0, 8);
for (const b of best) console.log(`   cheapest: seed ${b.ms} ${b.bbl} ${b.cls} ${b.cond} seller ${b.seller}/${b.reason} occ ${Number.isFinite(b.occ) ? b.occ.toFixed(2) : "—"} price ${(b.px / 1e3).toFixed(0)}K appraisal ${(b.appr / 1e3).toFixed(0)}K (x${(b.appr / b.px).toFixed(2)}) live ${(b.live / 1e3).toFixed(0)}K January ${b.jan ? (b.jan / 1e3).toFixed(0) + "K" : "—"}`);
const r = buys.map((b) => b.appr / b.px);
console.log(`appraisal/price: share over 1.5 ${(r.filter((v) => v > 1.5).length / r.length * 100).toFixed(0)}%, over 2 ${(r.filter((v) => v > 2).length / r.length * 100).toFixed(0)}%`);
