// A POOL'S RENEWAL FEE IS PAID (facility.ts tickFacility, the maturity ladder).
//
//   pnpm engine && node test/facility-renew.mjs
//
// At maturity a performing pool renews with the best desk that will write
// its balance. The fee and points come out of the advance as far as the
// desk's base reaches; the borrower wires the rest. A borrower who cannot
// wire it does not renew: the maturity is called, naming the fee. It used to
// close anyway and pay what it could, forgiving the shortfall (owner report,
// 2026-12-04). Both months must reconcile cash against the ledger to the
// dollar, as test/conserve.mjs does.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
let fails = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) fails++; };
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const IN = ["noi","sold","interest","borrowed","lpCalled","fees"], OUT=["debtSvc","leasing","capex","dev","taxes","bought","ga","lpDistributed"];
const tot=(g)=>{const t={};for(const k of [...IN,...OUT])t[k]=0;for(const y of g.books??[])for(const k of [...IN,...OUT])t[k]+=y[k]??0;return t;};
const dep=(g)=>{let d=0;for(const h of Object.values(g.holdings??{}))for(const t of h.tenants??[])d+=t.deposit??0;return d;};
let g = E.firstListings(E.newGame(4400, parcels), parcels, bbls); g={...g,cash:40e6};
let bought=0;
for (let m=0;m<40&&bought<8;m++){ g=E.advanceMonth(g,parcels,bbls,adjacency);
  for (const L of g.listings??[]){ if(bought>=8)break; const rec=E.resolveRec(parcels,g,L.bbl); if(!rec||rec.class==="land"||!rec.bldgArea||g.holdings[L.bbl])continue; if(L.ask<400_000||L.ask>g.cash*0.3)continue;
   const r=E.executePurchase(g,parcels,L.bbl,L.ask,"cash",false,1); if(r?.s?.holdings[L.bbl]){g=r.s;bought++;} } }
const pool=E.pledgeable(g,parcels).slice(0,8).map(c=>c.bbl);
const qt=E.facilityQuotes(g,parcels,pool).find(x=>x.available);
// The pool draws what the desks will still advance on it in the maturity month:
// the desk writes the balance and has no room left for the fee.
const base=(s)=>Math.max(...E.facilityQuotes(s,parcels,pool).filter(x=>x.available).map(x=>x.base));
const full=E.openFacility(g,parcels,pool,qt.productId,1); if(full.err) throw full.err;
const share=Math.min(1,base(E.advanceMonth(full.s,parcels,bbls,adjacency))/base(g)*0.9999);
const r=E.openFacility(g,parcels,pool,qt.productId,share); if(r.err) throw r.err; g=r.s;
console.log(`facility $${(g.facility.balance / 1e6).toFixed(2)}M with ${g.facility.lender}`);
for (const [label, prep] of [["normal", (s)=>s], ["broke, sized to balance", (s)=>{const line=E.locAvailable(s,parcels); s.cash=0; s.loc={balance:line,drawnTotal:line,interestPaid:0,limit:0}; return s;}]]) {
  let s = structuredClone(g); s = prep(s); s.facility.maturityM = s.month+1;
  const before={cash:s.cash+(s.fund?.cash??0), b:tot(s), loc:s.loc?.balance??0, dep:dep(s), bal:s.facility.balance};
  const n = E.advanceMonth(s,parcels,bbls,adjacency);
  const nb=tot(n); let io=0; for(const k of IN) io+=nb[k]-before.b[k]; for(const k of OUT) io-=nb[k]-before.b[k];
  const dCash=n.cash+(n.fund?.cash??0)-before.cash, resid=dCash-io-((n.loc?.balance??0)-before.loc)-(dep(n)-before.dep);
  const news = n.news.filter((x) => x.q === n.month && /Facility/.test(x.text)).map((x) => x.text).join(" // ");
  console.log(`  ${label}: balance ${before.bal} -> ${n.facility?.balance}; ${news.slice(0, 220)}`);
  ok(Math.abs(resid) < 1, `${label}: the maturity month reconciles (residual ${Math.round(resid)})`);
  if (label === "normal") ok(/Facility renewed/.test(news) && n.facility.balance >= before.bal, `${label}: renews, its fee financed as far as the advance reaches`);
  else ok(/demands the whole balance/.test(news) && /fees run/.test(news), `${label}: a firm that cannot wire the fee is called, and told it was the fee`);
}

console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);
