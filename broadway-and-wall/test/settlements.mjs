// Replay the actual operating step in isolation. Other stages (capital raises,
// purchases, construction, payroll, tax and failures) require separate entries.
import assert from "node:assert/strict";
import {qaEngine} from "./qa-engine.mjs";
import {loadCity} from "./city.mjs";
import {checkInvariants} from "./state-checks.mjs";

process.env.BW_SIZE ??= "hamlet";
process.env.BW_SEED ??= "22";
const E=await qaEngine();
const {parcels,bbls,adjacency,seed}=loadCity(0,E.normalizeParcels);
let g=E.firstListings(E.newGame(seed,parcels,20_000_000,{inherit:4}),parcels,bbls);
const counts={firms:0,deeds:0,loans:0,principal:0,interest:0};
function verify(row) {
  const r=g.rivals.find(r=>r.id===row.id);
  const annual=row.deeds.reduce((n,[,,,cash])=>n+cash,0);
  const bills=new Map(row.service), after=new Map(row.loans.map(([b,bal,rate])=>[b,{bal,rate}]));
  const loans=Object.values(g.cityLoans??{}).filter(x=>x.obligorId===r.id);
  assert.equal(bills.size,loans.length,"missing debt service");
  let interest=0, service=0;
  for (const x of loans) {
    const bill=bills.get(x.bbl), end=after.get(x.bbl);
    assert(end,"mortgage disappeared "+x.bbl);
    const coupon=x.balance*end.rate/100/12;
    interest+=coupon;
    service+=bill;
    assert.equal(end.bal,Math.max(0,Math.round(x.balance-(bill-coupon))),"principal "+x.bbl);
    counts.principal+=x.balance-end.bal;
  }
  const line=(r.lineBal??0)*row.lineRate/100/12;
  assert.equal(interest+line,row.interest,"duplicate or missing coupon");
  const expected=r.cash+Math.round(annual/12-service-line+row.deposit);
  assert.equal(row.closing,expected,"unexplained AI cash "+r.id);
  counts.firms++;counts.deeds+=row.deeds.length;counts.loans+=loans.length;counts.interest+=interest;
}
for(let m=1;m<=12;m++){
  g=E.advanceMonth(g,parcels,bbls,adjacency);
  assert.equal(g.month,m);
  const before=E.heldText(), rows=E.qaRead("settlements");
  assert(E.heldText()===before,"settlement probe changed source");
  for(const row of rows) verify(row);
  if(m===1){
    const row=rows.find(x=>x.loans.length);
    assert(row);
    const saved={...counts};
    assert.throws(()=>verify({...row,closing:row.closing+1e6}),/unexplained AI cash/);
    assert.throws(()=>verify({...row,interest:row.interest*2}),/duplicate or missing coupon/);
    assert.throws(()=>verify({...row,loans:[]}),/mortgage disappeared/);
    Object.assign(counts,saved);
    const clone=structuredClone(g);
    clone.landmarks={...clone.landmarks,fixture:1}; clone.developments={...clone.developments,fixture:Object.values(clone.developments)[0]??{}};
    assert(checkInvariants(E,clone,parcels).some(v=>v.where==="landmark fixture"));
    E.checkpoint(g);
    console.log("caught extra $1M, duplicate coupon, removed mortgage and a landmark under construction");
  }
}
console.log({seed,...counts});
assert(Object.values(counts).every(n=>n>0),"inactive settlement path");
