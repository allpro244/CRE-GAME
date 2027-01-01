// Engine functions the page never calls, answered for tests by test/qa/loans.rs: mortgages, appraisals, refinancing, workouts and exchanges.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.

export default (E,{read,sync,step})=>{
  const on=(g,name,...a)=>{sync(g);return read(name,...a);};
  const inf=x=>x??Infinity;
  return {
    quote(g,p,price,noi,klass,street=false,stab,condition,guarantor,appraisal){
      return on(g,street?"streetQuote":"quote",p.id,price,noi,klass,stab,condition,guarantor?.nw,appraisal);
    },
    // debt.ts statedLtv whole: the page's own reads the sheet with no yield and no appraisal
    statedLtv:(g,p,klass,condition,street=false,attach=0,at={},over=1)=>on(g,"statedLtv",p.id,klass,condition,street,attach,at.yieldPct,at.ratePct,over),
    conditionOk:(p,condition,spec)=>read("conditionOk",p.id,condition,spec),
    guarantorCap:(who,p)=>inf(read("guarantorCap",p.id,who?.nw)[0]),
    concentrationRoom(g,p,klass){const r=on(g,"concentrationRoom",p.id,klass);return {...r,capRoom:inf(r.capRoom)};},
    allInCostPct:(p,rate,ltv=0)=>read("allInCostPct",p.id,rate,ltv),
    requiredDscr:(g,p,condition)=>on(g,"requiredDscr",p.id,condition),
    monthlyPayment:(principal,rate,years)=>read("monthlyPayment","",principal,rate,years),
    lenderAppetite:(g,name)=>on(g,"appetite",name),
    refiCost:(g,h,p,principal)=>on(g,"refiCost",p.id,h,principal),
    collateralFor:(p,c)=>read("collateralFor",p.id,c.value,c.costCap),
    debtCollateral:(g,_parcels,h,rec)=>on(g,"debtCollateral",rec.bbl,h),
    /** `h` a real deed's holding, `rec` a whole lot record */
    collateralHaircut:(h,month,econ,rec)=>read("haircut","",h,h.tenants,month,econ,rec),
    expectedPolicyAvg:(nat,want,restoring,month)=>read("expectedPolicyAvg","",nat,want,restoring,month),
    shortIndexFor:(policy,creditIdx)=>read("shortIndexFor","",policy,creditIdx),
    couponFundable:(g,_parcels,h)=>!!h.loan&&on(g,"couponFundable",h.bbl,h.loan.monthlyPmt),
    conveyedGrade:(g,_rec,bbl)=>on(g,"conveyedGrade",bbl),
    rawMarketAppraisal:(g,_rec,bbl,grade)=>on(g,"rawMarketAppraisal",bbl,grade),
    marketAdj:(g,rec)=>on(g,"marketAdj",rec.bbl),
    /** assetValue of an edited record, in `g`'s market */
    assetValueOf:(g,rec,condition,condIdx)=>on(g,"assetValueOf","",rec,condition,condIdx),
    stabilisedOccupancy:(rec,econ)=>read("stabilisedOccupancy","",rec,econ),
    leaseUpWeight:(rec,sinceM)=>read("leaseUpWeight","",rec,sinceM),
    landAppraisalFloor:(rec,econ,w,clearing=0)=>read("landAppraisalFloor","",rec,econ,+w,clearing),
    leaseUpMarkAt:(rec,econ,condition,sinceM,letShare,cap)=>read("leaseUpMarkAt","",rec,econ,condition,sinceM,letShare,cap)[0],
    refiFacilityRelease:(g,_parcels,bbl)=>on(g,"refiRelease",bbl)[0],

    tickWorkouts:g=>step(g,"tickWorkouts"),
    reinstateFundedForeclosures:g=>step(g,"reinstateFundedForeclosures"),
    settleForeclosures:g=>step(g,"settleForeclosures"),
    originate:(g,p,price,noi,lev=1,condition,klass,stab,guarantor,spec,appraisal)=>step(g,"originate",p.id,price,noi,lev,condition,klass,stab,guarantor?.nw,spec,appraisal),
    /** `deeds` are {h, price}, each `h` a holding on the player's book */
    applyExchangeReplacement:(g,deeds,what)=>step(g,"exchangeReplacement",what,deeds.map(d=>[d.h.bbl,d.price])),
  };
};
