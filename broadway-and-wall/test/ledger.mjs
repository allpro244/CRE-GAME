// Balances and flows must come from different records. Never convert a cash
// delta into a transaction just to close the books.
export function ledgerTotal(L) {
  const {cash,n}=L.slot;
  if(!Number.isSafeInteger(n)||n<0||n>cash.length) throw Error("invalid ledger slot count");
  let sum=0,gross=0;
  function add(x) {
    if(!Number.isFinite(x)) throw Error("non-finite ledger balance");
    sum+=x; gross+=Math.abs(x);
  }
  for(const x of Object.values(L.bal)) add(x);
  for(let i=0;i<n;i++) add(cash[i]);
  return {sum,gross};
}
export function residual(start,end,booked) {
  if(![start,end,booked].every(Number.isFinite)) throw Error("non-finite account");
  return end-start-booked;
}
export function fundEntries(prev,g){
  const entries=[];
  if(g.fund?.flows) for(const [cat,amount] of Object.entries(g.fund.flows)){
    const d=amount-(prev.fund?.flows?.[cat]??0);
    if(d) entries.push({a:"fund",f:"cash",cat,d,cp:"x:unrecorded-fund-counterparty"});
  }
  return entries;
}

// Report any unexplained movement that rounds to a cent. Test the
// cumulative residual too so repeated sub-cent drift cannot disappear.
export function cashBreak(dollars) {
  return !Number.isFinite(dollars) || Math.round(Math.abs(dollars)*100)!==0;
}
