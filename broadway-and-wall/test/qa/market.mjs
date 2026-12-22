// Engine functions the page never calls, answered for tests by test/qa/market.rs: rents, cap rates, comps, land prices and the cause ledger.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
import {replacer} from "../rs-engine.mjs";
const plain=x=>JSON.parse(JSON.stringify(x,replacer));   // typed columns as they cross in a state

export default (E,{read:ask,sync,step:run})=>{
  const read=(name,...a)=>ask("market:"+name,...a), step=(g,name,...a)=>run(g,"market:"+name,...a);
  const on=(g,name,...a)=>{sync(g);return read(name,...a);};
  let tables;
  return {
    /** the engine's by-class tables: CAP_BASE, OPENING_VAC, RENT_BASE, COMPLETION_SHARE, BUILD_MONTHS (once a game is held) */
    marketTables:()=>tables??=Object.fromEntries(Object.entries(read("tables")).map(([name,rows])=>[name,Object.fromEntries(rows)])),
    /** what firm `r` pays for a building read at `ref`: {max, rE, advance, ratePct}, and `limit`, the bid it takes to a room */
    bidderPays:(g,r,rec,ref)=>on(g,"bidderPays",rec.bbl,r.id,ref),
    /** a named seller's {reserve, ask, inUse, read}; `why` is forced, duress or voluntary */
    saleTerms:(g,r,rec,mark,why,grade=null)=>on(g,"saleTerms",rec.bbl,r.id,mark,why,grade),
    firmLoan:(g,r,bbl)=>on(g,"firmLoan",bbl,r.id)[0]??undefined,
    capPrintAtRef:(g,print)=>on(g,"capAtRef","",print),
    forecastLambda:(r,k)=>read("forecastLambda",k,r),
    growthBelief:(g,r,mind,k,locG)=>on(g,"growthBelief",k,r.id,mind,locG),
    envelopeRealisation:(g,rec)=>on(g,"envelopeRealisation",rec.bbl),
    refPipeShare:e=>read("refPipeShare","",plain(e)),
    recordComp:(g,_parcels,rec,price,buyer,seller)=>{step(g,"recordComp",rec.bbl,price,buyer,seller);},
    tickLandComps:g=>{step(g,"tickLandComps");},
    why:(g,{k,t},causes=[])=>step(g,"why",k,t,causes),
    whyTrade:(g,sector)=>step(g,"whyTrade",sector),
    whyNation:g=>step(g,"whyNation"),
    trimWhy:g=>{step(g,"trimWhy");},
    noteReads:g=>{step(g,"noteReads");},
  };
};
