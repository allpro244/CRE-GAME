// Engine functions the page never calls, answered for tests by test/qa/firms.rs: firms: minds, money, tax, people and reputation.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
export default (E,{read,sync,step})=>{
  const ask=(g,name,key,...args)=>{sync(g);return read(name,key,...args);};
  // a firm written by hand: the fields every firm has, unless the test gives them
  const bare=r=>({id:"x",name:"X",cash:0,debt:0,bbls:[],bornM:0,...r,targetLtv:r.targetLtv??null});
  const firmAt=name=>(g,r)=>ask(g,name,r.id);
  const inTown=name=>(g,parcels,r)=>ask(g,name,r.id);
  const table=(name,arm)=>{let v;Object.defineProperty(E,name,{configurable:true,get:()=>v??=read(arm)});};
  table("OWN_POOLS","ownPools"); table("BAND_TERMS","bandTerms");
  const rows={};
  return {
    sourceOf:r=>read("sourceOf","",bare(r)),
    foundMind:(g,r)=>ask(g,"foundMind","",bare(r)),
    founding:(g,id,what)=>ask(g,"founding",id,what),
    foundingAges:us=>read("foundingAges","",us),
    capitalRow:c=>rows[c]??=read("capitalRow",c)[0],
    institutionSource:name=>read("institutionSource",name),
    ltvCeiling:(g,r)=>ask(g,"ltvCeiling","",r),
    rivalPeriodOpen:firmAt("rivalPeriodOpen"),
    firmPlanLine:(g,parcels,r)=>ask(g,"firmPlanLine",r.id)[0]??undefined,

    capitalTaxStatus:c=>read("capitalTaxStatus",c),
    firmTaxStatus:r=>read("firmTaxStatus","",bare(r)),
    gainRates:(status,y)=>read("gainRates",status,y),
    streetSaleCost:(price,g)=>ask(g,"streetSaleCost","",price),
    lastSale:(g,b)=>ask(g,"lastSale",b)[0]??undefined,
    deprLifeYrs:cls=>read("deprLifeYrs",cls),
    yearOfMonth:m=>read("yearOfMonth","",m),
    depreciableBasis:(g,rec,cost,mv)=>ask(g,"depreciableBasis",rec.bbl,cost,mv),
    gainsTaxOn:(g,r,b,rec,price)=>ask(g,"gainsTaxOn",b,r.id,price),
    holderBasis:(g,rec,b,h,value)=>ask(g,"holderBasis",b,h.id,value),
    holderSaleTax:(g,parcels,h,rec,b,price)=>ask(g,"holderSaleTax",b,h.id,price),
    holderFloor:(g,h,b)=>ask(g,"holderFloor",b,h.id)[0]??undefined,
    taxStatusOf:h=>read("taxStatusOf","",h),
    firmSells:(g,r,b,price,buyer)=>step(g,"firmSells",r.id,b,price,buyer),
    ownerSells:(g,parcels,b,price)=>step(g,"ownerSells",b,price),

    register:g=>ask(g,"register"),
    principalsDie:(g,r,people)=>ask(g,"principalDiesM",r.id,people),
    survival:(sex,age)=>read("survival",sex,age),
    ensureMinds:g=>{step(g,"ensureMinds");},
    tickCorporate:g=>{step(g,"tickCorporate");},
    eqOf:(g,r)=>ask(g,"eqOf",r.id),
    foundersGone:firmAt("foundersGone"),
    nextTeamWeight:firmAt("nextTeamWeight"),
    heirsSellByM:firmAt("heirsSellByM"),
    gainFromTrade:inTown("gainFromTrade"),
    dealRoom:(g,r)=>ask(g,"dealRoom",r.id)[0]??Infinity,
    succession:(g,parcels,r)=>{step(g,"succession",r.id);},
    canRetireInKind:firmAt("canRetireInKind"),
    retireInKind:(g,r)=>step(g,"retireInKind",r.id),
    tickRivalTakeovers:g=>{step(g,"tickRivalTakeovers");},
    poachForBuildToSuit:(g,parcels,r,rec,use,sf,m)=>{step(g,"poachForBuildToSuit",r.id,rec.bbl,use,sf,m);},

    outcomeEvidence:(actual,pitch,mult)=>read("outcomeEvidence","",actual??null,pitch??null,mult),
    sizeWeight:(equity,level=1)=>read("sizeWeight","",equity,level),
    scoreOf:(ev,now)=>read("scoreOf","",ev,now),
    floorBand:score=>read("floorBand","",score),
    rankBand:(rank,of)=>read("rankBand","",rank,of),
    rivalEvidence:(g,r)=>ask(g,"rivalEvidence","",bare(r)),
    noteRealised(g,r,jv,price,lpOut,lost=false){Object.assign(r,ask(g,"noteRealised","",bare(r),jv??null,price,lpOut,lost));},
    rivalBuys(g,parcels,rec,price,prefer){const [id]=step(g,"rivalBuys",rec.bbl,price,prefer?.id??null);return id==null?null:g.rivals.find(r=>r.id===id);},

    /** `n` months with the state left in Rust between them (about twice as fast as advanceMonth): `see` gets what each
     * month left (monthLook in firms.rs), and a player who goes under is put back in business. */
    playOn(g,parcels,bbls,adjacency,n,see=()=>{}){
      for(let k=0;k<n;k++){
        if(k===0) g=E.advanceMonth(g,parcels,bbls,adjacency);
        else {
          const r=E.rs.month_run_held(JSON.stringify({prologue:true}),0);
          if(r.startsWith("error")||JSON.parse(r).at!==null) throw Error(`month ${k+1} of ${n}: ${r}`);
        }
        const look=read("monthLook");
        if(look.over){ g=E.restoreCheckpoint(E.heldText()); g.gameOver=null; g.cash=6e6; sync(g); }
        see(look);
      }
      const end=E.restoreCheckpoint(E.heldText());
      if(!(n>0&&read("monthLook").month===end.month)) throw Error("no months played");
      return end;
    },
    newFirms:g=>ask(g,"newFirms"),
    wouldBuy:(g,rec,price,firms)=>ask(g,"wouldBuy",rec.bbl,price,firms.map(r=>r.id)),

    credibilityK(groups){const {v,k:[k0],Z}=read("credibilityK","",groups),k=k0??Infinity;return {v,k,Z,a:v/k};},
    varianceRatioK:(s2,t2)=>read("varianceRatioK","",s2,t2)[0]??Infinity,
    credWeight:(n,k)=>read("credWeight","",n,k===Infinity?null:k),
    peerPop:(city,year)=>read("peerPop","",city,year),

    pFail:(g,who)=>ask(g,"pFail",who),
    closeOdds:(g,who="player")=>ask(g,"closeOdds",who),
    psaFailRate:g=>ask(g,"psaFailRate"),
    notePsa:(g,who,failed)=>{step(g,"notePsa",who,failed);},
    sellerAnswer:(book,t,bids)=>read("sellerAnswer","",book,t,bids),
    dealWorth:(g,r,b,value)=>ask(g,"dealWorth",b,r.id,value),
    maybeSellYourLoan:g=>{step(g,"maybeSellYourLoan");},
    paperAsk:(bal,value,p)=>read("paperAsk","",bal,value,p),

    duressOffer:(g,parcels,r,b,rec,opinion=false)=>ask(g,"duressOffer",r.id,b,opinion),
    disposalNets:(g,r,b,prices)=>ask(g,"disposalNets",r.id,b,prices),
    duressRound:g=>ask(g,"duressRound"),
    listUnderDuress:(g,parcels,r,b)=>step(g,"listUnderDuress",r.id,b),
    tickListingAbsorption:g=>{step(g,"tickListings");},
    vesselValue:(g,rec,h)=>ask(g,"vesselValue",rec.bbl,h),
    callCapital:(g,r,want)=>step(g,"callCapital",r.id,want),
    watchedMonth:g=>step(g,"watchedMonth"),
  };
};
