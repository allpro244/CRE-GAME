// Engine functions the page never calls, answered for tests by test/qa/credit.rs: credit lines, pools of loans, private and mezzanine debt.
// `read(name,key,...args)` asks about the held state (call sync(g) first); `step(g,name,key,...args)` runs one engine step on `g` in place.
import {parsed} from "../rs-engine.mjs";

export default (E,{read,sync,step})=>{
  const on=(g,name,...a)=>{sync(g);return read(name,"",...a);}, does=(g,name,...a)=>step(g,name,"",...a);
  /** a month played by test/qa/credit.rs with something read on the way; `g` is untouched, as in advanceMonth */
  function month(g,name,parcels,bbls,adjacency=null){
    if(g.gameOver) throw Error("the game is over: no month to play");
    E.loadTown(parcels,adjacency);
    sync(g);
    const [s,seen]=parsed(E.rs.qa_step("credit."+name,"","[]"));
    if(s.month!==g.month+1) throw Error(`month ${g.month} -> ${s.month}`);
    // a lot cut this month joins the caller's town, as in advanceMonth
    if((s.cutOrder?.length??0)!==(g.cutOrder?.length??0)) E.adoptCuts(parcels,bbls);
    return {s,seen};
  }
  return {
    monthlyDebtService:g=>on(g,"monthlyDebtService"),
    parkedOnLine:g=>on(g,"parkedOnLine"),
    sweepLocIdleCash:(g,announce=false)=>does(g,"sweepLocIdleCash",announce),
    creditBookFace:g=>on(g,"creditBookFace"),
    stackPayoff(h,month,econ){
      const [seniorBal,seniorPenalty,mezzBal,mezzPenalty,balance,penalty]=read("stackPayoff","",h,month,econ);
      return {seniorBal,seniorPenalty,mezzBal,mezzPenalty,balance,penalty,due:balance+penalty};
    },
    /** null for a firm whose mandate does not lend */
    rivalLendRatePct:(g,r)=>on(g,"rivalLendRatePct",r)[0],
    clearPrivateOrigination:(g,note)=>{does(g,"clearPrivateOrigination",note);},
    /** `cf`: [month, dollars, month, dollars, ...]; null where the flows have no single rate */
    deedIrr:cf=>read("deedIrr","",cf)[0],
    settleLeasingPayables:g=>{does(g,"settleLeasingPayables");},
    /** advanceMonth, and what the ledger had to book that no loan accounted for: `n` firms, `abs` dollars */
    monthDrift(g,parcels,bbls,adjacency){const {s,seen:[n,abs]}=month(g,"monthDrift",parcels,bbls,adjacency);return {s,n,abs};},
    /** the books and the deed ledgers as they stand: {books, owed, ledgers, exits} */
    deedMark:g=>on(g,"deedMark"),
    /** advanceMonth, with `first` the mark it opened on and a row [entry of the month, mark after it, [bbl, dollars the entry
     * put on a deed it closed]] for each entry that moved the mark */
    deedMonth(g,parcels,bbls,adjacency){const {s,seen:[first,rows]}=month(g,"deedMonth",parcels,bbls,adjacency);return {s,first,rows};},
  };
};
