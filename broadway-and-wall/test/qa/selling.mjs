// Engine functions the page never calls, answered for tests by test/qa/selling.rs: listings, sales, closings, contracts and brokers.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
import {firm,struckOn} from "./shared.mjs";

export default (E,{read,sync,step})=>{
  const ask=(g,name,key,...args)=>{sync(g);return read(name,key,...args);};
  /** a step moves the state's own firm: an edited copy is refused */
  const own=(g,r)=>{const id=firm(g,r);if(id!==r.id) throw Error(`an edited copy of ${r.id}; put it in the state first`);return id;};
  const round=name=>(g,_p,rec,li)=>{
    const {n,bids}=ask(g,name,rec.bbl,li);
    return {n,bids:bids.map(({i,afford,...b})=>({...b,r:g.rivals[i],afford:afford??undefined}))};
  };
  const onListing=li=>read("listing","",{bbl:"",listedM:0,expiresM:0,...li});
  return {
    reconcileContracts:g=>{step(g,"reconcileContracts");},
    hasPlanAt:(g,_p,r,rec,px)=>ask(g,"hasPlanAt",rec.bbl,firm(g,r),px),
    rivalBuys:(g,_p,rec,px,prefer)=>{const i=step(g,"rivalBuys",rec.bbl,px,prefer?own(g,prefer):null);return i===null?null:g.rivals[i];},
    bidRound:round("bidRound"),
    landBidRound:round("landBidRound"),
    listingReserve:li=>onListing(li).reserve,
    purseFloor:li=>onListing(li).purseFloor,
    voluntaryAtReserve:li=>onListing(li).voluntaryAtReserve,
    shadedBid:(max,n)=>read("shadedBid","",max,n),
    execSellM:()=>read("execSellM"),
    tickListingAbsorption:g=>{step(g,"tickListingAbsorption");},
    applySaleInstructions:g=>{step(g,"applySaleInstructions");},

    teamOf:(g,r)=>ask(g,"teamOf","",firm(g,r)),
    ensureTeams:g=>{step(g,"ensureTeams");},
    packageRoom:(g,r,k)=>ask(g,"packageRoom","",firm(g,r),k),
    noteDeal:(r,bbl,month)=>{r.deals=read("noteDeal",bbl,r,month);},
    notePackage:(g,r,bbls,month)=>{step(g,"notePackage","",own(g,r),bbls,month);},
    transferDeed:(g,bbl,to,price,deal=true)=>{step(g,"transferDeed",bbl,own(g,to),price,deal);},

    portfolioBuyerDepth:(g,_p,bbls,price)=>{sync(g);return E.qaRead("portfolioDepth","",bbls,price);},
    compsFace:(e,mkt,use)=>read("compsFace",use,mkt),
    streetCondIdx:(g,rec)=>ask(g,"streetCondIdx",rec.bbl),
    /** `signing`: by the signings' own writer of the log, else the firms' */
    recordPropertyEvent:(g,bbl,event,signing=false)=>{step(g,"recordPropertyEvent",bbl,event,signing);},
    brokerIdFor:(g,bbl)=>ask(g,"brokerIdFor",bbl),
    creditBrokerFee:(g,bbl)=>{step(g,"creditBrokerFee",bbl);},

    streetSaleCost:(price,g)=>ask(g,"streetSaleCost","",price),
    /** what closing a purchase at this price costs its buyer (closingcost.rs) */
    closingCost:(price,g)=>ask(g,"closingCost","",price),
    realCreLevel:y=>read("realCreLevel","",y),
    noteRegisterBuy:(g,bbl,price,from)=>{step(g,"noteRegisterBuy",bbl,price,from);},
    revealPremium:(g,h,bbl,view,px)=>E.revealPremiums(g,[{h,bbl,view,px}])[0],
    /** many deeds bought at once ({h, bbl, view, px} each): what every purchase reveals, written on the state */
    revealPremiums:(g,buys)=>step(g,"revealPremiums","",buys.map(({h,bbl,view,px})=>({h,bbl,view:struckOn("revealPremiums",view,g,bbl).ask,px}))),
  };
};
