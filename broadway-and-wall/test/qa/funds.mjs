// Engine functions the page never calls, answered for tests by test/qa/funds.rs: funds, pools, partners and firms' deeds.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
import {patch} from "../credit-engine.mjs";
import {firm,once} from "./shared.mjs";

const num=x=>typeof x==="string"?Number(x):x;
export default (E,{read,sync,step})=>{
  const on=(name,row=x=>x)=>(g,r,...a)=>{sync(g);return row(read(name,"",firm(g,r),...a));};
  const pools=once(()=>read("ownPools")), rows={};
  return {
    /** whose money each kind of firm draws on beside the town's pool */
    get OWN_POOLS(){return pools();},
    // `life` and `hold` are null for money with no end and no planned exit
    capitalRow:c=>rows[c]??=read("capitalRow",c)[0]??undefined,
    /** the firm's mortgages: the state's own rows, so a test can edit one */
    rowsOf:(g,r)=>{sync(g);return read("rows","",firm(g,r)).map(b=>g.cityLoans[b]);},
    rowOn:(g,r,bbl)=>{sync(g);return read("hasRow",bbl,firm(g,r))?g.cityLoans[bbl]:undefined;},
    syncDebt:(g,r)=>{step(g,"syncDebt",r.id);},
    horizonOf:(g,r,capital=r.mind?.capital??E.sourceOf(r))=>{sync(g);return read("horizon",capital,firm(g,r));},
    fundVintageM:on("fundVintage"),
    /** the fund that bought a deed: the firm's pin on it, else its current fund (team.rs deed_end_m reads the same) */
    deedVintageM:(g,r,bbl)=>r.deedFundM?.[bbl]??E.fundVintageM(g,r),
    deedEndM:(g,r,bbl)=>{sync(g);return read("deedEnd",bbl,firm(g,r))[0]??undefined;},
    startFundClock:(g,r)=>{step(g,"startFundClock",r.id);},
    dealLtvCap:on("dealLtvCap"),
    firmLimits:on("firmLimits",a=>a.map(num)),
    tickRivals:g=>{step(g,"tickRivals");},
    tickTakePrivateApproach:g=>{step(g,"takePrivateApproach");},
    /** adds the deeds the window takes for its own to the set `own` */
    maturityWindow:(g,_parcels,r,own)=>{for(const b of step(g,"maturityWindow",r.id,[...own])) own.add(b);},

    /** the year's pool, struck on `g` if it is not: the state's own row, so a test can spend it */
    investorPool:g=>{sync(g);const p=read("investorPool");return g.investorPool=g.investorPool?patch(g.investorPool,p):p;},
    sponsorShareOf:on("sponsorShare"),
    dealPartners:on("dealPartners"),

    lpNetIrr:(...a)=>num(read("lpNetIrr","",...a)),
    inheritRecord:on("inheritRecord"),
    ledgerResult:(l,boughtM)=>read("ledgerResult","",l,boughtM)[0],
    forgetDeed:(r,bbl)=>{patch(r,read("forgetDeed",bbl,r));},

    conveyedDeed:(g,rec,bbl,distress=false,grade=null)=>{sync(g);return read("conveyed",bbl,distress,grade);},
    sellerTerms:(g,_parcels,r,rec,bbl,mark,why,grade=null)=>{sync(g);return read("sellerTerms",bbl,firm(g,r),mark,why,grade);},
    voluntaryTerms:(g,_parcels,r,rec,bbl,bov)=>{sync(g);return read("voluntaryTerms",bbl,firm(g,r),bov);},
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
