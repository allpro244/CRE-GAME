// RS_TYPED=<typed build> node test/sale-page-after.mjs [--say]
// THE SELL PAGE AGAINST THE SALE (FINDINGS_FIRST_TIME_PLAYER.md 14). Buildings bought with a loan, held and sold: the
// equity multiple the page shows at a price, against the one the sales record writes when it closes at that price; and
// the broker's estimate of the best bid, against the best bid that came.
import { closeSale } from "./close-now.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { rsEngine, typedDir } from "./rs-engine.mjs";
import { loadCity, appWhere } from "./city.mjs";

const SEEDS = (process.env.SEEDS ?? "4242,12007,31337").split(",").map(Number), say = process.argv.includes("--say");
const mid = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
/** src/ui/deedMarks.ts multipleSoldAt */
const multipleSoldAt = (r, cash) => {
  const last = r.monthNet + cash, put = r.equityIn - Math.max(0, -r.monthNet) + Math.max(0, -last);
  return (r.cashBack - Math.max(0, r.monthNet) + Math.max(0, last)) / Math.max(1, put);
};

async function runSeed(seed) {
  const E = await rsEngine(), city = loadCity(), { parcels, adjacency } = city, bbls = Object.keys(parcels), out = [];
  let g = E.firstListings(E.newGame(seed, parcels, 120e6, undefined, appWhere(city)), parcels, bbls);
  const mine = [], per = {};
  for (const li of g.listings) {
    const rec = E.resolveRec(parcels, g, li.bbl);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0) || li.halfBuilt || li.ask > 8e6 || (per[rec.class] ?? 0) >= 3) continue;
    const b = [E.executePurchase(g, parcels, li.bbl, li.ask, "agencyArm", false, 1), E.executePurchase(g, parcels, li.bbl, li.ask, "harborFloat", false, 1), E.executePurchase(g, parcels, li.bbl, li.ask, "cash", false, 1)].find((x) => !x.err);
    if (!b) continue;
    g = b.s; per[rec.class] = (per[rec.class] ?? 0) + 1; mine.push(li.bbl);
  }
  for (let m = 0; m < 14; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
  const est = {};
  for (const bbl of mine) {
    const h = g.holdings[bbl], rec = E.resolveRec(parcels, g, bbl);
    if (!h || h.sale) continue;
    const v = E.ownedHoldingValue(g, parcels, h), r = E.listForSale(g, parcels, bbl, Math.round(v), "marketed");
    if (r.err) continue;
    est[bbl] = { v, est: E.streetBestBid(g, parcels, rec, { bbl, ask: v, cond: h.condition, condIdx: h.condIdx }), best: 0, cls: rec.class };
    est[bbl].range = E.bestBidRange(est[bbl].est);
    g = r.s;
  }
  const exits0 = g.exits?.length ?? 0;
  for (let m = 0; m < 7; m++) {
    // take the best bid on each as it comes, and note what the page says of an offer in the month it closes
    for (const bbl of Object.keys(est)) {
      const live = (g.holdings[bbl]?.sale?.bids ?? []).map((b, i) => ({ i, ...b })).filter((b) => !b.dropped).sort((a, b) => b.price - a.price);
      if (!live.length) continue;
      est[bbl].best = Math.max(est[bbl].best, live[0].price);
      const r = E.acceptBid(g, parcels, bbl, live[0].i);
      if (!r.err) g = r.s;
    }
    for (const bbl of Object.keys(est)) {
      const h = g.holdings[bbl], o = h?.sale?.offer;
      if (!o) continue;
      const p = E.saleProceedsToSeller(g, parcels, h, o.price), ret = E.returnsToDate(g, parcels).find((x) => x.bbl === bbl);
      if (ret) est[bbl].page = { m: g.month, px: o.price, mult: multipleSoldAt(ret, p.net - p.loanPayoff - p.kick - p.breakFee - p.release - p.bills) };
      const r = closeSale(E, g, parcels, bbl);
      if (!r.err) g = r.s;
    }
    g = E.advanceMonth(g, parcels, bbls, adjacency);
  }
  for (const [bbl, x] of Object.entries(est)) {
    const e = (g.exits ?? []).slice(exits0).find((y) => y.bbl === bbl);
    out.push({ seed, bbl, ...x, sold: e ? { px: e.price, m: e.soldM, mult: e.equityIn ? e.equityOut / e.equityIn : null } : null });
  }
  return out;
}

if (process.env.SALE_PAGE_CHILD) process.stdout.write(JSON.stringify(await runSeed(SEEDS[0])));
else {
  process.env.RS_TYPED = typedDir();
  const out = (await Promise.all(SEEDS.map((seed) => new Promise((yes, no) => {
    const ch = spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, SEEDS: String(seed), SALE_PAGE_CHILD: "1" }, stdio: ["ignore", "pipe", "inherit"] });
    let text = ""; ch.stdout.on("data", (d) => { text += d; });
    ch.on("close", (code) => (code ? no(new Error(`seed ${seed} failed`)) : yes(JSON.parse(text))));
  })))).flat();
  if (say) for (const r of out) console.log(JSON.stringify(r));
  const sold = out.filter((r) => r.sold?.mult && r.page && Math.abs(r.sold.px - r.page.px) < 1), bids = out.filter((r) => r.best > 0);
  // (one figure, to the dollar the record rounds to)
  for (const r of sold) assert.ok(Math.abs(r.page.mult - r.sold.mult) < 0.001, `${r.bbl} seed ${r.seed}: page ${r.page.mult.toFixed(3)}x, record ${r.sold.mult.toFixed(3)}x`);
  assert.ok(sold.length >= 5 && bids.length >= 12, JSON.stringify({ sold: sold.length, bids: bids.length }));
  const miss = mid(bids.map((r) => Math.abs(Math.min(r.v, r.est) - r.best) / r.v));
  assert.ok(miss < 0.15, `the middle estimate misses the best bid by ${(100 * miss).toFixed(0)}% of the appraisal`);
  // the range the page gives beside the estimate holds at least a third of the best bids that come
  const inside = bids.filter((r) => r.best >= r.range.lo && r.best <= r.range.hi).length / bids.length;
  assert.ok(inside >= 0.33 && inside <= 0.85, `${(100 * inside).toFixed(0)}% of best bids inside the range`);
  console.log("The Sell page against the sale", { sold: sold.length, soldUnderCost: sold.filter((r) => r.sold.mult < 1).length, bids: bids.length, bestBidOfAppraisal: +mid(bids.map((r) => r.best / r.v)).toFixed(2), estimateMissesBy: `${(100 * miss).toFixed(0)}%`, insideTheRange: `${(100 * inside).toFixed(0)}%` });
}
