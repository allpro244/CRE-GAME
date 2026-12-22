// Engine functions the page never calls, answered for tests by test/qa/tenants.rs: tenants, rents and a building's condition.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
import {econOf,once,spaceOf} from "./shared.mjs";

export default (E,{read,sync,step})=>{
  // pure rules; they need a state held, not which one
  const rule=(name,...args)=>read("tenantRule",name,...args);
  const on=(g,name,key,...args)=>{sync(g);return read(name,key,...args);};
  const rents=e=>econOf(e,"rentIdx","effRentIdx");
  const tables=once(()=>rule("tables"));
  return {
    /** what a month wears off each part of a building */
    get PART_WEAR(){return tables().PART_WEAR;},
    /** the years a build-to-suit's tenant signs for, unless a plan says */
    get BTS_TERM_DEFAULT_Y(){return tables().BTS_TERM_DEFAULT_Y;},
    // a building's condition
    condGrade:idx=>rule("condGrade",idx),
    condCeiling:(rec,month)=>rule("condCeiling",rec,month),
    unrecordedCondIdx:(rec,month)=>rule("unrecordedCondIdx",rec,month),
    streetCondIdxAt:(g,rec)=>on(g,"streetCondIdxAt","",rec),
    streetCondition:(g,rec)=>on(g,"streetCondition","",rec),
    conveyedCondIdx:(g,rec)=>on(g,"conveyedCondIdx","",rec),
    condIdxForGrade:(g,rec,grade=null)=>on(g,"condIdxForGrade","",rec,grade),
    openingCondIdx:(spec=0.5)=>rule("openingCondIdx",spec),
    /** the condition its parts open at when new, or one part's */
    partNew:(rec,month,part=null)=>rule("partNew",rec,month,part),
    partsMean:parts=>rule("partsMean",parts),
    /** wears `parts` in place, as the month does */
    stepParts:(rec,parts,wear,month,kept,ceil)=>{Object.assign(parts,rule("stepParts",rec,parts,wear,month,kept,ceil));},
    /** a month of wear on a made-up building (E.condWear reads one of the town's) */
    wearOf:(rec,month)=>rule("condWear",rec,month),
    plantSave:(rec,h)=>rule("plantSave",rec,h),
    catchUpCapex:(rec,condIdx,costIdx,month,parts=null)=>rule("catchUpCapex",rec,condIdx,costIdx,month,parts),
    // what quality and height are worth
    overallScore:(rec,e,use=null,condIdx=null)=>rule("overallScore",rec,econOf(e,"tierCtx"),use,condIdx),
    specRentMult:(spec,use)=>rule("specRentMult",spec,use),
    heightPremium:floors=>rule("heightPremium",floors),
    /** `firm`'s price for a building the town need not hold, let and stabilised, and the income it pays for: {price, noiYr} */
    stabilisedBid:(g,firm,rec,grade)=>on(g,"stabilisedBid",firm.id,rec,grade),
    // the space market, on any economy with these fields
    housableStock:(e,k)=>rule("housableStock",spaceOf(e),k),
    turnoverYr:(e,k)=>rule("turnoverYr",spaceOf(e),k),
    reletLag:(e,k)=>rule("reletLag",spaceOf(e),k),
    betweenTenantsSf:(occupied,k,e)=>rule("betweenTenantsSf",spaceOf(e),k,occupied),
    reletMonths:k=>rule("reletMonths",k),
    // a landlord's book and the index read off the signed leases
    darkCostStep:(k,post,ref,monthsToLet,darkM=null)=>rule("darkCostStep",k,post,ref,monthsToLet,darkM),
    /** moves the book `L` in place, as the month does */
    reviewAsk:(L,e,k,mkt,opts)=>{Object.assign(L,rule("reviewAsk",L,rents(e),k,mkt,opts));},
    /** `e`: the economy the month opened with, holding the comps signed by its end */
    filteredReadOut:(e,k,m)=>rule("filteredReadOut",{...rents(e),...econOf(e,"rentFilt","comps")},k,m)[0],
    // build-to-suit
    btsRentRead:(g,_parcels,bbl,use,floors,coverage,credit=2,termY=E.BTS_TERM_DEFAULT_Y)=>{
      const [r]=on(g,"btsRentRead",bbl,use,floors,coverage,credit,termY);
      return r&&{...r,need:r.need??Infinity};
    },
    tickBuildToSuit:g=>{step(g,"tickBuildToSuit");},
    creditBrokerFees:(g,bbls,times)=>{step(g,"brokerFees","",bbls,times);},
  };
};
