// Engine functions the page never calls, answered for tests by test/qa/leasing.rs: letters of intent, brokers, tours and auto-lease.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
import {patch} from "../credit-engine.mjs";

export default (E,{read,sync,step})=>{
  let freeMax;
  // the free months a lease year may carry, by use
  Object.defineProperty(E,"FREE_MAX_YR",{get:()=>freeMax??=read("freeMaxYr")});
  const at=(g,name,key,...args)=>{sync(g);return read(name,key,...args);};
  const set=o=>Object.fromEntries(Object.entries(o).filter(([,v])=>v!=null));
  return {
    // rules on numbers alone: the state is not read, but one must be held
    reachOf:(ageM,exclusive)=>read("reach","",ageM,exclusive),
    exclusivePays:(ageM,monthsToLet,termM)=>read("exclusivePays","",ageM,monthsToLet,termM),
    leaseShape:(face0,eff,tiPerYr,termM,use,freeShare=1)=>read("leaseShape",use,face0,eff,tiPerYr,termM,freeShare),
    paidShare:(termM,freeM)=>read("paidShare","",termM,freeM),
    renewalRefreshShare:fitAgeYrs=>read("refreshShare","",fitAgeYrs),
    letterTerms:(postFace,eff,fitPsf,termM,use,freeShare=1)=>read("letterTerms",use,postFace,eff,fitPsf,termM,freeShare),
    bargain:(best,second)=>read("deal","bargain",best,second),
    dealEff:(best,second)=>read("deal","dealEff",best,second),
    firmWalkAway:(best,second)=>read("deal","walkAway",best,second),
    tourOpen:(opt,alt,postEff,hold=0)=>read("tourOpen","",opt,alt,postEff,hold),
    /** writes the firm's reservation on the letter */
    stampReservation:(loi,offerEff,res)=>{patch(loi,read("stampReservation","",loi,offerEff,res));},
    tenantAnswer:(loi,neOpen,neAsk,bestFinal=false,termCost=0)=>read("tenantAnswer","",loi,neOpen,neAsk,bestFinal,termCost),
    loiMandateScore:(loi,market)=>read("mandateScore","",loi,market),
    /** undefined when nothing is left of the plan */
    seasonPlan:(plan,ageM)=>read("seasonPlan","",plan.noiYr,plan.value,ageM)[0]??undefined,
    planStartM:h=>read("planStart","",h.boughtM,h.deliveredM??null,h.renovatingUntilM??null),
    autoCapLimits:(caps,loi)=>{const l=read("capLimits","",caps,loi.termM,loi.rentPsf);return {freeM:l.freeM??Infinity,tiPsf:l.tiPsf??Infinity};},
    typicalSuiteSf:(rec,use)=>read("suiteSf",use,rec),
    overallScore:(rec,econ,use,condIdx)=>read("score","",econ,rec,use,condIdx),
    scoreVacOf:(econ,use,score)=>read("scoreVac",use,econ,score),

    autoWaitMonths:(g,rec,h,use)=>at(g,"autoWait",use,rec,h),
    autoAccept:(g,rec,h,loi)=>at(g,"autoAccept","",rec,h,loi),
    streetPackage:(g,rec,h,loi)=>at(g,"streetPackage","",rec,h,loi),
    /** `loi`: a letter or a signed lease */
    autoMarketFloor:(rec,g,h,loi)=>at(g,"marketFloor","",rec,h,loi.use??null),
    autoCapsOf:(g,h)=>set(at(g,"capsOf","",h)),
    letterPost:(g,rec,h,use,renewal=false)=>at(g,"letterPost",use,rec,h,renewal),
    holdBack:(g,fid,use)=>at(g,"holdBack",use,fid),
    /** `sitting`: the tenant already in the suite */
    offerForPlayer:(g,rec,firm,use,postEff,termM,sitting=false)=>at(g,"offerForPlayer",use,rec,firm,postEff,termM,sitting),
    renewalFit:(g,rec,h,use,termM,share)=>at(g,"renewalFit",use,rec,h,termM,share),
    /** `ltc`: the share of cost to borrow (the most the desk lends when left out) */
    underwriteDevelopment:(g,_parcels,bbl,use,floors,coverage=0.62,ltc=null)=>at(g,"underwrite",bbl,use,floors,coverage,ltc)[0],
    ageMarketedSpace:(rec,h,m)=>{patch(h,read("marketedSpace","",rec,h,m));},

    /** signs on `g`, whose book holds `h`; the reason when the letter is refused, else null */
    signLoi:(g,rec,h,loi,feeRate=null)=>{
      if(g.holdings[h.bbl]!==h) throw Error("signLoi: the holding is not on this book");
      const [l,why]=step(g,"signLoi",h.bbl,rec,loi,feeRate);
      patch(loi,l);
      return why;
    },
    tickLeasing:g=>step(g,"tickLeasing"),
    autoLeaseDesk:g=>step(g,"autoLeaseDesk"),
    withdrawDeadLetters:(g,_parcels,q,onlyBbl=null)=>step(g,"withdrawDeadLetters","",q,onlyBbl),
    clearRivalClaims:(g,bbl)=>step(g,"clearRivalClaims",bbl),
    /** one draw from a named random stream of `g` */
    rng:(g,channel="econ")=>{
      const [u,r,streams]=read("rngDraw",channel,g.seed,g.rng,g.streams);
      g.rng=r; if(streams) g.streams=streams;
      return u;
    },
  };
};
