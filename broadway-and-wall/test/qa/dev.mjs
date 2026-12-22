// Engine functions the page never calls, answered for tests by test/qa/dev.rs: plans, costs, crews, deliveries and assembled sites.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
import {firm,once} from "./shared.mjs";

export default (E,{read,sync,step})=>{
  const on=(g,name,...a)=>{sync(g);return read(name,...a);};
  const tiers=once(()=>read("tiers")), programs=once(()=>read("programs")), name=once(()=>read("outOfTownName"));
  return {
    // the engine's own tables
    get BUILD_TIERS(){return tiers();},
    get PROGRAMS(){return programs();},
    get OUT_OF_TOWN_NAME(){return name();},
    // a building as the test hands it over, edited or not
    partSpec:(rec,part)=>read("partSpec",part,rec),
    retailDemandOf:rec=>read("retailDemand","",rec),
    /** the rent and occupancy an underwriter gives a building drawn by the test, in `g`'s market */
    believedRentPsfYr:(g,rec,condition,use)=>on(g,"believedRent",use,rec,condition),
    believedOccupancy:(g,rec,use,stabilised=false)=>on(g,"believedOcc",use,rec,stabilised),

    /** `ltc`: the share of cost to borrow (the most the desk lends when left out) */
    underwriteDevelopment:(g,_parcels,bbl,use,floors,coverage=0.62,ltc=null)=>on(g,"underwrite",bbl,use,floors,coverage,ltc)[0],
    projectCostMult:(g,bbl,_use,ground)=>on(g,"siteCostMult",bbl,ground),
    siteGroundMult:(_parcels,bbl)=>read("siteGround",bbl),
    tradeAreaDemand:(g,_parcels,bbl,radiusM)=>on(g,"tradeArea",bbl,radiusM),
    forwardVacancy:(econ,use,extraSf=0,monthsAhead=18,ownBbl=null)=>read("forwardVacancy",use,econ,extraSf,monthsAhead,ownBbl),

    tenderQuote:(g,bbl,sf)=>on(g,"tender",bbl,sf)[0]??undefined,
    siteSeason:(bbl,month)=>read("siteSeason",bbl,month),
    takeoverPrice:(g,bbl,sf,costToComplete,wasBid=null)=>on(g,"takeoverPrice",bbl,sf,costToComplete,wasBid),
    takeoverDevelopment:(g,_parcels,bbl,half)=>step(g,"takeover",bbl,half),

    devScheme:(g,r,rec,map)=>on(g,"scheme",rec.bbl,r.id,!!map)[0]??undefined,
    devTeamOf:(g,_parcels,r)=>on(g,"team","",firm(g,r))[0]??undefined,

    siteRoot:(g,bbl)=>on(g,"siteRoot",bbl),
    /** the lot without the town's stamps on it: its feet, its envelope and its live demand */
    resolveRecBare:(_parcels,g,bbl)=>on(g,"bareRec",bbl)[0],

    // the record, the market and the holding are read as handed over, edited or not
    landValueOf:(rec,econ)=>read("landValueOf","",rec,econ),
    wreckCost:(sf,costIdx)=>read("wreckCost","",sf,costIdx),
    vacantPossessionCost:(rec,econ,h,month)=>read("vacantPossessionCost","",rec,econ,h,month),
    // a deed on the player's book
    liveHoldingValue:(g,rec)=>on(g,"deedMark",rec.bbl).live,
    ownedValueParts:(g,rec)=>({value:on(g,"deedMark",rec.bbl).value}),

    /** a project is {bbl, source, startM, deliverM, sfByUse} */
    queueSupplyProject:(g,p)=>step(g,"queueProject",p.bbl,p.source,p.startM??null,p.deliverM,p.sfByUse),
    rescheduleSupplyProject:(g,bbl,deliverM)=>step(g,"rescheduleProject",bbl,deliverM),
    stallSupplyProject:(g,bbl)=>step(g,"stallProject",bbl),
    settleSupplyDeliveries:g=>step(g,"settleDeliveries"),
    reconcileSupplyQueue:g=>step(g,"reconcileQueue"),
  };
};
