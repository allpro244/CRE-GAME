// Engine functions the page never calls, answered for tests by test/qa/town.rs: the opening, the town's lots and floors.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
import {once} from "./shared.mjs";

export default (E,{read,sync,step})=>{
  const table=once(()=>{
    const t=read("ownerTables"), open=name=>x=>({[name]:x??Infinity});   // the last band has no top
    return {...t,CBECS_4B:t.CBECS_4B.map(open("maxSf")),KSV9:t.KSV9.map(open("maxV"))};
  }), coverage=once(()=>read("maxCoverage"));
  // the held state after months run in place, and the lots cut meanwhile put into the caller's table
  const landed=(cuts,parcels,bbls)=>{
    const s=E.restoreCheckpoint(E.rs.state_held());
    if((s.cutOrder?.length??0)!==cuts) E.adoptCuts(parcels,bbls);
    return s;
  };
  const month=ctx=>{const r=E.rs.month_run_held(ctx,0);if(r.startsWith("error")||JSON.parse(r).at!==null) throw Error("month_run_held: "+r.slice(0,300));};
  // a page read of the state as Rust holds it, without handing it over
  const held=(name,...a)=>{const r=E.rs.iface_call(name,JSON.stringify(a),true);if(r.startsWith("error")) throw Error(`${name}: ${r.slice(0,200)}`);return JSON.parse(r.split("\u0001")[1]??"null");};
  return {
    // the engine's tables of who owns a town
    get FIRM_KINDS(){return table().FIRM_KINDS;},
    get HOLDER_KINDS(){return table().HOLDER_KINDS;},
    get PARTIES(){return table().PARTIES;},
    get CBP_TIERS(){return table().CBP_TIERS;},
    get CBECS_4B(){return table().CBECS_4B;},
    get KSV9(){return table().KSV9;},
    get CLASS_OCC(){return table().CLASS_OCC;},
    get NP(){return table().NP;},
    /** the most of a lot each class may cover */
    get MAX_COVERAGE(){return coverage();},

    /** `n` Month clicks on the one held state, a lost game bailed out ($6M) and played on; `each` sees every month:
     * { month, over, jobs, officeVac, lines, news } */
    playMonths(g,parcels,bbls,adjacency,n,each){
      E.loadTown(parcels,adjacency);
      for(let left=n;left>0;){
        if(g.gameOver) g={...g,gameOver:null,cash:6e6};
        sync(g);
        const cuts=g.cutOrder?.length??0;
        for(let over=false;left>0&&!over;left--){month('{"prologue":true}');const now=read("look");each?.(now);over=now.over;}
        g=landed(cuts,parcels,bbls);
      }
      return g;
    },
    cbpRate:pop=>read("cbpRate","",pop),
    cbpFirms:(pop,builders)=>read("cbpFirms","",pop,builders),
    empShare:pop=>read("empShare","",pop),
    syndicatorShare:()=>table().SYNDICATOR_SHARE,
    cbecsBand:sf=>read("cbecsBand","",sf),
    shareOf:(d,emp)=>read("shareOf",d.k,d.sf,d.v12,emp),
    townTarget:(deeds,pop,dollar)=>read("townTarget","",deeds,pop,dollar),
    /** `n` seats by largest remainder over the weights, by name */
    apportion:(n,w)=>{const keys=Object.keys(w), got=read("apportion","",n,keys.map(k=>w[k]));return Object.fromEntries(keys.map((k,i)=>[k,got[i]]));},
    foldShares:(s,seats)=>read("foldShares","",[s],seats)[0],
    /** every row's shares folded onto the seats, in the rows' order */
    foldAll:(rows,seats)=>read("foldShares","",rows.map(r=>r.s),seats),
    dealDeeds:(rows,seats)=>read("dealDeeds","",rows,seats),
    openingBuilders:g=>{sync(g);return read("openingBuilders");},
    dollarLevel:g=>{sync(g);return read("dollarLevel");},
    registerMix:g=>{sync(g);return g.registerMix??read("registerMix");},
    inheritedShare:()=>read("inheritedShare"),
    buildRegister:(_parcels,seed,mix)=>read("buildRegister","",seed,mix),

    /** what the opening's deal read and dealt: { target, seats, party, builders0 } */
    openingDeal:(seed,cash,setup,where)=>read("openingDeal","",seed,cash??2_500_000,setup??null,where??null),
    initRivals:g=>{step(g,"initRivals");return g.rivals;},
    rivalCapitalMult:c=>read("rivalCapitalMult","",c??null),
    normalizeSetup:p=>read("normalizeSetup","",p??{}),
    simulateHistory:g=>{step(g,"simulateHistory");},

    /** the clock's rule from `g`, less the alerts already seen: what stops it on a later state, or undefined */
    stopRule:(g,parcels,seen)=>{const rule=E.stopRuleData(g,parcels,seen);return cur=>E.stopAt(rule,cur,parcels);},
    /** a Year or Skip click (src/state/nativeMonth.ts nativeSpan): up to `cap` months on the one held state, stopping where the clock stops */
    advanceUntilAttention(g,parcels,bbls,adjacency,cap,seen){
      if(g.gameOver||cap<=0) return {s:g,months:0,reason:null};
      E.reloadTown(parcels,adjacency);
      const rule=E.stopRuleData(g,parcels,seen?.filter(k=>k!=="over")), cuts=g.cutOrder?.length??0;
      sync(g);
      for(let i=1;i<=cap;i++){
        month("{}");
        const stop=held("stopAt",rule);
        if(!stop&&i<cap) continue;
        const s=landed(cuts,parcels,bbls);
        if(s.month!==g.month+i) throw Error(`${i} months played from ${g.month} end on ${s.month}`);
        return stop&&!(stop.key==="over"&&seen?.includes("over"))?{s,months:i,reason:stop.label,key:stop.key,critical:stop.critical}:{s,months:i,reason:null};
      }
    },

    envelopeRealisation:(g,rec)=>{sync(g);return read("envelopeRealisation","",rec);},
    /** the Build desk's plan for a lot as the land's builder has it, or null (`landCarry`: the carry on a dollar of land) */
    landPlan:(g,bbl,use,floors,coverage)=>{sync(g);return read("landPlan",bbl,use,floors,coverage);},
    cityInfillCap:(g,rec)=>{sync(g);return read("cityInfillCap","",rec);},
    devPencils:(g,k="office")=>{sync(g);return read("devPencils",k);},
    landPrintScatter:g=>{sync(g);return read("landPrintScatter");},
    /** lot sales, in order: [{ bbl, price, w }] */
    printLandTrades:(g,sales)=>{step(g,"printLandTrades","",sales.map(x=>[x.bbl,x.price,x.w]));},
    tickLandRead:g=>{step(g,"tickLandRead");},

    /** the town's blocks as demand reads them: `blocks` by id, {id, cx, cy, baseD, bbls, neighbours: [{id, w}]}, and `ofBbl`,
     * each lot's block */
    demandModel:parcels=>{E.loadTown(parcels);const [of,blocks]=read("demandModel");return {ofBbl:new Map(of),blocks:new Map(blocks.map(b=>[b.id,b]))};},

    stackForUse:(rec,use)=>read("stackForUse",use,rec)[0]??undefined,
    typicalSuiteSf:(rec,use)=>read("typicalSuiteSf",use,rec),
    matchBlock:(rec,h,use,want)=>read("matchBlock",use,rec,h,want)[0],
    blockIdentity:(rec,h)=>read("blockIdentity","",rec,h),
  };
};
