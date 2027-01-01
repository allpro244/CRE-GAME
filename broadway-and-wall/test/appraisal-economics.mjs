// Controlled forks of actual new-game deeds. No saved slot or stored town is mutated.
import assert from "node:assert/strict";
process.env.BW_SEED = "12007";
process.env.BW_SIZE = "hamlet";
const { rsEngine } = await import("./rs-engine.mjs");
const { loadCity, appWhere } = await import("./city.mjs");
const E = await rsEngine();
const c = loadCity(0, E.normalizeParcels);
const { parcels:p, bbls:b, adjacency:a } = c;
E.loadTown(p, a);
const start = E.firstListings(E.newGame(12007,p,20e6,{},appWhere(c)),p,b);
const advance = s => E.advanceMonth(s,p,b,a);
const copy = s => E.restoreCheckpoint(E.checkpoint(s));
function buy(id) {
  const l = start.listings.find(l => l.bbl === id);
  assert.ok(l, id);
  const contract = E.negotiate(start,p,id,l.ask,false);
  assert.ok(contract.s.talks[id]?.agreed, contract.err);
  const closed = E.closeDeal(contract.s,p,id,"cash",1);
  assert.ok(closed.s.holdings[id], closed.err);
  return closed.s;
}
const id = "1000640006";
const deed = buy(id);
const bridge = s => E.valueBridge(s,E.resolveRec(p,s,id),s.holdings[id],p);
const worn = structuredClone(deed);
worn.holdings[id].parts = {roof:0.2,facade:0.2,mech:0.2,lobby:0.2};
// (the building stands at its parts' condition, as the engine keeps it)
worn.holdings[id].condIdx = 0.2;
worn.holdings[id].condition = "obsolete";
const initial = bridge(worn);
assert.ok(initial.parts.repairs > 0);
// the mark takes the bill off only where it values the building as repaired; else the wear is in its rent alone
assert.ok(initial.parts.catchUp === 0 || Math.abs(initial.parts.catchUp - initial.parts.repairs) < 0.01);
assert.equal(initial.steps.some(x => x.key === "catchUp"), initial.parts.catchUp > 0);
assert.ok(!initial.steps.some(x => x.key === "groundRent"));
assert.ok(Math.abs(initial.steps.reduce((sum,x) => sum+x.v,0) - initial.total) < 0.01);
let full = 0, relieved = 0;
for (const component of ["roof","facade","systems","lobby"]) {
  const job = E.startPrograms(worn,p,id,[{id:component}]);
  assert.ok(!job.err, job.err);
  const remaining = bridge(job.s).parts.repairs;
  const spend = worn.cash - job.s.cash;
  assert.ok(remaining > 0 && remaining < initial.parts.repairs);
  assert.ok(initial.parts.repairs - remaining <= spend + 0.51);
  // (work paid for counts from the day it is paid for)
  assert.ok(bridge(job.s).parts.value >= initial.parts.value);
  full += spend;
  relieved += initial.parts.repairs - remaining;
}
assert.ok(initial.parts.repairs <= full + 2);
assert.ok(Math.abs(initial.parts.repairs - relieved) < 0.01);
console.log("All four jobs credit only their own work. Ground rent, bridge and replacement limits agree.");
const apt = "1000570001";
const original = buy(apt);
const quote = E.renovationFunding(p[apt],original);
assert.ok(quote.buyout > 0);
assert.equal(quote.work + quote.buyout + quote.refunds, quote.total);
const poor = structuredClone(original);
poor.cash = quote.work;
// Exhaust the revolver in this synthetic case so only construction is affordable.
poor.loc.balance = 1e8;
assert.equal(E.spendable(poor,p,true).total,quote.work);
const denied = E.startRenovation(poor,p,apt);
assert.ok(denied.err);
assert.equal(denied.s.cash,poor.cash);
assert.equal(denied.s.holdings[apt].occ,original.holdings[apt].occ);
const gut = E.startRenovation(original,p,apt);
assert.ok(!gut.err,gut.err);
assert.equal(original.cash - gut.s.cash,quote.total);
assert.equal(gut.s.holdings[apt].occ,0);
assert.ok(quote.months > 6 && gut.s.news[0].text.includes(`${quote.months} months`));
assert.ok(E.startPrograms(gut.s,p,apt,[{id:"roof"}]).err);
let working = copy(gut.s);
for (let m=1;m<=quote.months;m++) {
  working = advance(working);
  assert.equal(working.holdings[apt].renovatingUntilM != null, m<quote.months);
}
console.log("Renovation funding, refusal, reload and completion OK",quote);
assert.ok(Object.values(start.econ.parkingFill).every(v => v >= 0 && v <= 1));
const empty = structuredClone(start);
empty.econ.parkingFill = {};
E.use(empty);
for (const lot of b.filter(i => p[i].class === "land")) {
  assert.equal(E.lotStatementYr(p[lot],empty.econ,false).park,0);
}
const old = structuredClone(start);
delete old.econ.parkingFill;
const resumed = advance(copy(old));
assert.ok(resumed.econ.parkingFill);
assert.equal(E.checkpoint(resumed),E.checkpoint(advance(copy(old))));
console.log("Parking demand, legacy state and deterministic replay OK");
