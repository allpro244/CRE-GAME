// Engine functions the page never calls, answered for tests by test/qa/town.rs: the opening, the town's lots and floors.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
export default (E,{read,sync,step})=>{
  const ask=(name,key="",...a)=>read("town."+name,key,...a);
  const does=(g,name,key="",...a)=>step(g,"town."+name,key,...a);
  // a constant of the engine's, read the first time a test asks for it
  const lazy=(name,get)=>{let v;Object.defineProperty(E,name,{configurable:true,enumerable:true,get:()=>v??=get(),set:value=>Object.defineProperty(E,name,{value,writable:true,configurable:true,enumerable:true})});};
  let tables;const table=()=>tables??=ask("ownerTables");
  for(const name of ["FIRM_KINDS","HOLDER_KINDS","PARTIES","CBP_TIERS","CLASS_OCC","NP"]) lazy(name,()=>table()[name]);
  lazy("CBECS_4B",()=>table().CBECS_4B.map(x=>({maxSf:x??Infinity})));
  lazy("KSV9",()=>table().KSV9.map(x=>({maxV:x??Infinity})));
  lazy("MAX_COVERAGE",()=>ask("maxCoverage"));
  // the held state after months run in place, and the lots cut meanwhile put into the caller's table
  const landed=(cuts,parcels,bbls)=>{
    const s=E.restoreCheckpoint(E.rs.state_held());
    if((s.cutOrder?.length??0)!==cuts){
      const got=E.rs.creation_json("parcelsDump","[]","null");
      for(const [b,row] of Object.entries(JSON.parse(JSON.parse(got.slice(got.indexOf("\u0001")+1))))){if(!parcels[b])bbls.push(b);parcels[b]=row;}
    }
    return s;
  };
  const month=ctx=>{const r=E.rs.month_run_held(ctx,0);if(r.startsWith("error")||JSON.parse(r).at!==null) throw Error("month_run_held: "+r.slice(0,300));};
  return {
    /** `n` Month clicks on the one held state, a lost game bailed out ($6M) and played on; `each` sees every month:
     * { month, over, jobs, officeVac, lines, news } */
    playMonths(g,parcels,bbls,adjacency,n,each){
      E.loadTown(parcels,adjacency);
      for(let left=n;left>0;){
        if(g.gameOver) g={...g,gameOver:null,cash:6e6};
        sync(g);
        const cuts=g.cutOrder?.length??0;
        for(let over=false;left>0&&!over;left--){month('{"prologue":true}');const now=ask("look");each?.(now);over=now.over;}
        g=landed(cuts,parcels,bbls);
      }
      return g;
    },
    cbpRate:pop=>ask("cbpRate","",pop),
    cbpFirms:(pop,builders)=>ask("cbpFirms","",pop,builders),
    empShare:pop=>ask("empShare","",pop),
    syndicatorShare:()=>table().SYNDICATOR_SHARE,
    cbecsBand:sf=>ask("cbecsBand","",sf),
    shareOf:(d,emp)=>ask("shareOf",d.k,d.sf,d.v12,emp),
    townTarget:(deeds,pop,dollar)=>ask("townTarget","",deeds,pop,dollar),
    /** `n` seats by largest remainder over the weights, by name */
    apportion:(n,w)=>{const keys=Object.keys(w), got=ask("apportion","",n,keys.map(k=>w[k]));return Object.fromEntries(keys.map((k,i)=>[k,got[i]]));},
    foldShares:(s,seats)=>ask("foldShares","",[s],seats)[0],
    /** every row's shares folded onto the seats, in the rows' order */
    foldAll:(rows,seats)=>ask("foldShares","",rows.map(r=>r.s),seats),
    dealDeeds:(rows,seats)=>ask("dealDeeds","",rows,seats),
    openingBuilders:g=>{sync(g);return ask("openingBuilders");},
    dollarLevel:g=>{sync(g);return ask("dollarLevel");},
    registerMix:g=>{sync(g);return g.registerMix??ask("registerMix");},
    inheritedShare:()=>ask("inheritedShare"),
    buildRegister:(_parcels,seed,mix)=>ask("buildRegister","",seed,mix),

    /** what the opening's deal read and dealt: { target, seats, party, builders0 } */
    openingDeal:(seed,cash,setup,where)=>ask("openingDeal","",seed,cash??2_500_000,setup??null,where??null),
    initRivals:g=>{does(g,"initRivals");return g.rivals;},
    sourceOf:r=>ask("sourceOf","",r),
    rivalCapitalMult:c=>ask("rivalCapitalMult","",c??null),
    normalizeSetup:p=>ask("normalizeSetup","",p??{}),
    simulateHistory:g=>{does(g,"simulateHistory");},

    stopRule:(g,_parcels,seen)=>{
      sync(g);const rule=ask("stopRule","",seen?[...seen]:null);
      return cur=>{sync(cur);return ask("stopAt","",rule)[0]??undefined;};
    },
    /** a Year or Skip click (src/state/nativeMonth.ts nativeSpan): up to `cap` months on the one held state, stopping where the clock stops */
    advanceUntilAttention(g,parcels,bbls,adjacency,cap,seen){
      if(g.gameOver||cap<=0) return {s:g,months:0,reason:null};
      E.reloadTown(parcels,adjacency);sync(g);
      const rule=ask("stopRule","",seen?.filter(k=>k!=="over")??null), cuts=g.cutOrder?.length??0;
      for(let i=1;i<=cap;i++){
        month("{}");
        const stop=ask("stopAt","",rule)[0];
        if(!stop&&i<cap) continue;
        const s=landed(cuts,parcels,bbls);
        return stop&&!(stop.key==="over"&&seen?.includes("over"))?{s,months:i,reason:stop.label,key:stop.key,critical:stop.critical}:{s,months:i,reason:null};
      }
    },

    envelopeRealisation:(g,rec)=>{sync(g);return ask("envelopeRealisation","",rec);},
    landCarryFactor:(g,months)=>{sync(g);return ask("landCarryFactor","",months);},
    cityInfillCap:(g,rec)=>{sync(g);return ask("cityInfillCap","",rec);},
    forwardVacancy:(g,k,extraSf=0,monthsAhead=18)=>{sync(g);return ask("forwardVacancy",k,extraSf,monthsAhead);},
    devPencils:(g,k="office")=>{sync(g);return ask("devPencils",k);},
    landPrintScatter:g=>{sync(g);return ask("landPrintScatter");},
    /** lot sales, in order: [{ bbl, price, w }] */
    printLandTrades:(g,sales)=>{does(g,"printLandTrades","",sales.map(x=>[x.bbl,x.price,x.w]));},
    tickLandRead:g=>{does(g,"tickLandRead");},

    /** the town's blocks as demand reads them: a Map by id of { id, cx, cy, baseD, bbls } */
    demandModel:(g,parcels,adjacency)=>{E.loadTown(parcels,adjacency);sync(g);return {blocks:new Map(ask("demandBlocks").map(b=>[b.id,b]))};},

    stackForUse:(rec,use)=>ask("stackForUse",use,rec)[0]??undefined,
    typicalSuiteSf:(rec,use)=>ask("typicalSuiteSf",use,rec),
    matchBlock:(rec,h,use,want)=>ask("matchBlock",use,rec,h,want)[0],
    blockIdentity:(rec,h)=>ask("blockIdentity","",rec,h),
  };
};
