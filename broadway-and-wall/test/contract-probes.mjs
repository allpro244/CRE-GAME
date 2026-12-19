// Exercise specific contract paths independently of whether the city happens
// to use them. The probe works on copies. Never include it in campaign totals.
import assert from "node:assert/strict";
import {qaEngine} from "./qa-engine.mjs";
import {loadCity} from "./city.mjs";
export async function contracts(){
  const E=await qaEngine();
  const {parcels,bbls}=loadCity(0,E.normalizeParcels);
  const g=E.firstListings(E.newGame(22,parcels,20_000_000,{inherit:4}),parcels,bbls);
  // A newly opened firm earns no fee. Exercise a legacy Proven sponsor,
  // the first band with a nonzero contract fee in Rust's BAND_AM_FEE.
  g.reputation={band:"Proven",score:0,rank:1,of:g.rivals.length+1,m:g.month};
  E.touched(g);
  const bytes=E.checkpoint(g);
  const [owned,before,active,paid]=E.qaRead("extensions");
  assert(before.disposed && before[owned]);
  assert.equal(active[owned],before[owned]);
  assert(!("disposed" in active));
  assert.equal(paid,null);
  console.log("extension fixture kept a live extension and cleared both sold and paid-off records");
  const h=Object.values(g.holdings).find(h=>h.costBasis>0);
  assert(h);
  const {open,closed,cash,books}=E.qaRead("fee",h.bbl);
  const fee=Math.round(open.amFee/12*(open.lpCalled-open.lpDist));
  const sum=(arr,key)=>arr.reduce((v,y)=>v+(y[key]??0),0);
  const delta=k=>sum(books,k)-sum(g.books,k);
  assert(fee>0,"no asset management fee assessed");
  assert.equal(closed.feesPaid-open.feesPaid,fee);
  assert.equal(delta("fees"),fee);
  assert(open.lpCalled>0);
  assert.equal(delta("dev"),fee);
  assert.equal(delta("bought"),h.costBasis);
  assert.equal(delta("lpCalled"),closed.lpCalled);
  assert.equal(delta("lpDistributed"),closed.lpDist);
  assert(Math.abs(cash-g.cash-(delta("fees")+delta("lpCalled")-delta("lpDistributed")-delta("bought")-delta("dev")))<0.01);
  assert(E.heldText()===bytes,"probe modified live game");
  console.log("syndication fixture",h.bbl,"fee",fee,"calls",closed.lpCalled,"distributions",closed.lpDist);
}
