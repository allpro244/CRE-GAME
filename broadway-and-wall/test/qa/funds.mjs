// Engine functions the page never calls, answered for tests by test/qa/funds.rs: funds, pools, partners and firms' deeds.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
// A firm crosses by its id when it is the state's own row, else as the row the test edited or made up.
import {patch} from "../credit-engine.mjs";

const firm=(g,r)=>g.rivals.includes(r)?r.id:r;
const num=x=>typeof x==="string"?Number(x):x;
export default (E,{read:ask,sync,step:run})=>{
  const read=(name,...a)=>ask("funds:"+name,...a), step=(g,name,...a)=>run(g,"funds:"+name,...a);
  const on=(name,row=x=>x)=>(g,r,...a)=>{sync(g);return row(read(name,"",firm(g,r),...a));};
  // the engine's tables, read when a test asks for one
  const tables={OWN_POOLS:"ownPools",BAND_TERMS:"bandTerms"}, kept={};
  for(const [k,name] of Object.entries(tables)) Object.defineProperty(E,k,{get:()=>kept[k]??=read(name),configurable:true});
  return {
    // `life` and `hold` are null for money with no end and no planned exit
    capitalRow:c=>kept["row:"+c]??=read("capitalRow",c),
    sourceOf:r=>read("sourceOf","",r),
    /** the firm's mortgages: the state's own rows, so a test can edit one */
    rowsOf:(g,r)=>{sync(g);return read("rows","",firm(g,r)).map(b=>g.cityLoans[b]);},
    rowOn:(g,r,bbl)=>{sync(g);return read("hasRow",bbl,firm(g,r))?g.cityLoans[bbl]:undefined;},
    syncDebt:(g,r)=>{step(g,"syncDebt",r.id);},
    horizonOf:(g,r,capital=r.mind?.capital??read("sourceOf","",r))=>{sync(g);return read("horizon",capital,firm(g,r));},
    fundVintageM:on("fundVintage"),
    deedEndM:(g,r,bbl)=>{sync(g);return read("deedEnd",bbl,firm(g,r))[0]??undefined;},
    execSellM:()=>read("execSell"),
    startFundClock:(g,r)=>{step(g,"startFundClock",r.id);},
    dealLtvCap:on("dealLtvCap"),
    tickRivals:g=>{step(g,"tickRivals");},
    tickTakePrivateApproach:g=>{step(g,"takePrivateApproach");},
    /** adds the deeds the window takes for its own to the set `own` */
    maturityWindow:(g,_parcels,r,own)=>{for(const b of step(g,"maturityWindow",r.id,[...own])) own.add(b);},

    /** the year's pool, struck on `g` if it is not: the state's own row, so a test can spend it */
    investorPool:g=>{sync(g);const p=read("investorPool");return g.investorPool=g.investorPool?patch(g.investorPool,p):p;},
    sponsorShareOf:on("sponsorShare"),
    dealPartners:on("dealPartners"),

    lpNetIrr:(...a)=>num(read("lpNetIrr","",...a)),
    outcomeEvidence:(...a)=>num(read("outcomeEvidence","",...a)),
    noteRealised:(g,r,jv,price,lpOut,lost=false,deed=null)=>{sync(g);patch(r,read("noteRealised","",r,jv??null,price,lpOut,lost,deed));},
    /** rows of {m, ev, size, investor} */
    rivalEvidence:on("rivalEvidence"),
    inheritRecord:on("inheritRecord"),
    /** a firm's score (no firm's evidence is misconduct) */
    scoreOf:(ev,now)=>read("scoreOf","",ev,now),
    ledgerResult:(l,boughtM)=>read("ledgerResult","",l,boughtM)[0],
    forgetDeed:(r,bbl)=>{patch(r,read("forgetDeed",bbl,r));},
    credibilityK:groups=>{const c=read("credibilityK","",groups);return {k:num(c.k),v:num(c.v),Z:c.Z.map(num)};},
    credibilityFromSums:groups=>{const c=read("credibilityFromSums","",groups);return {k:num(c.k),Z:c.Z.map(num)};},

    conveyedDeed:(g,rec,bbl,distress=false,grade=null)=>{sync(g);return read("conveyed",bbl,distress,grade);},
    conveyedValue:(g,rec,bbl,distress=false,grade=null)=>{sync(g);return read("conveyedValue",bbl,distress,grade);},
    /** a deed's view as {bbl, p, cond}, for firmLimit to strike again in Rust; null where there is none */
    dealView:(g,rec,bbl,p,cond=null)=>{sync(g);const v={bbl,p,cond};return read("hasView",bbl,v)?v:null;},
    firmLimit:(g,parcels,r,rec,view=null,opts={})=>{sync(g);return read("firmLimit",rec.bbl,firm(g,r),view,opts,!!parcels)[0];},
    sellerTerms:(g,_parcels,r,rec,bbl,mark,why,grade=null)=>{sync(g);return read("sellerTerms",bbl,firm(g,r),mark,why,grade);},
    voluntaryTerms:(g,_parcels,r,rec,bbl,bov)=>{sync(g);return read("voluntaryTerms",bbl,firm(g,r),bov);},
    gainsTaxOn:(g,r,bbl,rec,price)=>{sync(g);return read("gainsTax",bbl,firm(g,r),price);},
    reviewSince:(g,r,bbl)=>{sync(g);return read("reviewSince",bbl,firm(g,r));},
    /** `mind`: the firm's mind for this read */
    sellerEvent:(g,_parcels,r,mind,rec,bbl)=>{sync(g);return read("sellerEvent",bbl,{...r,mind});},
    transferTaxRate:g=>{sync(g);return read("transferTaxRate");},

    /** the route a sale under duress takes and its price, and `net`, what that sale puts in the firm's account */
    duressOffer:(g,_parcels,r,bbl,rec,opinion=false)=>{sync(g);return read("duressOffer",bbl,firm(g,r),opinion);},
    duressReserve:(g,r,bbl,price)=>{sync(g);return read("duressReserve",bbl,firm(g,r),price);},
    routeSaleNet:(o,g)=>{sync(g);return read("routeSaleNet","",o.price);},
    marketAssetToRaise:(g,_parcels,r,need)=>step(g,"marketAssetToRaise",r.id,need),
    firmDeedInLieu:(g,_parcels,r,why,only=null)=>step(g,"deedInLieu",r.id,why,only),
  };
};
