// Engine functions the page never calls, answered for tests by test/qa/talks.rs: offers, bids, off-market talks and owners' answers.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
export default (E,{read,sync,step})=>{
  // the rulebook's pure functions (month/negotiation.rs and its callers); they need a state held, not which one
  const rule=name=>(...args)=>read("rulebook",name,...args);
  const maybe=([x])=>x??undefined;
  const cap=([x])=>x??Infinity;                    // JSON writes a team with no limit as null
  // a firm the state holds as it is crosses by id; an edited or invented one stands in the state for the read
  const firm=(g,r)=>{const own=g.rivals.find(x=>x.id===r.id);return own&&(own===r||JSON.stringify(own)===JSON.stringify(r))?r.id:r;};
  // a deal view cannot cross back: a read that takes one strikes the same view again, on the state it was struck on
  const struck=new WeakMap();
  const again=(what,v,g,bbl)=>{const q=struck.get(v);if(!q||q.g!==g||q.bbl!==bbl) throw Error(`${what}: a view struck on another state or lot`);return q.ask;};
  let outside=0;
  const onStreams=(g,rng,streams)=>{g.rng=rng;if(streams) g.streams=streams;E.touched(g);};
  const pure={};
  for(const name of ["askAt","tickUp","sellerWalkAway","sellerAnswer","ownerAnswer","bidAt","buyerAnswer","stillThere","roomStill","postedOpening","normCdf","readLine","lineAt","waitOnLine","tapeHazard","firmBook","firmMove","postStanding","negId","listingReserve"]) pure[name]=rule(name);
  return {
    ...pure,
    standing:(n,by)=>rule("standing")(n,by)[0],
    firmW:b=>rule("firmW")(b.max,b.afford),
    /** the bidders best first; three are asked for their best, as actions/sell.rs best_and_final asks */
    deadlineRound:(xs,finalists=3)=>rule("deadlineRound")(xs,finalists).map(({k,...r})=>({...xs[k],...r})),
    /** `capOf(firm)` its places and equity; `rerun(deed)` the next firm's accept once the deed's first is dropped */
    settle:(acc,capOf,rerun)=>{
      const next=Object.fromEntries(acc.map(a=>[a.key,rerun(a.key)??null]));
      const ids=[...acc,...Object.values(next).filter(Boolean)].map(a=>a.firmId);
      return rule("settle")(acc,Object.fromEntries(ids.map(id=>[id,capOf(id)])),next);
    },
    /** the Talks the screens read, written from a negotiation */
    mirrorTalk:(g,n)=>{sync(g);return read("mirrorTalk","",n);},
    openEnded:(g,id)=>{sync(g);return read("openEnded",id);},
    /** one draw on a stream of `g` */
    rng:(g,channel="econ")=>{sync(g);const [u,rng,streams]=read("talkDraw",channel);onStreams(g,rng,streams);return u;},

    firmOffersOn:(g,bbl)=>{sync(g);return read("firmOffersOn",bbl);},
    standingTop:(g,bbl)=>{sync(g);return read("standingTop",bbl);},
    sellerNeeds:(g,_parcels,li,_rec,top)=>{sync(g);return read("sellerNeeds",li.bbl,li,top);},
    forgoneOf:(g,r)=>{sync(g);return maybe(read("forgoneOf","",firm(g,r)));},
    talkRoom:(g,r)=>{sync(g);return cap(read("talkRoom","",firm(g,r)));},
    dealRoom:(g,r)=>{sync(g);return cap(read("dealRoom","",firm(g,r)));},
    counterTakeOdds:(g,_adjacency,_bbl,a,px)=>{sync(g);return read("counterTakeOdds","",a,px);},

    /** reads inside `f` see the player's undisclosed deeds as a firm on the street does */
    asOutsider:f=>{outside++;try{return f();}finally{outside--;}},
    dealView:(g,rec,bbl,price,cond,condIdx)=>{
      sync(g);const ask=[price,cond??null,condIdx??null,outside>0], [v]=read("dealView",bbl,...ask);
      if(v) struck.set(v,{g,bbl,ask});
      return v;
    },
    /** with no parcels the lot's schemes are not priced, as when the engine is handed none */
    firmLimit:(g,parcels,r,rec,view)=>{sync(g);return read("firmLimit",rec.bbl,firm(g,r),view?again("firmLimit",view,g,rec.bbl):null,!!parcels,outside>0)[0];},
    firmMaxPrice:(g,r,rec,parcels)=>{sync(g);return read("firmLimit",rec.bbl,firm(g,r),null,!!parcels,outside>0)[0]?.max??0;},
    holderView:(g,rec,bbl,holderId)=>{
      sync(g);const [hv]=read("holderView",bbl,holderId??null);
      if(hv) struck.set(hv.view,{g,bbl,ask:holderId??null});
      return hv;
    },
    holderFloor:(g,_parcels,h,_rec,bbl,view)=>{sync(g);return read("holderFloor",bbl,again("holderFloor",view,g,bbl),h)[0];},
    sellerTerms:(g,_parcels,r,rec,bbl,mark,why,grade)=>{sync(g);return read("sellerTerms",bbl,firm(g,r),mark,why,grade??null);},
    bidRound:(g,_parcels,rec,{ask,reserve})=>{
      sync(g);const {n,bids}=read("bidRound",rec.bbl,ask,reserve??null);
      return {n,bids:bids.map(({firm:id,...b})=>({r:g.rivals.find(r=>r.id===id),...b}))};
    },

    stampApproach:(g,rec,a)=>{sync(g);return read("stampApproach",rec.bbl,a);},
    /** the answer's one draw is all it leaves on the state */
    ownerAnswersCall:(g,parcels,adjacency,rec,held,caller,channel)=>{
      E.loadTown(parcels,adjacency);sync(g);
      const [x,rng,streams]=read("ownerAnswersCall",rec.bbl,held??null,firm(g,caller),channel);
      onStreams(g,rng,streams);
      return x?{...x,ask:x.ask??undefined}:{refused:true};
    },
    publicLeads:g=>new Map(step(g,"publicLeads")),
    deskCalls:(g,parcels,adjacency)=>{E.loadTown(parcels,adjacency);return step(g,"deskCalls").map(({firm:id,...c})=>({r:g.rivals.find(r=>r.id===id),...c}));},
    openQuiet:(g,_parcels,r,_rec,bbl,{F,A0,T,top,reason})=>step(g,"openQuiet",bbl,r.id,F,A0,T,{firm:top.r.id,max:top.max,afford:top.afford},reason),
    clearRivalClaims:(g,bbl)=>{step(g,"clearRivalClaims",bbl);},

    tickTalks:g=>{step(g,"tickTalks");},
    ensureNegs:g=>{step(g,"ensureNegs");},

    stopRule:(g,_parcels,seen)=>{
      sync(g);const rule=read("stopRule","",seen?[...seen]:null);
      return cur=>{sync(cur);return maybe(read("stopAt","",rule));};
    },
  };
};
