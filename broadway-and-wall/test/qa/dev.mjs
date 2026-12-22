// Engine functions the page never calls, answered for tests by test/qa/dev.rs: plans, costs, crews, deliveries and assembled sites.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
import {replacer} from "../rs-engine.mjs";
const plain=x=>JSON.parse(JSON.stringify(x,replacer));

export default (E,{read:readAs,sync,step:stepAs})=>{
  const read=(name,...a)=>readAs("dev."+name,...a), step=(g,name,...a)=>stepAs(g,"dev."+name,...a);
  const on=(g,name,...a)=>{sync(g);return read(name,...a);};
  // the engine's own tables, read once a state is held
  const table=(name,reader)=>{let t;Object.defineProperty(E,name,{get:()=>t??=read(reader)});};
  table("BUILD_TIERS","tiers"); table("PROGRAMS","programs"); table("OUT_OF_TOWN_NAME","outOfTownName");
  const priorValue=E.holdingValue;
  return {
    // a building as the test hands it over, edited or not
    condCeiling:(rec,month)=>read("condCeiling","",rec,month),
    partSpec:(rec,part)=>read("partSpec",part,rec),
    partNew:(rec,month,part)=>read("partNew",part,rec,month),
    retailDemandOf:rec=>read("retailDemand","",rec),
    /** the rent and occupancy an underwriter gives a building drawn by the test, in `g`'s market */
    believedRentPsfYr:(g,rec,condition,use)=>on(g,"believedRent",use,rec,condition),
    believedOccupancy:(g,rec,use,stabilised=false)=>on(g,"believedOcc",use,rec,stabilised),

    /** `ltc`: the share of cost to borrow (the most the desk lends when left out) */
    underwriteDevelopment:(g,_parcels,bbl,use,floors,coverage=0.62,ltc=null)=>on(g,"underwrite",bbl,use,floors,coverage,ltc)[0],
    projectCostMult:(g,bbl,_use,ground)=>on(g,"siteCostMult",bbl,ground),
    siteGroundMult:(_parcels,bbl)=>read("siteGround",bbl),
    tradeAreaDemand:(g,_parcels,bbl,radiusM)=>on(g,"tradeArea",bbl,radiusM),
    forwardVacancy:(econ,use,extraSf=0,monthsAhead=18,ownBbl=null)=>read("forwardVacancy",use,plain(econ),extraSf,monthsAhead,ownBbl),

    tenderQuote:(g,bbl,sf)=>on(g,"tender",bbl,sf)[0]??undefined,
    siteSeason:(bbl,month)=>read("siteSeason",bbl,month),
    takeoverPrice:(g,bbl,sf,costToComplete,wasBid=null)=>on(g,"takeoverPrice",bbl,sf,costToComplete,wasBid),
    takeoverDevelopment:(g,_parcels,bbl,half)=>step(g,"takeover",bbl,half),

    devScheme:(g,r,rec,map)=>on(g,"scheme",rec.bbl,r.id,!!map)[0]??undefined,
    /** `r`: a firm of `g`'s, or an edited copy of one */
    devTeamOf:(g,_parcels,r)=>on(g,"team",r.id,g.rivals.includes(r)?null:r)[0]??undefined,

    siteRoot:(g,bbl)=>on(g,"siteRoot",bbl),
    /** the lot without the town's stamps on it: its feet, its envelope and its live demand */
    resolveRecBare:(_parcels,g,bbl)=>on(g,"bareRec",bbl)[0],

    // the record, the market and the holding are read as handed over, edited or not
    landValueOf:(rec,econ)=>read("landValueOf","",rec,plain(econ)),
    holdingValue:(rec,econ,h,month)=>econ===undefined?priorValue(rec):read("holdingValue","",rec,plain(econ),h,month),
    landAppraisalFloor:(rec,econ,w,clearing=0)=>read("landAppraisalFloor","",rec,plain(econ),+w,clearing),
    leaseUpMarkAt:(rec,econ,condition,sinceM,letShare,cap)=>read("leaseUpMarkAt","",rec,plain(econ),condition,sinceM,letShare,cap)[0],
    wreckCost:(sf,costIdx)=>read("wreckCost","",sf,costIdx),
    vacantPossessionCost:(rec,econ,h,month)=>read("vacantPossessionCost","",rec,plain(econ),h,month),
    // a deed on the player's book
    liveHoldingValue:(g,rec)=>on(g,"deedMark",rec.bbl).live,
    ownedValueParts:(g,rec)=>({value:on(g,"deedMark",rec.bbl).value}),
    marketAdj:(g,rec)=>on(g,"marketAdj",rec.bbl),

    /** a project is {bbl, source, startM, deliverM, sfByUse} */
    queueSupplyProject:(g,p)=>step(g,"queueProject",p.bbl,p.source,p.startM??null,p.deliverM,p.sfByUse),
    rescheduleSupplyProject:(g,bbl,deliverM)=>step(g,"rescheduleProject",bbl,deliverM),
    stallSupplyProject:(g,bbl)=>step(g,"stallProject",bbl),
    settleSupplyDeliveries:g=>step(g,"settleDeliveries"),
    reconcileSupplyQueue:g=>step(g,"reconcileQueue"),

    /** the months a Year or Skip click plays, as the page plays them (state/nativeMonth.ts nativeSpan): the state stays in Rust to the month that stops the clock */
    advanceUntilAttention(g,parcels,bbls,adjacency,cap,seen){
      if(g.gameOver||cap<=0) return {s:g,months:0,reason:null};
      E.loadTown(parcels,adjacency);
      const rule=E.stopRuleData(g,parcels,seen?.filter(k=>k!=="over"));
      const native=(what,text)=>{if(text.startsWith("error")) throw Error(`${what}: ${text.slice(0,200)}`);return text;};
      const json=text=>JSON.parse(text.split("\u0001")[1]??"null");
      let stop=null, months=0;
      while(!stop&&months<cap){
        const {at}=JSON.parse(native("month_run_held",E.rs.month_run_held("{}",0)));
        if(at!==null) throw Error(`the month stops at entry ${at}`);
        stop=json(native("stopAt",E.rs.iface_call("stopAt",JSON.stringify([rule]),true)));
        months++;
      }
      const s=E.restoreCheckpoint(E.heldText());
      if(s.month!==g.month+months) throw Error(`${months} months played from ${g.month} end on ${s.month}`);
      // the lots the months cut, into the town
      if((s.cutOrder?.length??0)!==(g.cutOrder?.length??0))
        for(const [b,r] of Object.entries(JSON.parse(json(native("parcelsDump",E.rs.creation_json("parcelsDump","[]","null")))))){
          if(!parcels[b]) bbls.push(b);
          parcels[b]=r;
        }
      if(!stop||(stop.key==="over"&&seen?.includes("over"))) return {s,months,reason:null};
      return {s,months,reason:stop.label,key:stop.key,critical:stop.critical};
    },
  };
};
