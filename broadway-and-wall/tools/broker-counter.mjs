// A LEASING BROKER AGAINST A PLAYER WHO COUNTERS: every month is played twice from one state, broker on and off, and the same
// firm's letter at the same building is paired. $/sf over the lease after commission, and after the rent lost while a firm tours:
// first, c5, c10, c20 = no broker, sign as is or counter 5/10/20% higher; b, b10 = broker, sign as is or counter 10%.
// A missing figure: the ask was far enough out that the firm might take its runner-up.
//   BW_SIZE=town CITY_SEEDS=1 PER=4 node tools/broker-counter.mjs <run> off <months> <months played first>
import { fixtureEngine } from "../test/fixture-engine.mjs";
import { loadCity } from "../test/city.mjs";
const E = await fixtureEngine();
const seed0 = +process.argv[2] || 0, broker = process.argv[3] !== "off", MONTHS = +process.argv[4] || 18, age = +process.argv[5] || 1;
const { parcels, bbls, adjacency, seed } = loadCity(seed0, E.normalizeParcels);
let g = E.firstListings(E.newGame(seed, parcels, 5e9), parcels, bbls);
for (let i = 0; i < age; i++) g = E.advanceMonth(g, parcels, bbls, adjacency);
const mine = [];
for (const use of ["office", "retail", "industrial"]) {
  let n = 0;
  for (const b of bbls) {
    if (n >= (+process.env.PER || 2)) break;
    const r = E.resolveRec(parcels, g, b);
    if (!r || r.class !== use || E.isCivicLand(g, b) || g.holdings[b] || E.useRentableSf(r, use) < 15000) continue;
    const x = E.executePurchase(g, parcels, b, Math.round(E.assetValue(r, g.econ, E.initialCondition(r))), "cash", false, 1);
    if (x.err) continue;
    g = x.s; mine.push([b, use]); n++;
  }
}
for (const [b] of mine) { g.holdings[b].tenants = []; g.holdings[b].broker = broker || undefined; }
g.lois = []; g.cash = 5e9; E.touched(g);

// each month is played twice from one state, broker on and broker off; letters from the same firm at the same building are paired
const rows=[]; const seen=new Set();
const val=(l,eff,fee,wait)=>(eff-fee*l.rentPsf)*l.termM/12-wait*eff/12;           // $/sf over the lease, less rent lost while it tours
const M={office:12,retail:10,industrial:6};
const play=(l,fee,up)=>{const o=E.netEffectivePsf(l,l.rentPsf,l.tiPsf),r=Math.max(o,l.resNE??o);if(!up)return val(l,o,fee,0);
  const ask=o*(1+up),w=l.altBbl&&(l.patienceM??0)>1?((l.patienceM>=M[l.use])?2:1):0;
  if(ask<=r+1e-6)return val(l,ask,fee,w); if(ask>r+(r-o)&&w)return NaN;            // beyond this it may take the runner-up
  return val(l,Math.max(o,Math.min((o+ask)/2,r)),fee,w);};
for(let m=0;m<MONTHS;m++){
  const on=structuredClone(g); for(const [b] of mine) on.holdings[b].broker=true; E.touched(on);
  const a=E.advanceMonth(on,parcels,bbls,adjacency), A=a.lois.filter(l=>l.kind==="new").map(l=>({...l}));
  g=E.advanceMonth(g,parcels,bbls,adjacency); const B=g.lois.filter(l=>l.kind==="new");
  for(const l of B){const k=l.name+l.bbl; const x=A.find(y=>y.name===l.name&&y.bbl===l.bbl&&y.use===l.use); if(!x||seen.has(k))continue; seen.add(k);
    rows.push({u:l.use,first:play(l,.04,0),c5:play(l,.04,.05),c10:play(l,.04,.10),c20:play(l,.04,.20),b:play(x,.06,0),b10:play(x,.06,.10),
      o:E.netEffectivePsf(l,l.rentPsf,l.tiPsf),s:E.netEffectivePsf(x,x.rentPsf,x.tiPsf),r:l.resNE});}
  g.lois=g.lois.filter(l=>l.kind!=="new"); g.cash=5e9; E.touched(g);
}
for(const r of rows) console.log(JSON.stringify(Object.fromEntries(Object.entries(r).map(([k,v])=>[k,typeof v==="number"?+v.toFixed(2):v]))));
