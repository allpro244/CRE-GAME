// Audit immutable observations. Keep collecting after a broken month so the
// reproduction file still contains the complete trajectory.
export function audit(g, prev, parcels) {
  const errors = [];
  const bad = (reason,id="") => errors.push(reason+" "+id);
  if (prev && g.month !== prev.month+1) bad("clock",prev.month);
  if (!Number.isFinite(g.cash)) bad("player cash");
  const title = new Map(), debt = new Map(), sites = new Set();
  function claim(b,owner) {
    if (title.has(b)) bad("duplicate title",b);
    title.set(b,owner);
    if (!parcels[b] && !g.built?.[b]) bad("missing parcel",b);
  }
  function owe(id,x,b) {
    if (!Number.isFinite(x)||x<0) bad("invalid debt",b);
    debt.set(id,(debt.get(id)??0)+x);
  }
  for (const [b,h] of Object.entries(g.holdings)) {
    claim(b,"player");
    if (h.bbl!==b) bad("holding id",b);
    if (h.occ!=null && !(h.occ>=0 && h.occ<=1)) bad("occupancy",b);
    if (h.loan) owe("player",h.loan.balance,b);
    for (const k of ["apprV","assessed","costBasis"]) if (k in h && !(Number.isFinite(h[k]) && h[k]>=0)) bad("valuation "+k,b);
  }
  for (const [b,x] of Object.entries(g.streetLoans??{})) {
    if(!x.holderId || !Number.isFinite(x.balance) || x.balance<0) bad("owner loan",b);
    if(g.cityLoans?.[b] || g.holdings[b]?.loan) bad("overlapping mortgages",b);
  }
  for (const r of g.rivals) {
    if (!Number.isFinite(r.cash)) bad("rival cash",r.id);
    for (const b of r.bbls) claim(b,r.id);
    for(const [b,m] of Object.entries(r.marks??{})) if(!Number.isFinite(m.v)||m.v<0) bad("rival valuation",b);
  }
  for (const [b,l] of Object.entries(g.cityLoans??{})) {
    if (l.bbl!==b || title.get(b)!==l.obligorId) bad("mortgage owner",b);
    owe(l.obligorId,l.balance,b);
  }
  for (const j of g.cityJobs??[]) {
    const b=j.bbl;
    if (sites.has(b)) bad("duplicate project",b);
    sites.add(b);
    if (!(j.sf>0 && Number.isFinite(j.sf))) bad("project area",b);
    if(j.firmId && !j.orphaned && !j.groundLease && !title.has(b)) bad("missing sponsor deed",b);
    if (j.firmId && title.has(b) && !j.groundLease && title.get(b)!==j.firmId) bad("construction sponsor",b);
    if (j.orphaned && g.listings?.some(l=>l.bbl===b && l.receiverFor && !l.halfBuilt)) bad("missing receiver frame",b);
    if (!j.orphaned && j.deliverM<g.month && prev?.cityJobs?.some(x=>x.bbl===b && x.deliverM===j.deliverM)) bad("past due project",b);
    owe(j.firmId,j.debt??0,b);
  }
  for (const r of g.rivals) if (r.failedM==null && r.debt!==Math.round((debt.get(r.id)??0)+(r.lineBal??0))) bad("debt reconciliation",r.id);
  // cityBuilt is a log: one entry a building delivered. A lot torn down and built again is on it twice, honestly, so a
  // repeat is a fault only within one month, or where no project stood on the lot the month before.
  const built = new Set(), all = g.cityBuilt??[], old = prev?.cityBuilt?.length ?? 0;
  for (const [i,b] of all.entries()) {
    if (i>=old && (all.indexOf(b,old)<i || (built.has(b) && !prev?.cityJobs?.some(x=>x.bbl===b)))) bad("duplicate building",b);
    built.add(b);
    if (!g.built?.[b] && !parcels[b]) bad("missing building",b);
  }
  for (const [b,r] of Object.entries(g.built??{})) {
    if (!(r.bldgArea>=0 && Number.isFinite(r.bldgArea))) bad("building area",b);
  }
  for (const l of g.lenders??[]) {
    if (![l.capital,l.book,l.netIncomeYr].every(Number.isFinite) || l.book<0) bad("bank balance",l.name);
    if(l.namedOnly && l.failedM==null && l.book!==l.namedBook) bad("named loan book",l.name);
    if(l.dep && ![l.dep.total,l.dep.liquid??0,l.dep.wholesale??0].every(x=>Number.isFinite(x)&&x>=0)) bad("bank funding",l.name);
    const old=prev?.lenders?.find(x=>x.name===l.name);
    const closing=g.month%12===0;
    const income=closing ? l.incPrevYr : l.incYr;
    if (old?.incYr && l.failedM==null && old.failedM==null) {
      if(!income){ bad("missing bank statement",l.name); continue; }
      const delta=k=>income[k]-old.incYr[k];
      // Cross-check the income statement even if both interest and net
      // income were inflated. lenders.rs publishes the annual performing
      // yield to four decimal places and rounds defaults and interest to $1.
      if(l.namedOnly && l.book>0){
        const base=Math.max(0,l.book-l.namedDefault);
        const annual=l.bookYield;
        const expected=base*annual/1200;
        const rounding=0.5+((base+0.5)*0.00005+Math.abs(annual)*0.5)/1200;
        if(!Number.isFinite(expected)||!(Math.abs(delta("interest")-expected)<=rounding))
          bad("bank coupon",l.name);
      }
      const net=delta("interest")-delta("funding")-delta("losses")-((income.others??0)-(old.incYr.others??0))-delta("opex")-delta("tax");
      // Six independently rounded whole-dollar income lines in lenders.rs.
      if (!(Math.abs(net-((closing ? income.netIncome : l.netIncomeYr)-old.netIncomeYr))<=6*0.5)) bad("bank income",l.name);
    }
  }
  if (g.fund?.flows && !(Math.abs(Object.values(g.fund.flows).reduce((a,b)=>a+b,0)-g.fund.cash)<=1)) bad("fund cash");
  return errors;
}

export function coverage(c) {
  for (const key of ["months","loans","projects","trades","rivals","banks"])
    if (!(c[key]>0)) throw Error("unexercised "+key);
}
