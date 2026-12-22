// Engine functions the page never calls, answered for tests by test/qa/talks.rs: offers, bids, off-market talks and owners' answers.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
import {firm,strike,struckOn} from "./shared.mjs";

export default (E,{read,sync,step})=>{
  // the rulebook's pure functions (month/negotiation.rs and its callers); they need a state held, not which one
  const rule=name=>(...args)=>read("rulebook",name,...args);
  const maybe=([x])=>x??undefined;
  const cap=([x])=>x??Infinity;                    // JSON writes a team with no limit as null
  let outside=0;
  const pure={};
  for(const name of ["askAt","tickUp","sellerWalkAway","sellerAnswer","ownerAnswer","bidAt","buyerAnswer","stillThere","roomStill","postedOpening","normCdf","readLine","lineAt","waitOnLine","tapeHazard","firmBook","firmMove","postStanding","negId"]) pure[name]=rule(name);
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
    firmOffersOn:(g,bbl)=>{sync(g);return read("firmOffersOn",bbl);},
    standingTop:(g,bbl)=>{sync(g);return read("standingTop",bbl);},
    sellerNeeds:(g,_parcels,li,_rec,top)=>{sync(g);return read("sellerNeeds",li.bbl,li,top);},
    forgoneOf:(g,r)=>{sync(g);return maybe(read("forgoneOf","",firm(g,r)));},
    talkRoom:(g,r)=>{sync(g);return cap(read("talkRoom","",firm(g,r)));},
    /** `except`: the listing whose own talks and contract do not count */
    dealRoom:(g,r,except)=>{sync(g);return cap(read("dealRoom","",firm(g,r),except??null));},
    counterTakeOdds:(g,_adjacency,_bbl,a,px)=>{sync(g);return read("counterTakeOdds","",a,px);},

    /** reads inside `f` see the player's undisclosed deeds as a firm on the street does */
    asOutsider:f=>{outside++;try{return f();}finally{outside--;}},
    /** the deed at a price, in a grade and at a condition index (left out: as it stands) */
    dealView:(g,_rec,bbl,price,cond,condIdx)=>{
      sync(g);const ask={price,cond,condIdx,outside:outside>0}, [v]=read("dealView",bbl,ask);
      return v&&strike(v,g,bbl,ask);
    },
    /** With no view the firm reads the engine's own of the deed. With no parcels the lot's schemes are not priced, as when
     * the engine is handed none. `opts`: an owner's {owner, income, heldM, endM, exitPx}. */
    firmLimit:(g,parcels,r,rec,view,opts={})=>{
      sync(g);
      return read("firmLimit",rec.bbl,firm(g,r),view===undefined||view&&struckOn("firmLimit",view,g,rec.bbl).ask,opts,!!parcels,outside>0)[0];
    },
    firmMaxPrice:(g,r,rec,parcels)=>E.firmLimit(g,parcels,r,rec)?.max??0,

    stampApproach:(g,rec,a)=>{sync(g);return read("stampApproach",rec.bbl,a);},
    publicLeads:g=>new Map(step(g,"publicLeads")),
    deskCalls:(g,parcels,adjacency)=>{E.loadTown(parcels,adjacency);return step(g,"deskCalls").map(({firm:id,...c})=>({r:g.rivals.find(r=>r.id===id),...c}));},
    openQuiet:(g,_parcels,r,_rec,bbl,{F,A0,T,top,reason})=>step(g,"openQuiet",bbl,r.id,F,A0,T,{firm:top.r.id,max:top.max,afford:top.afford},reason),
    clearRivalClaims:(g,bbl)=>{step(g,"clearRivalClaims",bbl);},

    tickTalks:g=>{step(g,"tickTalks");},
    ensureNegs:g=>{step(g,"ensureNegs");},
  };
};
