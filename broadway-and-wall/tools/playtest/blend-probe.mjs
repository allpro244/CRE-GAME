// BLEND AND EXTEND ON THE MARK (PLAYTEST_STRATEGY.md). Static probe: play
// holdL_any for YEARS, then extend every tenant the desk will extend
// (blendExtend, the leasing screen's action) and read, before and after, with
// no month advanced: each deed's live value (liveHoldingValue, what January's
// appraisal strikes), contract NOI (ownedHoldingNoiYr), the commission paid,
// and each extension's terms against the market the quote itself reports.
//
//   SEED_LIST=11,22 YEARS=3 node tools/playtest/blend-probe.mjs
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const S = await import("./strategies.mjs");
const E = await import(join(ROOT, "test", ".engine.mjs"));
const SEEDS = process.env.SEED_LIST ? process.env.SEED_LIST.split(",").map(Number) : S.ALL_SEEDS.slice(0, Number(process.env.SEEDS ?? 4));
const YEARS = Number(process.env.YEARS ?? 3);
const { mean, sem, med } = S.kit;
const all = [];
for (const ms of SEEDS) {
  const { g, P } = S.playState("holdL_any", ms, YEARS * 12);
  let s = g, cost = 0;
  const ext = [];
  for (const h of Object.values(g.holdings)) {
    const rec = E.resolveRec(P, g, h.bbl);
    if (!rec || rec.class === "land") continue;
    const v0 = E.liveHoldingValue(s, rec, s.holdings[h.bbl], P), n0 = E.ownedHoldingNoiYr(s, P, s.holdings[h.bbl]);
    let did = 0;
    for (let i = 0; i < (h.tenants?.length ?? 0); i++) {
      const q = E.blendExtendQuote(s, rec, s.holdings[h.bbl], i);
      if (!q) continue;
      const c0 = s.cash;
      const r = E.blendExtend(s, P, h.bbl, i);
      if (r.err) continue;
      s = r.s; did++; cost += q.cost;
      ext.push({ cls: rec.class, over: q.current / q.market, newOver: q.newRent / q.market, addM: q.addM, leftM: (q.newEndM - q.addM) - s.month, sf: q.sf });
    }
    if (!did) continue;
    const v1 = E.liveHoldingValue(s, rec, s.holdings[h.bbl], P), n1 = E.ownedHoldingNoiYr(s, P, s.holdings[h.bbl]);
    all.push({ ms, cls: rec.class, did, v0, v1, n0, n1 });
  }
  const mine = all.filter((a) => a.ms === ms);
  console.log(`seed ${ms}: ${ext.length} extensions on ${mine.length} buildings · value ${(mine.reduce((a, b) => a + b.v0, 0) / 1e6).toFixed(2)}M -> ${(mine.reduce((a, b) => a + b.v1, 0) / 1e6).toFixed(2)}M · NOI ${(mine.reduce((a, b) => a + b.n0, 0) / 1e3).toFixed(0)}K -> ${(mine.reduce((a, b) => a + b.n1, 0) / 1e3).toFixed(0)}K · commissions ${(cost / 1e3).toFixed(0)}K`);
  for (const e of ext.slice(0, 6)) console.log(`   ${e.cls} ${e.sf}sf: rent/market ${e.over.toFixed(2)} -> ${e.newOver.toFixed(2)}, ${e.leftM}m left + ${e.addM}m added`);
}
const r = all.map((a) => a.v1 / a.v0);
console.log(`\n${all.length} buildings over ${SEEDS.length} seeds: value after/before mean ${mean(r).toFixed(3)} (s.e. ${sem(r).toFixed(3)}), median ${med(r).toFixed(3)}, up ${r.filter((v) => v > 1.001).length} down ${r.filter((v) => v < 0.999).length}; NOI after/before median ${med(all.map((a) => a.n1 / a.n0)).toFixed(3)}`);
