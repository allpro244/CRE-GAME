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
function buy(id) {
  const l = start.listings.find(l => l.bbl === id);
  assert.ok(l, id);
  const contract = E.negotiate(start,p,id,l.ask,false);
  assert.ok(contract.s.talks[id]?.agreed, contract.err);
  const closed = E.closeDeal(contract.s,p,id,"cash",1);
  assert.ok(closed.s.holdings[id], closed.err);
  return closed.s;
}
// (a listed building with no apartments in it: the lease below is on all of it, and flats are let another way)
const id = start.listings.find((l) => { const r = E.resolveRec(p,start,l.bbl); return r?.bldgArea > 0 && !["land","multifamily"].includes(r.class) && !(E.useRentableSf(r,"multifamily") > 0); })?.bbl;
assert.ok(id, "a listed building with no apartments");
// Keep this synthetic lease separate from the organic campaign. Give the tenant
// the whole building on a gross lease so recoveries cannot obscure the PV check.
const base = buy(id);
const rec = E.resolveRec(p,base,id);
const lease0 = Object.values(start.econ.streetRolls).flatMap((r) => r.t).find((t) => t.use === E.resolveRec(p,start,id).class && !t.defaulted);
assert.ok(lease0);
const near = (x,y) => assert.ok(Math.abs(x-y)<0.01, `${x} vs ${y}`);
function fixture(q, years = 2) {
  const s = structuredClone(base), h=s.holdings[id];
  h.parts={roof:q,facade:q,mech:q,lobby:q};
  h.condIdx=q;
  h.condition=q<0.34?"obsolete":q<0.52?"worn":q<0.78?"standard":"good";
  // the deed may open with nobody in it, so the lease to write on is one off the street
  const tenant=lease0;
  h.tenants=[{...tenant,net:false,recovery:"gross",rentPsf:30,endM:s.month+12*years,
    sf:E.rentableSf(rec),freeUntilM:s.month,defaulted:false}];
  return s;
}
function bridge(s){
  const v=E.valueBridge(s,rec,s.holdings[id],p);
  near(v.steps.reduce((x,t)=>x+t.v,0),v.total);
  const t=v.parts;
  near(t.value,Math.max(t.floor,t.runOff,t.marked-t.abate-t.catchUp)+t.tAbPv);
  assert.ok(t.runOff<=Math.max(0,t.marked-t.abate));
  assert.ok(v.mark>=0 && v.mark<=t.value+0.01);
  return t;
}
const s=fixture(0.2), h=s.holdings[id], t=bridge(s);
const annual=E.operatingStatement(rec,s.econ,h,s.month).noi;
const upkeep=12*E.capPlanBillMo(E.replacementCost(rec,s.econ),E.condWear(rec,s.month),1);
const inflation=s.econ.nat?.inflExp??0.02;
const rate=t.cap+Math.max(0.02,inflation);
const pv=y=>(1-(1+rate)**(-y))/rate;
assert.ok(t.runOff>0);
near(t.runOff,(annual-upkeep)*pv(2));
const free=fixture(0.2);
free.holdings[id].tenants[0].freeUntilM=s.month+6;
near(bridge(free).runOff,t.runOff-h.tenants[0].sf*30*0.96*pv(0.5));
for (const change of [{defaulted:true},{endM:s.month},{freeUntilM:s.month+24},{rentPsf:0}]) {
  const v=fixture(0.2);
  Object.assign(v.holdings[id].tenants[0],change);
  near(bridge(v).runOff,0);
}
const empty=fixture(0.2);
empty.holdings[id].tenants=[];
near(bridge(empty).runOff,0);
assert.ok(bridge(fixture(0.2,1)).runOff<t.runOff);
const checkpoint=E.checkpoint(s);
near(bridge(E.restoreCheckpoint(checkpoint)).value,t.value);
console.log("PASS net contract PV, free rent, expiry, vacancy, default and reload");
for(const q of [0.2,0.33,0.51,0.51999,0.52,0.52001,0.6,0.7,0.8]){
  const state=fixture(q), holding=state.holdings[id], v=bridge(state);
  if(q>=0.52)near(v.catchUp,0);
  for(const key of ["roof","facade","systems","lobby"]){
    const job={id:key}, price=E.programCost(rec,state,job);
    const fx=E.programEffect(state,rec,holding,job);
    near(fx.partBefore,E.condScore100(fx.partFrom));
    near(fx.partAfter,E.condScore100(fx.partTo));
    near(fx.buildingBefore,E.condScore100(fx.condFrom));
    near(fx.buildingAfter,E.condScore100(fx.condTo));
    const term=Math.max(0,fx.dueM-state.month)/12;
    near(fx.duePV,price*((1+inflation)/(1+v.cap+Math.max(0.02,inflation)))**term);
    if(q===0.2){
      const paid=E.startPrograms(state,p,id,[{id:key}]);
      assert.ok(!paid.err,paid.err);
      near(E.programEffect(paid.s,rec,paid.s.holdings[id],job).duePV,0);
      const next=bridge(paid.s);
      assert.ok(next.value-v.value<=price+0.51);
    }
  }
}
console.log("PASS replacement PV for 36 condition and job pairs, prepaid work and collateral bounds");

// The property file's contract statement must land on the headline, while
// concessions belong only to this month's booked cash NOI.
const gut = fixture(0.2);
gut.holdings[id].renovatingUntilM = gut.month + 2;
for (const state of [s, free, empty, gut]) {
  const deed = state.holdings[id];
  const ledger = E.ownedHoldingNoiYr(state, p, deed);
  const contract = E.operatingStatement(rec, state.econ, deed, "contract");
  near(contract.noi, E.inPlace(rec, state, id, deed.costBasis).noi);
  near(contract.noi, contract.baseRent + contract.recoveredOpex + contract.recoveredTax
    - contract.opex - contract.tax - contract.mgmt - contract.reserve - contract.groundRent);
  near(contract.baseRent, state === s || state === free ? h.tenants[0].sf * 30 : 0);
  if (state === free) {
    const cash = E.operatingStatement(rec, state.econ, deed, state.month);
    near(cash.noi, ledger);
    near(cash.freeRent, contract.baseRent);
    assert.ok(contract.noi > ledger);
  } else {
    near(contract.noi, ledger);
    if (state === gut || state === empty) assert.ok(contract.noi < 0);
  }
}
console.log("PASS occupied, abated, vacant and gut statements agree with headline and ledger");
