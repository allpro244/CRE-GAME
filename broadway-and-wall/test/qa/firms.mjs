// Engine functions the page never calls, answered for tests by test/qa/firms.rs: firms: minds, money, tax, people and reputation.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
import {patch} from "../credit-engine.mjs";
import {firm,once} from "./shared.mjs";

export default (E,{read,sync,step})=>{
  const ask=(g,name,key,...args)=>{sync(g);return read(name,key,...args);};
  const firmAt=name=>(g,r)=>ask(g,name,r.id);
  const inTown=name=>(g,parcels,r)=>ask(g,name,r.id);
  const bands=once(()=>read("bandTerms"));
  return {
    /** what each band's name costs it: its terms, by band */
    get BAND_TERMS(){return bands();},
    sourceOf:r=>read("sourceOf","",r),
    foundMind:(g,r)=>ask(g,"foundMind","",r),
    founding:(g,id,what)=>ask(g,"founding",id,what),
    foundingAges:us=>read("foundingAges","",us),
    institutionSource:name=>read("institutionSource",name),
    ltvCeiling:(g,r)=>ask(g,"ltvCeiling","",r),
    rivalPeriodOpen:firmAt("rivalPeriodOpen"),
    firmPlanLine:(g,parcels,r)=>ask(g,"firmPlanLine",r.id)[0]??undefined,

    capitalTaxStatus:c=>read("capitalTaxStatus",c),
    firmTaxStatus:r=>read("firmTaxStatus","",r),
    deprLifeYrs:cls=>read("deprLifeYrs",cls),
    yearOfMonth:m=>read("yearOfMonth","",m),
    depreciableBasis:(g,rec,cost,mv)=>ask(g,"depreciableBasis",rec.bbl,cost,mv),
    gainsTaxOn:(g,r,b,rec,price)=>ask(g,"gainsTaxOn",b,firm(g,r),price),
    holderSaleTax:(g,parcels,h,rec,b,price)=>ask(g,"holderSaleTax",b,h.id,price),
    firmSells:(g,r,b,price,buyer)=>step(g,"firmSells",r.id,b,price,buyer),
    ownerSells:(g,parcels,b,price)=>step(g,"ownerSells",b,price),

    principalsDie:(g,r,people)=>ask(g,"principalDiesM",r.id,people),
    ensureMinds:g=>{step(g,"ensureMinds");},
    tickCorporate:g=>{step(g,"tickCorporate");},
    eqOf:(g,r)=>ask(g,"eqOf",r.id),
    foundersGone:firmAt("foundersGone"),
    nextTeamWeight:firmAt("nextTeamWeight"),
    heirsSellByM:firmAt("heirsSellByM"),
    gainFromTrade:inTown("gainFromTrade"),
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
    /** rows of {m, ev, size, kind: "investor" or "deal"} */
    rivalEvidence:(g,r)=>ask(g,"rivalEvidence","",firm(g,r)),
    noteRealised:(g,r,jv,price,lpOut,lost=false,deed=null)=>{patch(r,ask(g,"noteRealised","",r,jv??null,price,lpOut,lost,deed));},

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
    credibilityFromSums(groups){const {k:[k],Z}=read("credibilityFromSums","",groups);return {k:k??Infinity,Z};},
    varianceRatioK:(s2,t2)=>read("varianceRatioK","",s2,t2)[0]??Infinity,
    credWeight:(n,k)=>read("credWeight","",n,k===Infinity?null:k),
    peerPop:(city,year)=>read("peerPop","",city,year),

    pFail:(g,who)=>ask(g,"pFail",who),
    closeOdds:(g,who="player")=>ask(g,"closeOdds",who),
    psaFailRate:g=>ask(g,"psaFailRate"),
    notePsa:(g,who,failed)=>{step(g,"notePsa",who,failed);},
    dealWorth:(g,r,b,value)=>ask(g,"dealWorth",b,r.id,value),
    maybeSellYourLoan:g=>{step(g,"maybeSellYourLoan");},
    paperAsk:(bal,value,p)=>read("paperAsk","",bal,value,p),

    disposalNets:(g,r,b,prices)=>ask(g,"disposalNets",r.id,b,prices),
    duressRound:g=>ask(g,"duressRound"),
    listUnderDuress:(g,parcels,r,b)=>step(g,"listUnderDuress",r.id,b),
    vesselValue:(g,rec,h)=>E.holdingValue(rec,g.econ,h,g.month),
    callCapital:(g,r,want)=>step(g,"callCapital",r.id,want),
    watchedMonth:g=>step(g,"watchedMonth"),
  };
};
