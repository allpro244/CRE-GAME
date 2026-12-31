// Reads over the whole town in one call, answered by test/qa/shocks.rs, for the measuring tools (tools/shocks, proof, town-mix).
// `read(name,key,...args)` asks about the held state; `step(g,name,key,...args)` runs one engine step on `g` in place.
// These hand the state over only when Rust does not hold it: after editing a state by hand, say E.touched(g).
export default (E,{read,step})=>{
  const on=(g,...a)=>{E.hold(g);return read(...a);};
  let tables;const table=()=>tables??=read("shock.tables");
  Object.defineProperty(E,"RETAIL_IDS",{configurable:true,get:()=>table().RETAIL.map(i=>table().INDUSTRY_IDS[i])});
  Object.defineProperty(E,"INDUSTRY_INDEX",{configurable:true,get:()=>Object.fromEntries(table().INDUSTRY_IDS.map((id,i)=>[id,i]))});
  return {
    /** the street's value of `sample` ({class: [bbl]}) by class; `inc`, the same at the cap read `at` ({capRate, capFit, locRisk});
     * `lots`, the land under a panel of lots */
    sampleValues(g,sample,at=null,lots=null){const [val,inc,land]=on(g,"shock.values","",sample,at,lots);return {val,inc,lots:land};},
    /** {class: {bbls, sf}}: the standing buildings and the rentable feet in them */
    classStock:g=>on(g,"shock.standing"),
    /** every vacant lot of nobody's, with the building of class `k` that fills its legal envelope */
    vacantSites:(g,k)=>on(g,"shock.sites",k),
    /** rentable feet of a shell of `gsf` over `floors` */
    shellSf:(gsf,floors)=>read("shock.rentable","",gsf,floors),
    /** buildings of class `k` lost to an insured casualty, in this order, until the class's stock is down by `sf`: {n, lost, paid} */
    loseBuildings:(g,k,bbls,sf)=>step(g,"shock.lose",k,bbls,sf),
    /** the named firms on the commercial floors: {fid, name, use, heads, sf, leases} */
    namedFirms:g=>on(g,"shock.firms"),
    headsOf:(g,fid)=>on(g,"shock.heads","",fid),
    /** the most the street's desks lend on a building worth `value` that earns `noiYr`, under the borrower's own ceiling */
    streetAdvance:(g,value,noiYr,maxLtv)=>on(g,"shock.streetLoan","",value,noiYr,maxLtv),
    /** an owner's operating cost indexes: {fixed, ctrl: {class}} */
    opexIndexes:g=>on(g,"shock.opex"),
    /** the town's pay over the nation's, each in its own prices */
    realPayRel:g=>on(g,"proof.realPay"),
    /** the owner tables of creation/composition.rs, a band with no top at Infinity */
    ownerTables(){
      const t=read("mix.tables");
      for(const b of t.CBECS_4B) b.maxSf??=Infinity;
      for(const b of t.KSV9) b.maxV??=Infinity;
      return t;
    },
    /** the town's built deeds, {id, k, sf, v}: as the opening's deal values them, or (`live`) as the town reads them now */
    builtDeeds:(g,live=false)=>on(g,"mix.deeds","",live),
    /** {dollar, builders, most: the most firms the street carries, holders, money: {firm id: its kind of money}} */
    ownerTown:g=>on(g,"mix.town"),
    /** the engine's own target by value, firm count, seats and value dealt, for `deeds` and `builders` at work, without the kinds in `drop` */
    ownerTarget:(deeds,pop,dollar,builders,drop=[],most=undefined)=>read("mix.target","",deeds,pop,dollar,builders,drop,most),
    /** every lending sheet's advance and every construction desk's at `share` of itself (1: as written); a test-only switch (test/journal.rs) */
    lendingShare(share){
      if(!E.rs.lending_share) throw Error("this QA build has no lending switch: rebuild it (tools/qa-observer.mjs edits the lending tables)");
      E.rs.lending_share(share);
    },
  };
};
