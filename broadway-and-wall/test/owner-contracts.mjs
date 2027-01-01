// Isolate the real private-owner and contractor steps. Reconcile their output
// independently from the beginning book, signed terms and liability rows.
import assert from "node:assert/strict";
import {qaEngine} from "./qa-engine.mjs";
import {loadCity} from "./city.mjs";
process.env.BW_SIZE="hamlet";
process.env.BW_SEED="77";
const E=await qaEngine();
const {parcels,bbls,adjacency}=loadCity(0,E.normalizeParcels);
let g=E.firstListings(E.newGame(77,parcels,20_000_000,{inherit:4}),parcels,bbls);
const count={owners:0,loans:0,principal:0,closes:0,tax:0,costs:0,saved:0,contractors:0,jobs:0};
function sale(x,price,receipt){
  const {costs,tax,penalty,cash,saved,loan,deed}=receipt;
  // what the owner has, in its account and put by for its next building (privatebuyers.rs bank)
  const balance=(g.holderCash?.[x.holderId]??0)+(g.holderSaved?.[x.holderId]?.usd??0);
  assert(costs>0 && tax>=0 && penalty>=0);
  const payoff=Math.min(x.balance,price-costs);
  const prepay=payoff<x.balance?0:Math.min(penalty,price-costs-payoff);
  assert(saved>=0);
  assert.equal(cash+saved,Math.round(balance+price-costs-payoff-prepay-tax),"seller proceeds "+x.bbl);
  assert.equal(loan,null,"unreleased mortgage");
  assert.equal(deed,null,"unreleased title");
}
function service(){
  const after=E.qaRead("ownerService"), bills=new Map(after.service);
  const groups=Map.groupBy(Object.values(g.streetLoans),x=>x.holderId);
  for(const [id,loans] of groups){
    // Defaults, balloons and foreclosure require separate settlement entries.
    if(loans.some(x=>x.maturityM<=g.month || x.arrearsMs || x.balloonM!=null)) continue;
    const flow=g.holderCfads?.[id];
    const available=(g.holderCash?.[id]??0)+(flow?.cfads??0)/12;
    let due=0,principal=0;
    for(const x of loans){
      const y=after.loans[x.bbl];
      assert(y && y.holderId===id,"lost private loan "+x.bbl);
      const [interest,amort]=bills.get(x.bbl);
      assert.equal(interest,x.balance*y.ratePct/100/12,"owner coupon");
      due+=interest+amort;
      if(!y.arrearsMs){
        assert.equal(y.balance,Math.max(0,Math.round(x.balance-amort)),"owner amortization "+x.bbl);
        principal+=x.balance-y.balance;
      }
    }
    if(available<due) continue;
    assert(loans.every(x=>!after.loans[x.bbl].arrearsMs),"solvent holder missed payment");
    assert.equal(after.cash[id],Math.round(Math.max(0,Math.min(available-due,flow?.cap??0))),"owner cash "+id);
    count.owners++; count.loans+=loans.length; count.principal+=principal;
  }
}
function work(){
  const e=g.econ;
  if(!e.gcs?.funded) return;
  const r=E.qaRead("contractors");
  const unit=r.sf*r.office*(e.costInputIdx??e.costIdx)/r.months;
  const jobs=[...Object.values(r.dev),...(r.jobs??[]).filter(j=>!j.orphaned && j.startM<=g.month)];
  for(const old of e.gcs.firms.filter(f=>f.failedM==null)){
    const f=r.gc.firms.find(f=>f.id===old.id);
    assert(f,"missing contractor");
    let margin=0;
    for(const j of jobs.filter(j=>j.gc===f.id)){
      const volume=j.sf/r.sf*r.months/Math.max(1,j.deliverM-j.startM);
      margin+=volume*((j.gcBid??r.gc.idx)-r.overhead);
      count.jobs++;
    }
    // its share of the region's building off the map, let at the going margin
    margin+=old.share*(e.crewAway??0)*(r.gc.idx-r.overhead);
    const maintenance=r.maintenance*old.share*(e.crewSteady??0);
    const expected=old.cash+(margin+maintenance)*unit;
    assert(Number.isFinite(expected));
    const check=cash=>assert.equal(cash,expected,"contractor settlement "+f.id);
    check(f.cash);
    if(!count.contractors) assert.throws(()=>check(f.cash+1e6),/contractor settlement/);
    count.contractors++;
  }
}
for(let m=1;m<=12;m++){
  g=E.advanceMonth(g,parcels,bbls,adjacency);
  assert.equal(g.month,m);
  const before=E.heldText();
  if(m===1) for(const x of Object.values(g.streetLoans).slice(0,12)){
    const price=Math.round(x.value);
    const result=E.qaRead("ownerClose",x.bbl,price);
    sale(x,price,result);
    assert.throws(()=>sale(x,price,{...result,costs:result.costs+1e6}),/seller proceeds/);
    assert.throws(()=>sale(x,price,{...result,loan:x}),/unreleased mortgage/);
    assert.throws(()=>sale(x,price,{...result,saved:result.saved+1e6}),/seller proceeds/);
    count.closes++; count.tax+=result.tax; count.costs+=result.costs; count.saved+=result.saved;
  }
  service();
  work();
  assert(E.heldText()===before,"probe changed live game");
}
console.log(count);
assert(Object.values(count).every(n=>n>0),"unexercised contract");
console.log("caught extra contractor cash, incorrect seller costs and an unreleased mortgage");
