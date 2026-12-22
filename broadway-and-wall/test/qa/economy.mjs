// Engine functions the page never calls, answered for tests by test/qa/economy.rs: jobs, households and what the player is told.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
import {replacer} from "../rs-engine.mjs";

export default (E,{read,sync,step})=>{
  // the engine's tables, by the names the tests read them under (read once, on the first game)
  const table=(name,pick)=>{let v;return {configurable:true,get:()=>v??=pick(read(name))};};
  const capital=table("capitalTable",x=>x);
  Object.defineProperties(E,{
    INDUSTRY_IDS:table("industryTable",t=>t.ids),
    INDUSTRIES:table("industryTable",t=>Object.fromEntries(t.ids.map((id,i)=>[id,{sfPerWorker:t.sfPerWorker[i]}]))),
    /** the most of a lot each class may cover */
    MAX_COVERAGE:table("coverageTable",x=>x),
  });
  const ledger=L=>read("ledgerTotals","",JSON.parse(JSON.stringify(L,replacer)));
  const reads=name=>g=>{sync(g);return read(name);};
  return {
    /** a kind of money's leverage range and planned hold in years (null: no planned exit) */
    capitalRow:c=>{const t=capital.get();return {ltv:t.ltv[c],hold:t.hold[c].length?t.hold[c]:null};},
    streamDraws:(g,stream,from,n)=>{sync(g);return read("streamDraws",stream,from,n);},
    ledgerSum:L=>ledger(L)[0],
    ledgerGross:L=>ledger(L)[1],
    registerLabour:reads("registerLabour"),
    householdMoney:reads("householdMoney"),
    islandRenterHouseholds:reads("letFlats"),
    demandModel:()=>{const m=read("demandBlocks");return {ofBbl:new Map(m.ofBbl),blocks:new Map(m.blocks.map(([id,near])=>[id,{neighbours:near.map(([o,w])=>({id:o,w}))}]))};},
    /** the phases and news the cycle's dating alone writes over `path`, a list of [month, jobs] */
    datePayrolls:(g,path)=>{sync(g);return read("datePayrolls","",path);},
    conveyedGrade:(g,_rec,bbl)=>{sync(g);return read("conveyedGrade",bbl);},
    tickFirms:g=>{step(g,"tickFirms");},
    tickEconomy:g=>{step(g,"tickEconomy");},
    tickHouseholdRegister:g=>{step(g,"tickHouseholdRegister");},
    /** a save's firm columns, cut to the rows in use, back at the ledger's length */
    reviveEconomy:g=>{step(g,"regrowEconomy");},
    /** writes why the street tenant's books stand where they do; the event's id */
    whyTenantBooks:(g,t)=>step(g,"whyTenantBooks",String(t.fid)),
  };
};
