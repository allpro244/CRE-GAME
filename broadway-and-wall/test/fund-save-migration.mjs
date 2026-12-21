// A SAVED FUND IS MEASURED HONESTLY WHEN IT COMES BACK.
//
// The LPs' review (fund.ts lpWouldEndPeriod) reads what the vehicle deployed
// off its ledger, including the construction draws `deedInvested` counts. A
// save and resume must leave that reading alone: a fund that bought still
// counts its purchase, an idle one still faces the vote. Saves from before
// version 40 are refused at load (desktop-resume.mjs), so the marks this file
// once checked for funds without a ledger have no save left to come from.
//
// Run: node test/fund-save-migration.mjs   (about half a minute: the raise's road)
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
import {creditEngine} from "./credit-engine.mjs";
const E=await creditEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls,seed,city,size } = loadCity(0, E.normalizeParcels);
let g = E.firstListings(E.newGame(12007, parcels, 20_000_000), parcels, bbls);
g.econ.phase = "expansion"; g.econ.creditIdx = 1;
g.reputation = { band: "Institutional", score: 45, rank: 2, of: 30, m: 0 };
g.sponsor = { events: [] };
const r = E.raiseFund(g); if (r.err) throw new Error(r.err);
// A raise spends RAISE_M months on the road before it closes (fund.ts tickFundRaise).
const { throughRoad } = await import(join(HERE, "fund-road.mjs"));
g = throughRoad(E, r.s, parcels, bbls, (x) => { x.reputation = { band: "Institutional", score: 45, rank: 2, of: 30, m: x.month }; x.sponsor ??= { events: [] }; });
// Actual desktop saves are stamped by the store. Only v40 is supported.
g={...g,citySeed:seed,cityIsland:city,citySize:size};
function resume(state) {
  E.touched(state);
  const result=E.prepareSaveForResume(state);
  if(!result.ok) throw Error(result.reason);
  return result.state;
}
let bad = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FAIL ") + m); if (!c) bad++; };
ok(g.fund.deedInvested === 0, `a new raise starts deedInvested at 0 (${g.fund.deedInvested})`);
const current=resume(E.restoreCheckpoint(E.checkpoint(g)));
ok(JSON.stringify(current.fund)===JSON.stringify(g.fund) && current.cash===g.cash,
  "current raised fund and sponsor cash survive desktop resume");
const mig = (edit) => { const c = structuredClone(g); edit(c.fund, c); return resume(c); };
const at = (f) => f.raisedM + 24;
// 1. new save, fund bought something: stays measured
let m = mig((f) => { f.flows.purchase = -500_000; f.cash -= 500_000; });
ok(!m.fund.deployUnmeasured, "a new-code save is never marked");
// 2. an idle fund is measured at zero, and the LPs can still end its period at month 24 (F10)
m = mig(() => {});
ok(!m.fund.deployUnmeasured && E.lpWouldEndPeriod(m.fund, at(m.fund)), "an idle fund reads as idle after a resume and is voted out at month 24");
// 3. it buys, saves and loads: its purchase still counts
{
  let a = resume(structuredClone(g));
  E.chargeFundEquity(a, 1_000_000);
  a = resume(E.restoreCheckpoint(E.checkpoint(a)));
  ok(!a.fund.deployUnmeasured, "after it buys and the game is saved and loaded again, it is still measured");
  ok(E.fundDeployment(a.fund, at(a.fund)).deployed >= 1_000_000, `and its purchase counts (${E.fundDeployment(a.fund, at(a.fund)).deployed})`);
}
// 4. resuming twice changes nothing
const m2 = resume(structuredClone(m));
ok(JSON.stringify(m2.fund) === JSON.stringify(m.fund), "resuming twice changes nothing");
process.exit(bad ? 1 : 0);
