// Engine functions the page never calls, answered for tests by test/qa/selling.rs: listings, sales, closings, contracts and brokers.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
export default (E,{read,sync,step})=>{
  const ask=(g,name,key,...args)=>{sync(g);return read(`sell.${name}`,key,...args);};
  /** a firm crosses by its id, so an edited copy of it would be answered on the state's own */
  const firm=(g,r)=>{
    const own=g.rivals.find(x=>x.id===r.id);
    if(own!==r&&JSON.stringify(own)!==JSON.stringify(r)) throw Error(`an edited copy of ${r.id}; put it in the state first`);
    return r.id;
  };
  const round=name=>(g,_p,rec,li)=>{
    const {n,bids}=ask(g,name,rec.bbl,li);
    return {n,bids:bids.map(({i,afford,...b})=>({...b,r:g.rivals[i],afford:afford??undefined}))};
  };
  const onListing=li=>read("sell.listing","",{bbl:"",listedM:0,expiresM:0,...li});
  return {
    reconcileContracts:g=>{step(g,"reconcileContracts");},
    /** a view stays in Rust: the test holds the terms it was struck on, and each reader strikes it again on them */
    dealView:(g,rec,bbl,px,cond,condIdx)=>{
      if(bbl!==rec.bbl) throw Error("a view of another lot's record");
      const v={bbl,px,cond:cond??null,condIdx:condIdx??null};
      return ask(g,"dealView",bbl,v)[0]?v:null;
    },
    firmLimit:(g,_p,r,rec,view)=>ask(g,"firmLimit",rec.bbl,firm(g,r),view??null)[0],
    hasPlanAt:(g,_p,r,rec,px)=>ask(g,"hasPlanAt",rec.bbl,firm(g,r),px),
    rivalBuys:(g,_p,rec,px,prefer)=>{const i=step(g,"sell.rivalBuys",rec.bbl,px,prefer?firm(g,prefer):null);return i===null?null:g.rivals[i];},
    bidRound:round("bidRound"),
    landBidRound:round("landBidRound"),
    listingReserve:li=>onListing(li).reserve,
    purseFloor:li=>onListing(li).purseFloor,
    voluntaryAtReserve:li=>onListing(li).voluntaryAtReserve,
    shadedBid:(max,n)=>read("sell.shadedBid","",max,n),
    execSellM:()=>read("sell.execSellM"),
    tickListingAbsorption:g=>{step(g,"sell.tickListingAbsorption");},
    applySaleInstructions:g=>{step(g,"sell.applySaleInstructions");},
    offend:(g,id,months)=>{step(g,"sell.offend",id,months);},

    teamOf:(g,r)=>ask(g,"teamOf","",firm(g,r)),
    ensureTeams:g=>{step(g,"sell.ensureTeams");},
    dealRoom:(g,r,except)=>ask(g,"dealRoom","",firm(g,r),except??null),
    packageRoom:(g,r,k)=>ask(g,"packageRoom","",firm(g,r),k),
    noteDeal:(r,bbl,month)=>{r.deals=read("sell.noteDeal",bbl,r,month);},
    notePackage:(g,r,bbls,month)=>{step(g,"sell.notePackage","",firm(g,r),bbls,month);},
    transferDeed:(g,bbl,to,price,deal=true)=>{step(g,"sell.transferDeed",bbl,firm(g,to),price,deal);},

    negId:(bbl,buyer)=>read("sell.negId",bbl,buyer.k,buyer.id??null),
    portfolioBuyerDepth:(g,_p,bbls,price)=>{sync(g);return read("portfolioDepth","",bbls,price);},
    compsFace:(e,mkt,use)=>read("sell.compsFace",use,mkt),
    streetCondIdx:(g,rec)=>ask(g,"streetCondIdx",rec.bbl),
    /** `signing`: by the signings' own writer of the log, else the firms' */
    recordPropertyEvent:(g,bbl,event,signing=false)=>{step(g,"sell.recordPropertyEvent",bbl,event,signing);},
    brokerIdFor:(g,bbl)=>ask(g,"brokerIdFor",bbl),
    creditBrokerFee:(g,bbl)=>{step(g,"sell.creditBrokerFee",bbl);},

    streetSaleCost:(price,g)=>ask(g,"streetSaleCost","",price),
    capitalRow:source=>({premium:read("sell.capitalPremium",source)}),
    cpiAt:y=>read("sell.cpiAt","",y),
    realCreLevel:y=>read("sell.realCreLevel","",y),
    noteRegisterBuy:(g,bbl,price,from)=>{step(g,"sell.noteRegisterBuy",bbl,price,from);},
    holderCapital:(g,h)=>ask(g,"holderCapital","",h),
    holderView:(g,_rec,bbl,id)=>{const [value]=ask(g,"holderView",bbl,id??null);return value===null?null:{value,view:{bbl,holder:id??null}};},
    holderKeep:(g,h,view,bbl,premium)=>ask(g,"holderKeep",view.bbl,h,view,bbl??null,premium??null),
    holderFloor:(g,_p,h,_rec,bbl,view,value)=>ask(g,"holderFloor",bbl,h,view,value)[0],
    holderBasis:(g,_rec,bbl,h,value)=>ask(g,"holderBasis",bbl,h,value),
    revealPremium:(g,h,bbl,view,px)=>step(g,"sell.revealPremiums","",[{h,bbl,view,px}])[0],
    /** many deeds bought at once ({h, bbl, view, px} each): what every purchase reveals, written on the state */
    revealPremiums:(g,buys)=>step(g,"sell.revealPremiums","",buys.map(({h,bbl,view,px})=>({h,bbl,view,px}))),
  };
};
