// Engine functions the page never calls, answered for tests by test/qa/holders.rs: private owners: what they hold, borrow, ask and leave.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
export default (E,{read,sync,step})=>{
  const on=(g,...a)=>{sync(g);return read(...a);};
  const firm=(g,r)=>g.rivals.includes(r)?r.id:r;          // an edited copy crosses whole
  const plan=x=>x[0];
  const {bestPlan,assemblagePressure}=E;
  return {
    register:g=>on(g,"register"),
    holdingsOf:(g,_parcels,id)=>on(g,"holdingsOf",id),
    isCold:(g,id)=>on(g,"isCold",id),
    migrateHolderIds:g=>{step(g,"migrateHolderIds");},
    offend:(g,id,months)=>{step(g,"offend",id,months);},

    kappaOf:sex=>read("kappa","",sex),
    survival:(sex,age,raw=false)=>read("survival","",sex,age,raw),
    deathAgeAfter:(sex,age,u)=>read("deathAgeAfter","",sex,age,u),
    deathAgeBetween:(sex,a0,a1,u)=>read("deathAgeBetween","",sex,a0,a1,u),
    annuity:(lives,delta,mode="single")=>read("annuity","",lives,delta,mode),

    livesOf:(g,h)=>on(g,"lives","",h),
    holderMind:(g,h)=>on(g,"holderMind","",h),
    holderCapital:(g,h)=>on(g,"holderCapital","",h),
    taxStatusOf:h=>read("taxStatusOf","",h),
    lambdaSale:()=>read("lambdaSale"),
    lockInShare:(g,h,r)=>on(g,"lockInShare","",h,r)[0],
    datedNeeds:(g,h,horizonM=12)=>on(g,"datedNeeds","",h,horizonM),
    estateDeathM:(g,h)=>on(g,"estateDeathM","",h)[0],

    capGainsRate:y=>read("capGainsRate","",y),
    niitRate:y=>read("niitRate","",y),
    corpRate:y=>read("corpRate","",y),
    gainRates:(status,y)=>read("gainRates","",status,y),
    taxOnGain:(gain,taken,rates)=>read("taxOnGain","",gain,taken,rates),
    netOfSale:(price,c,ab,d,rates)=>read("netOfSale","",price,c,ab,d,rates),
    priceForNet:(net,c,ab,d,rates)=>read("priceForNet","",net,c,ab,d,rates),
    cpiAt:y=>read("cpiAt","",y),
    /** `s` names only the price level and consumer prices the law is read at */
    estateTaxLaw:(y,s)=>read("estateTaxLaw","",y,s.econ.priceLevel,s.econ.cpi),
    lastSale:(g,bbl)=>on(g,"lastSale",bbl)[0],
    deedValueNow:(g,_rec,bbl)=>on(g,"deedValueNow",bbl),
    holderBasis:(g,_rec,bbl,h,value)=>on(g,"holderBasis",bbl,h,value),
    tickHolderLives:g=>step(g,"tickHolderLives"),

    // a view stays in Rust: the test holds what it was struck from, and each read strikes it again
    holderView:(g,_rec,bbl,id)=>{const [value]=on(g,"holderView",bbl,id);return value===null?null:{value,view:{bbl,holder:id}};},
    dealView:(g,_rec,bbl,price,grade)=>{const view={bbl,price,grade};return on(g,"dealViewExists",bbl,view)?view:null;},
    holderKeep:(g,h,view)=>on(g,"holderKeep",view.bbl,h,view),
    holderKeepPlan:(g,_parcels,h,_rec,view)=>plan(on(g,"holderKeepPlan",view.bbl,h,view)),
    holderFloor:(g,_parcels,h,_rec,bbl,view,value)=>on(g,"holderFloor",bbl,h,view,value)[0],

    conveyedValue:(g,_rec,bbl,distress=false,grade)=>on(g,"conveyedAt",bbl,distress,grade),
    deedHeldM:(g,r,bbl)=>on(g,"deedHeldM",bbl,firm(g,r)),
    deedEndM:(g,r,bbl)=>on(g,"deedEndM",bbl,firm(g,r))[0]??undefined,
    /** with a view (E.dealView) the firm's plans on it, as an owner or a buyer; without one, the page's own read */
    bestPlan:(g,parcels,r,rec,view,opts={})=>view===undefined?bestPlan(g,parcels,r,rec):plan(on(g,"firmPlan",view.bbl,firm(g,r),view,opts)),
    sellerTerms:(g,_parcels,r,_rec,bbl,value,why,grade)=>on(g,"sellerTerms",bbl,firm(g,r),value,why,grade),

    eqIndex:econ=>read("eqIndex","",econ),
    rebalanceSales:(g,_parcels,bbls)=>step(g,"rebalanceSales","",bbls),

    /** at the held state's economy (it refuses another) */
    ownerAskPsf:(rec,econ)=>read("ownerAskPsf",rec.bbl,econ.indexRate,econ.landMkt,econ.landBelief),
    assemblagePressure:(g,adjacency,bbl,r)=>r?on(g,"firmPressure",bbl,r.id):assemblagePressure(g,adjacency,bbl),
    /** the player's and a firm's call to an owner on a copy of `g`, with the random streams named in `streams` set first */
    callOwner:(g,bbl,streams={})=>on(g,"callOwner",bbl,streams),
    ownerAnswersCall:(g,_parcels,_adjacency,rec,held,r,channel,streams={})=>on(g,"ownerAnswersCall",rec.bbl,held,r.id,channel,streams),

    initStreams:seed=>read("initStreams","",seed),
    channelSeed:(seed,channel)=>read("channelSeed",channel,seed),
  };
};
