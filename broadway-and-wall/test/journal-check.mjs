// Cross-check actual engine postings and independent contract inputs. Controls
// corrupt only detached output. No test writes a game save or changes Rust.
import assert from "node:assert/strict";
import {creditEngine} from "./credit-engine.mjs";
import {loadCity} from "./city.mjs";
import {observe,distributionChecks,checkClosings} from "./journal.mjs";
import {cashBreak} from "./ledger.mjs";
const E=await creditEngine();
const {parcels:p,bbls,adjacency}=loadCity(0,E.normalizeParcels);
const seed=11;
const opening=()=>E.firstListings(E.newGame(seed,p,20_000_000),p,bbls);
const sum=(rows,f)=>rows.filter(f).reduce((n,x)=>n+x.d,0);
const equal=(actual,expected,what)=>assert(!cashBreak(actual-expected),what+" "+actual+" vs "+expected);
const g=opening();
// Fully called. No preference or outstanding capital, so the distribution
// includes both a promote and the GP's share of the remaining split.
g.fund={raisedM:0,size:10e6,cash:1e6,uncalled:0,called:10e6,distributed:10e6,
  capReturned:10e6,promotePaid:0,prefAccrued:0,investEndM:60,lifeEndM:120,
  pref:0.08,promote:0.20,gpCommit:300_000,flows:{}};
const before=g.cash, amount=g.fund.cash;
const {value:lp,legs}=observe(E,"fixture/1",()=>E.applyDistribute(g,amount));
const gp=g.cash-before;
assert.equal(g.fund.cash,0);
equal(lp+gp,amount,"distribution total");
equal(g.fund.promotePaid,amount*0.20,"promote");
equal(gp,amount*0.20+amount*0.80*0.03,"sponsor cash");
equal(sum(legs,l=>l.cp==="x:LP"),-lp,"LP cash");
assert.equal(distributionChecks(legs),1);
const receipt=legs.find(l=>l.a==="player");
assert.throws(()=>distributionChecks([...legs,receipt]),/GP distribution mismatch/);
assert.throws(()=>distributionChecks(legs.filter(l=>l!==receipt)),/GP distribution mismatch/);
console.log({lp,gp,promote:g.fund.promotePaid},"duplicate and missing GP receipts rejected");
// The same production payment draws commitments, then the sponsor advance.
g.fund.lend=true; g.fund.uncalled=50_000; g.fund.called-=50_000; g.fund.capReturned=g.fund.called;
const old=g.cash;
const call=observe(E,"fixture/2",()=>E.vehiclePay(g,60_000,"deposit"));
equal(call.value,10_000,"advance");
equal(old-g.cash,10_000,"advance cash");
equal(g.fund.gpAdvance,10_000,"advance receivable");
equal(g.fund.uncalled,0,"remaining commitment");
equal(sum(call.legs,l=>l.f==="uncalled"),-50_000,"call release");
equal(sum(call.legs,l=>l.cat==="call"&&l.f==="cash"),50_000,"capital call");
equal(sum(call.legs,l=>l.cat==="deposit"),-60_000+10_000,"fund payment");
equal(sum(call.legs,l=>l.cat==="protectiveAdvance"),-10_000,"sponsor payment");
console.log("capital call, deposit and GP advance reconciled");
const state=opening();
const result=observe(E,"11/1",()=>E.advanceMonth(state,p,bbls,adjacency));
assert.equal(result.value.month,1);
// Month one includes a named-book capital conversion. Isolate ordinary
// coupon accounting in the first full month following that conversion.
let operating;
const rows=result.legs;
const verified=checkClosings(rows);
assert(verified.matched>0,"seed 11 M1 needs a real bilateral closing");
assert.deepEqual(verified.violations,[]);
const deal=rows.find(l=>l.tx!=null && l.cat==="sale");
assert(deal);
const entries=rows.filter(l=>l.tx===deal.tx);
const reject=(legs,why)=>assert.equal(checkClosings(legs).violations[0]?.why,why);
reject(entries.filter(l=>l!==deal),"missing or duplicate seller receipt");
reject([...entries,deal],"missing or duplicate seller receipt");
reject(entries.filter(l=>l.cat!=="purchase"),"invalid or missing buyer debit");
for(const field of ["bbl","cp"])
  reject(entries.map(l=>l===deal?{...l,[field]:"wrong"}:l),"closing counterparty or property mismatch");
