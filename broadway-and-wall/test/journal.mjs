// Keep operation boundaries explicit. An action's journal must not be attached
// to the following month. Save the raw posting identity for defect tests.
const WRITTEN={lineBal:"line"};   // the engine's field name -> the audit's
export function observe(E,id,fn) {
  E.rs.journal_begin();
  let value, rows;
  try { value=fn(); } finally { rows=JSON.parse(E.rs.journal_finish()); }
  const legs=rows.map(([a,f,cat,cp,d,bbl,line,close],seq)=>{
    if(!a || !f || !cat || !cp || !Number.isFinite(d)) throw Error("invalid journal "+id);
    return {a,f,cat,cp,d,bbl,line,seq,tx:close==null?undefined:id+"#"+close,id:id+"/"+seq};
  });
  // each write came after the first `at` legs of the operation
  const writes=JSON.parse(E.rs.journal_writes()).map(([a,f,d,site,at])=>({id:`${a}|${WRITTEN[f]??f}`,d,site,seq:at-0.5}));
  return {value,legs,writes};
}
/** The engine's actions, each leaving nothing in the journal when it is refused (journal.rs journal_undo). */
export function refusalsLeaveNothing(E,names) {
  for(const name of names) {
    const act=E[name];
    if(typeof act!=="function") throw Error("no action "+name);
    E[name]=(...args)=>{
      const at=E.rs.journal_mark(), r=act.apply(E,args);
      if(r?.err) E.rs.journal_undo(at[0],at[1]);
      return r;
    };
  }
}
export function distributionChecks(legs) {
  const byOperation=new Map();
  for(const l of legs){
    if(l.cat!=="dist" || !((l.a==="fund" && l.cp==="player")||(l.a==="player" && l.cp==="fund"))) continue;
    const key=l.id.slice(0,l.id.lastIndexOf("/"));
    const row=byOperation.get(key)??[[],[]];
    row[l.a==="fund"?0:1].push(l.d);
    byOperation.set(key,row);
  }
  for(const [id,[paid,received]] of byOperation){
    if(!paid.length||paid.length!==received.length||paid.some((d,i)=>d>=0||received[i]!==-d))
      throw Error("GP distribution mismatch "+id);
  }
  return byOperation.size;
}

// Retain monthly netting as a second check. Two wrong payments can cancel
// each other there. Require independent receipts for each on-book closing.
export function checkClosings(legs) {
  const deals=new Map(), violations=[];
  for(const l of legs) {
    if(l.tx==null) continue;
    if(!deals.has(l.tx)) deals.set(l.tx,[]);
    deals.get(l.tx).push(l);
  }
  let matched=0, external=0;
  for(const [tx,rows] of deals) {
    const purchases=rows.filter(l=>l.cat==="purchase");
    const sales=rows.filter(l=>l.cat==="sale");
    const [p]=purchases,[s]=sales;
    const issue=why=>violations.push({tx,bbl:rows[0].bbl,why});
    if(purchases.length!==1 || p.f!=="cash" || !(p.d<0) || !p.bbl) {
      issue("invalid or missing buyer debit"); continue;
    }
    if(!sales.length && p.cp.startsWith("x:")) {external++;continue;}
    if(sales.length!==1 || s.f!=="cash" || !(s.d>0)) issue("missing or duplicate seller receipt");
    else if(p.bbl!==s.bbl || p.a!==s.cp || p.cp!==s.a || p.a===s.a) issue("closing counterparty or property mismatch");
    else if(!Number.isFinite(s.d+p.d) || Math.abs(s.d+p.d)>=0.005) issue("closing amount mismatch");
    else matched++;
  }
  return {matched,external,violations};
}
