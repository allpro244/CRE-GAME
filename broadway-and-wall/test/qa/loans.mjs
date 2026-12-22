// Engine functions the page never calls, answered for tests by test/qa/loans.rs: mortgages, appraisals, refinancing, workouts and exchanges.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
import {replacer} from "../rs-engine.mjs";
const plain=x=>JSON.parse(JSON.stringify(x,replacer));

export default (E,{read:readAs,sync,step:stepAs})=>{
  const read=(name,...a)=>readAs("loans."+name,...a), step=(g,name,...a)=>stepAs(g,"loans."+name,...a);
  const on=(g,name,...a)=>{sync(g);return read(name,...a);};
  const inf=x=>x??Infinity;
  const priorValue=E.holdingValue;
  // whole sheets, by id
  const sheets=new Map();
  return {
    productById:id=>{if(!sheets.has(id)) sheets.set(id,read("product",id));return sheets.get(id);},
    quote(g,p,price,noi,klass,street=false,stab,condition,guarantor,appraisal){
      return on(g,street?"streetQuote":"quote",p.id,price,noi,klass,stab,condition,guarantor?.nw,appraisal);
    },
    // debt.ts statedLtv whole: the page's own reads the sheet with no yield and no appraisal
    statedLtv:(g,p,klass,condition,street=false,attach=0,at={},over=1)=>on(g,"statedLtv",p.id,klass,condition,street,attach,at.yieldPct,at.ratePct,over),
    conditionOk:(p,condition,spec)=>read("conditionOk",p.id,condition,spec),
    guarantorCap:(who,p)=>inf(read("guarantorCap",p.id,who?.nw)[0]),
    concentrationRoom(g,p,klass){const r=on(g,"concentrationRoom",p.id,klass);return {...r,capRoom:inf(r.capRoom)};},
    allInCostPct:(p,rate)=>read("allInCostPct",p.id,rate),
    requiredDscr:(g,p,condition)=>on(g,"requiredDscr",p.id,condition),
    monthlyPayment:(principal,rate,years)=>read("monthlyPayment","",principal,rate,years),
    lenderAppetite:(g,name)=>on(g,"appetite",name),
    refiCost:(g,h,p,principal)=>on(g,"refiCost",p.id,h,principal),
    collateralFor:(p,c)=>read("collateralFor",p.id,c.value,c.costCap),
    debtCollateral:(g,_parcels,h,rec)=>on(g,"debtCollateral",rec.bbl,h),
    /** `h` a real deed's holding, `rec` a whole lot record */
    collateralHaircut:(h,month,econ,rec)=>read("haircut","",h,h.tenants,month,plain(econ),rec),
    expectedPolicyAvg:(nat,want,restoring,month)=>read("expectedPolicyAvg","",nat,want,restoring,month),
    shortIndexFor:(policy,creditIdx)=>read("shortIndexFor","",policy,creditIdx),
    couponFundable:(g,_parcels,h)=>!!h.loan&&on(g,"couponFundable","",h.loan.monthlyPmt),
    condGrade:idx=>read("condGrade","",idx),
    conveyedGrade:(g,_rec,bbl)=>on(g,"conveyedGrade",bbl),
    rawMarketAppraisal:(g,_rec,bbl,grade)=>on(g,"rawMarketAppraisal",bbl,grade),
    conveyedValue:(g,_rec,bbl,distress,grade)=>on(g,"conveyedValue",bbl,!!distress,grade),
    marketAdj:(g,rec)=>on(g,"marketAdj",rec.bbl),
    // the record, the market and the holding are read as handed over, edited or not
    holdingValue:(rec,econ,h,month)=>econ===undefined?priorValue(rec):read("holdingValue","",rec,plain(econ),h,month),
    /** assetValue of an edited record, in `g`'s market */
    assetValueOf:(g,rec,condition,condIdx)=>on(g,"assetValueOf","",rec,condition,condIdx),
    stabilisedOccupancy:(rec,econ)=>read("stabilisedOccupancy","",rec,plain(econ)),
    leaseUpWeight:(rec,sinceM)=>read("leaseUpWeight","",rec,sinceM),
    landAppraisalFloor:(rec,econ,w,clearing=0)=>read("landAppraisalFloor","",rec,plain(econ),+w,clearing),
    leaseUpMarkAt:(rec,econ,condition,sinceM,letShare,cap)=>read("leaseUpMarkAt","",rec,plain(econ),condition,sinceM,letShare,cap)[0],
    refiFacilityRelease:(g,_parcels,bbl)=>{sync(g);return JSON.parse(E.rs.qa_read("loans.refiRelease",bbl,"[]"));},

    tickWorkouts:g=>step(g,"tickWorkouts"),
    reinstateFundedForeclosures:g=>step(g,"reinstateFundedForeclosures"),
    settleForeclosures:g=>step(g,"settleForeclosures"),
    originate:(g,p,price,noi,lev=1,condition,klass,stab,guarantor,spec,appraisal)=>step(g,"originate",p.id,price,noi,lev,condition,klass,stab,guarantor?.nw,spec,appraisal),
    /** `deeds` are {h, price}, each `h` a holding on the player's book */
    applyExchangeReplacement:(g,deeds,what)=>step(g,"exchangeReplacement",what,deeds.map(d=>[d.h.bbl,d.price])),
  };
};