// The two payments net to zero in aggregate, but each settlement is wrong.
const second=entries.map(l=>({...l,tx:l.tx+"-second"}));
const offsets=[...entries.map(l=>l===deal?{...l,d:l.d+1}:l),
  ...second.map(l=>l.cat==="sale"?{...l,d:l.d-1}:l)];
assert.deepEqual(checkClosings(offsets).violations.map(x=>x.why),
  ["closing amount mismatch","closing amount mismatch"]);
console.log(verified.matched,"verified closings. Missing debit, missing/duplicate credit, wrong property, wrong party and offsetting errors detected");
const sample=[...rows];
let month=result.value;
for(let m=2;m<=3;m++){
  const tick=observe(E,"11/"+m,()=>E.advanceMonth(month,p,bbls,adjacency));
  assert.equal(tick.value.month,m);
  if(m===2) operating=tick;
  sample.push(...tick.legs);
  month=tick.value;
}
for(const cls of ["bank","rival","gc","holder","city"])
  assert(sample.some(l=>l.a.split(":")[0]===cls),"no "+cls+" postings");
const reconciled=(who,field,x,y,items)=>equal(y-x,sum(items,l=>l.a===who&&l.f===field),who+" "+field);
let banks=0;
for(const b of result.value.lenders){
  const rows=operating.legs;
  const id="bank:"+b.name;
  const coupon=rows.find(l=>l.a===id&&l.cat==="interest");
  if(!coupon)continue;
  const next=operating.value.lenders.find(l=>l.name===b.name);
  if(rows.some(l=>l.a===id&&l.cat==="call"))continue;
  // Include all revenue and expense legs. Report capital events outside
  // this fixture separately in the full audit.
  if(b.kind!=="bank" || b.failedM!=null || next.failedM!=null)continue;
  reconciled(id,"capital",b.capital,next.capital,rows);
  assert.throws(()=>reconciled(id,"capital",b.capital,next.capital,[...rows,coupon]),/bank:.* capital/);
  banks++;
}
assert(banks,"no operating bank");
console.log("bank capital and duplicate coupon controls",banks,"banks",sample.length,"journal entries");
// An estate has less cash than obligations. The line is senior, then both
// loss creditors share the remainder. Bank capital reflects CRE exposure.
const estate=opening(), firm=estate.rivals[0];
const bank=estate.lenders.find(l=>l.kind==="bank");
const other=estate.lenders.find(l=>l.kind!=="bank");
assert(bank&&other);
const share=E.qaRead("bankShare");
firm.cash=500_000;firm.lineBal=100_000;firm.failedM=estate.month;
firm.estate={[bank.name]:600_000,[other.name]:200_000};
// The step edits the state in place, so keep what each side had before it.
const claims={...firm.estate}, had=[bank,other].map(l=>l.capital);
const creditors=observe(E,"estate/1",()=>E.settleEstate(estate,firm.id));
const closed=estate.rivals.find(r=>r.id===firm.id);
equal(closed.cash,0,"no cash for equity");
equal(closed.lineBal,0,"senior line cleared");
for(const [l,paid,weight,before] of [[bank,300_000,share,had[0]],[other,100_000,1,had[1]]]){
  const id="bank:"+l.name;
  const cap=estate.lenders.find(x=>x.name===l.name).capital;
  const verify=entries=>{
    equal(-sum(entries,x=>x.a==="rival:"+firm.id&&x.cp===id&&x.cat==="estate"),paid,"estate payment");
    equal(closed.estate[l.name],claims[l.name]-paid,"remaining estate claim");
    equal(cap,Math.round(before+weight*paid),"creditor capital");
    reconciled(id,"capital",before,cap,entries);
  };
  verify(creditors.legs);
  assert.throws(()=>verify(creditors.legs.filter(x=>x.cp!==id)),/estate payment/);
  assert.throws(()=>verify(creditors.legs.filter(x=>x.a!==id)),/bank:.* capital/);
}
console.log("estate priority, both creditors, missing debtor and creditor legs checked");
