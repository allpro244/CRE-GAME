// Engine functions the page never calls, answered for tests by test/qa/loans.rs: mortgages, appraisals, refinancing, workouts and exchanges.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
export default (E,{read,sync,step})=>({
  refiFacilityRelease:(g,_parcels,bbl)=>{sync(g);return read("refiRelease",bbl);},
  /** `deeds` are {h, price}, each `h` a holding on the player's book */
  applyExchangeReplacement:(g,deeds,what)=>step(g,"exchangeReplacement",what,deeds.map(d=>[d.h.bbl,d.price])),
});
