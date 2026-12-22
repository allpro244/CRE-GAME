// Engine functions the page never calls, answered for tests by test/qa/ground.rs: ground leases, taxes, banks and the city.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
export default (E,{read,sync,step})=>{
  const on=(g,...a)=>{sync(g);return read(...a);};
  const {liveSpread,landValue,bareLandRec}=E;
  // Rust reads a lot's own record by its number, and a bare lot is not that record: price it on the one handed over
  const bare=new WeakSet();
  return {
    bareLandRec:(...a)=>{const r=bareLandRec(...a);if(r) bare.add(r);return r;},
    landValue:(rec,econ)=>bare.has(rec)?read("land.lotValue","",rec,econ):landValue(rec,econ),

    groundYieldPct:econ=>read("land.groundYield","",econ),
    underwrittenGrowthPct:econ=>read("land.growth","",econ),
    groundRentRate:(econ,step,every,horizon)=>read("land.rentRate","",econ,step,every,horizon),
    groundLeaseTerms:(gl,econ,month,sf=0)=>read("land.leaseTerms","",gl,econ,month,sf),
    leaseholdTerms:(out,month,sf=0)=>read("land.leaseholdTerms","",out,month,sf),
    groundLeasePv:(terms,land,econ)=>read("land.leasePv","",terms,land,econ),
    leaseholdGroundPv:(h,econ,land,month,sf=0)=>read("land.leaseholdPv","",h.groundRentOut,econ,land,month,sf),
    leasedFeeValue:(gl,lot,econ,month,sf=0)=>read("land.feeValue","",lot,econ,gl,month,sf),
    groundLesseeBuildableSf:(g,_parcels,bbl,use)=>{const [sf,floors,far,envelope]=on(g,"land.lesseeProgram",bbl,use);return sf===undefined?null:{sf,floors,far,envelope};},
    stackPayoff:(h,month,econ)=>{const [balance,penalty]=read("land.payoff","",h,month,econ);return {balance,penalty};},
    portfolioPropertyMonthlyCF:g=>on(g,"land.propertyCf"),
    tickLeaseholds:g=>{step(g,"land.tickLeaseholds");},
    tickTaxAppeals:g=>{step(g,"land.tickTaxAppeals");},
    tickGroundLeases:g=>{step(g,"land.tickGroundLeases");},
    transferGroundLeaseOffBook:(g,bbl)=>{step(g,"land.leaseOffBook",bbl);},
    /** whether there was a lease on a deed of yours, and it ended */
    defaultGroundLease:(g,_parcels,bbl)=>{const had=!!g.groundLeases?.[bbl]&&!!g.holdings[bbl];step(g,"land.leaseDefault",bbl);return had&&!g.groundLeases?.[bbl];},

    openReoPortfolio:(g,_parcels,desk,bbls,borrower,basis)=>{step(g,"reo.open",desk,bbls,borrower,basis);},
    bookReservation:pkg=>read("reo.reservation","",pkg),
    /** one deed of a desk's package settled with the desk at `price` */
    settlePackageDeed:(g,pkg,bbl,price)=>{step(g,"reo.settle",bbl,pkg.id,pkg.sellerLender,price);},

    deskPricing:(g,l)=>on(g,"bank.pricing","",l),
    priceDesks:g=>{step(g,"bank.priceDesks");},
    /** `px`: a desk's own prices, or its name */
    liveSpread:(px,cls,el)=>typeof px==="string"?liveSpread(px,cls):read("bank.liveSpread",cls,px,el),
    economicCost:(px,cls,el)=>read("bank.economicCost",cls,px,el),
    loanEl:(g,p,ltv,klass,attach=0)=>on(g,"bank.loanEl",p.id,ltv,klass,attach)[0]??undefined,
    minDscr:p=>read("bank.minDscr",p.id),
    /** a sheet's quote to a borrower off the street; the player's own is E.buyQuote and E.refiQuotes */
    quote:(g,p,price,noiYr,klass,street,stab,condition)=>{
      if(!street||stab) throw Error("test/qa/ground.mjs quotes the street, on the income in place");
      return on(g,"bank.streetQuote",p.id,price,noiYr,klass,condition);
    },
    deskQuotes:(g,value,noiYr,o={})=>on(g,"bank.deskQuotes","",value,noiYr,o.klass,o.condition),
    matchedRate:(g,won,offers,amount,value,klass)=>on(g,"bank.matchedRate","",won,offers,amount,value,klass),
    noteShutOut:(g,won,offers,amount)=>{step(g,"bank.noteShutOut","",won,offers,amount);},
    streetRateAt:(g,p,ltv,klass)=>on(g,"bank.streetRateAt",p.id,ltv,klass),
    relDiscountAt:(g,p,rec)=>on(g,"bank.relDiscountAt",p.id,rec),
    deskRoom:(g,l,obligor,opening=false)=>on(g,"bank.deskRoom",obligor,l,opening)[0]??Infinity,
    nameLimit:l=>read("bank.nameLimit","",l)[0]??Infinity,
    pickDesk:(g,obligor,amount,value,noiYr,o={})=>step(g,"bank.pickDesk",obligor,amount,value,noiYr,o.klass,o.condition,o.opening,o.record,o.credit),
    deskHasRoom:(g,desk,holder,amount,extra=new Map(),replacing=0,held)=>
      on(g,"bank.hasRoom",desk,holder,amount,Object.fromEntries(extra),replacing,held&&Object.fromEntries(held)),
    tickStreetLoans:g=>{step(g,"bank.tickStreetLoans");},
    parentOf:name=>read("bank.parentOf",name)[0]??undefined,
    capitalFloor:(name,kind,priceLevel)=>read("bank.capitalFloor",name,kind,priceLevel),

    revTotal:lines=>read("city.totals","",lines)[0],
    spendTotal:lines=>read("city.totals","",lines)[1],
    renewalAsk:(econ,yearBuilt,ask,rent)=>read("city.renewalAsk","",econ,yearBuilt,ask,rent),
    flatRollStep:(econ,yearBuilt,inPlace,market)=>read("city.flatRollStep","",econ,yearBuilt,inPlace,market),
    hereRel:econ=>read("city.hereRel","",econ),
  };
};
