// Engine functions the page never calls, answered for tests by test/qa/economy.rs: jobs, households and what the player is told.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
import {once} from "./shared.mjs";

export default (E,{read,sync,step})=>{
  const industry=once(()=>{const t=read("industryTable");return {ids:t.ids,by:Object.fromEntries(t.ids.map((id,i)=>[id,{sfPerWorker:t.sfPerWorker[i]}]))};});
  const ledger=L=>read("ledgerTotals","",L);
  const reads=name=>g=>{sync(g);return read(name);};
  return {
    get INDUSTRY_IDS(){return industry().ids;},
    get INDUSTRIES(){return industry().by;},
    streamDraws:(g,stream,from,n)=>{sync(g);return read("streamDraws",stream,from,n);},
    ledgerSum:L=>ledger(L)[0],
    ledgerGross:L=>ledger(L)[1],
    registerLabour:reads("registerLabour"),
    householdMoney:reads("householdMoney"),
    islandRenterHouseholds:reads("letFlats"),
    /** the phases and news the cycle's dating alone writes over `path`, a list of [month, jobs] */
    datePayrolls:(g,path)=>{sync(g);return read("datePayrolls","",path);},
    tickFirms:g=>{step(g,"tickFirms");},
    tickEconomy:g=>{step(g,"tickEconomy");},
    tickHouseholdRegister:g=>{step(g,"tickHouseholdRegister");},
    /** a save's firm columns, cut to the rows in use, back at the ledger's length */
    reviveEconomy:g=>{step(g,"regrowEconomy");},
    /** writes why the street tenant's books stand where they do; the event's id */
    whyTenantBooks:(g,t)=>step(g,"whyTenantBooks",String(t.fid)),
  };
};
