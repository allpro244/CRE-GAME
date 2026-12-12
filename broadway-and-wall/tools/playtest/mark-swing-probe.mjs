// WHY DOES AN UNLEVERED BOOK'S MARK SWING? (PLAYTEST_STRATEGY.md). Plays the
// holdU_any strategy bot and prints, every month from FROM to TO: the book's
// gross value at the mark (the year's held appraisal), its live value
// (liveHoldingValue, what January strikes), its contract NOI, the class cap
// index, the phase, and the appraisal's market-conditions factor (marketAdj),
// averaged over the deeds.
//
//   SEED_LIST=550991 FROM=130 TO=175 node tools/playtest/mark-swing-probe.mjs
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const S = await import("./strategies.mjs");
const E = await import(join(ROOT, "test", ".engine.mjs"));
const ms = Number(process.env.SEED_LIST ?? 550991), FROM = Number(process.env.FROM ?? 130), TO = Number(process.env.TO ?? 175);
const bot = S.BOTS[process.env.BOT ?? "holdU_any"];
S.play("swing", ms, TO, (x) => {
  bot(x);
  if (x.g.month < FROM || (x.g.month % 3 !== 0 && x.g.month % 12 !== 0 && x.g.month % 12 !== 1)) return;
  let mark = 0, live = 0, noi = 0, adj = 0, n = 0;
  for (const h of Object.values(x.g.holdings)) {
    const rec = E.resolveRec(x.P, x.g, h.bbl);
    if (!rec || rec.class === "land") continue;
    mark += E.ownedHoldingValue(x.g, x.P, h); live += E.liveHoldingValue(x.g, rec, h, x.P); noi += E.ownedHoldingNoiYr(x.g, x.P, h);
    adj += E.marketAdj(x.g, rec); n++;
  }
  const cap = x.g.econ.capRate;
  console.log(`m${x.g.month} ${x.g.econ.phase.padEnd(10)} deeds ${n} mark $${(mark / 1e6).toFixed(2)}M live $${(live / 1e6).toFixed(2)}M NOI $${(noi / 1e3).toFixed(0)}K NOI/mark ${(noi / mark * 100).toFixed(1)}% marketAdj ${(adj / n).toFixed(3)} cap ${JSON.stringify(cap)} rate ${x.g.econ.indexRate?.toFixed(2)} cash $${(x.g.cash / 1e6).toFixed(2)}M NW $${(E.netWorth(x.g, x.P) / 1e6).toFixed(2)}M`);
});
