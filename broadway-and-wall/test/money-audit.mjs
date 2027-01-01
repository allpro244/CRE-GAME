// THE MONEY AUDIT — every dollar in the city came from somewhere, not just yours.
//
//   node test/money-audit.mjs                 two seeds, ten years
//   SEEDS=11 HZ=36 node test/money-audit.mjs  a quick pass
//   VERBOSE=1 ...                             every unexplained month, not the first few
//
// `conserve` reconciles the PLAYER's cash every month. This does it for everybody else: the firms (their cash, their
// partners' undrawn commitments, their line), the banks and the builders (their capital), the private owners, the
// contractors, City Hall and the fund. The QA build posts a LEG at each place the engine moves one of those balances
// (tools/qa-observer.mjs, tools/qa-postings.mjs: whose, which one, what for, who was on the other side, how much), from
// the terms of the deal and never from the change in the balance. Each month, for every one of them:
//
//   1. RECONCILE. The change in the balance is the sum of its legs. The build also records every assignment to a tracked
//      balance with its line in the Rust source, so a residual names the line that caused it.
//   2. NET. What one of them pays another is what the other receives, and each closing matches its own payment.
//   3. LOANS. What a borrower draws is what it owes: its principal legs are the change in the loans on the record.
//
// It prints where money entered the city and where it left (legs whose other side is "x:"). A new line of Rust that moves
// one of these balances fails here until its leg is posted beside it.
import {openSync,writeSync,closeSync} from "node:fs";
import {makeConserveBot} from "./conserve-bot.mjs";
import {qaEngine} from "./qa-engine.mjs";
import {observe,distributionChecks,checkClosings,refusalsLeaveNothing} from "./journal.mjs";
import {loadCity} from "./city.mjs";
import {ledgerTotal,residual,fundEntries} from "./ledger.mjs";
import {audit} from "./month-audit.mjs";
const E=await qaEngine();
refusalsLeaveNothing(E,["refinance","executePurchase","startDevelopment"]);
const errors=new Map();
const missingCP=new Map();
const exportFile=process.env.JOURNAL_OUT?openSync(process.env.JOURNAL_OUT,"wx"):null;
let postedActions=0, dropped=0;
const uncovered=new Map();
const count=id=>uncovered.set(id,(uncovered.get(id)??0)+1);

const { parcels: P0, adjacency, bbls:B0 } = loadCity(0, E.normalizeParcels);
const SEEDS = (process.env.SEEDS ?? "11,22").split(",").map(Number);
const HZ = Number(process.env.HZ ?? 120);
if (![HZ,...SEEDS].every(x=>Number.isSafeInteger(x) && x>0) || new Set(SEEDS).size!==SEEDS.length || SEEDS.some(x=>x>0xffffffff)) throw Error("invalid test sample");
const VERBOSE = !!process.env.VERBOSE;
const DROP_LEG = process.env.DROP_LEG ?? null;
// A dollar is a dollar: the tolerance is the engine's own rounding at the edge
// of a cent (Math.round on a balance), never room for a leak to hide in.
const TOL = 0.005; // half-cent threshold
const M = (n) => `${n < 0 ? "-" : ""}$${(Math.abs(n) / 1e6).toFixed(3)}M`;
const K = (n) => `${n < 0 ? "-" : ""}$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;

// ------------------------------------------------------------------ accounts
// Every balance the audit tracks: [owner key, object, property, leg field].
// The owner key and field match the Rust observer.
function accounts(s) {
  const out = [];
  for (const r of s.rivals ?? []) {
    const k = `rival:${r.id}`;
    out.push([k, r, "cash", "cash"], [k, r, "uncalled", "uncalled"], [k, r, "lineBal", "line"]);
  }
  for (const l of s.lenders ?? []) out.push([`bank:${l.name}`, l, "capital", "capital"]);
  for (const b of s.builders ?? []) out.push([`builder:${b.id}`, b, "capital", "capital"]);
  for (const f of s.econ?.gcs?.firms ?? []) out.push([`gc:${f.id}`, f, "cash", "cash"]);
  if (s.econ?.gov) out.push(["city", s.econ.gov, "cash", "cash"]);
  if (s.fund) out.push(["fund", s.fund, "cash", "cash"], ["fund", s.fund, "uncalled", "uncalled"]);
  return out;
}
// The private owners' cash is a map, written by key (streetLoans.ts).
function holderBalances(s) {
  const out = new Map();
  for (const [id, v] of Object.entries(s.holderCash ?? {})) out.set(`holder:${id}|cash`, v ?? 0);
  // what an owner has put by for its next building is its own money too: one balance (privatebuyers.rs)
  for (const [id, v] of Object.entries(s.holderSaved ?? {})) { const k = `holder:${id}|cash`; out.set(k, (out.get(k) ?? 0) + (v?.usd ?? 0)); }
  return out;
}
const classOf = (key) => key.split(":")[0];
// WHAT EACH BORROWER OWES ON THE RECORD — the loans themselves, not a cached
// total: a firm's mortgages (s.cityLoans), its line and its construction
// balances (rivalDebt.ts syncDebt's sum, read from the rows).
function debts(s) {
  const m = new Map(), rows = new Map();
  const add = (k, v) => m.set(k, (m.get(k) ?? 0) + (v ?? 0));
  for (const r of s.rivals ?? []) add(`rival:${r.id}|debt`, r.lineBal ?? 0);
  for (const x of Object.values(s.cityLoans ?? {})) { add(`rival:${x.obligorId}|debt`, x.balance); rows.set(`rival:${x.obligorId}|debt`, (rows.get(`rival:${x.obligorId}|debt`) ?? 0) + 1); }
  for (const j of s.cityJobs ?? []) if (j.firmId) add(`rival:${j.firmId}|debt`, j.debt ?? 0);
  // the private owners' mortgages (streetLoans.ts), each owed in full by its holder
  for (const x of Object.values(s.streetLoans ?? {})) { const k = `holder:${x.holderId}|debt`; add(k, x.balance); rows.set(k, (rows.get(k) ?? 0) + 1); }
  return { m, rows };
}
// Cash legs that are loan principal: they move what the borrower owes by the same amount.
const PRINCIPAL = new Set(["draw", "repay", "amort", "notePayoff", "notePaydown"]);
function snapshot(s) {
  const m = new Map();
  for (const [k, o, p, f] of accounts(s)) {
    const id = `${k}|${f}`;
    m.set(id, (m.get(id) ?? 0) + (o[p] ?? 0));
  }
  for (const [id, v] of holderBalances(s)) m.set(id, v);
  return m;
}

// ------------------------------------------------------------------ the run
const unexplained = [];             // {seed, m, id, resid, suspects}
const bySite = new Map();           // site -> {n, abs, agents:Set}
const netBreaks = [];
let pairsChecked=0, matchedClosings=0,externalClosings=0;
const badClosings=[];
const loanBreaks = [];
// THE ESTATE (rivals.ts settleEstate): a failed firm's receiver proceeds go
// to its creditors before anybody else. A failed firm that ends a month with
// money in its account while a creditor is still owed — its line, or a desk's
// loss charged when it failed — is holding the creditors' money; and a loss
// the desks charge off when a firm fails that stays on the firm's loan record
// at par is charged again when the receiver's sale falls short of the loan
// (rivalDebt.settleSale) or repaid as if never lost. Each fails the run.
const estateBreaks = [];             // {seed, m, id, why}
const estateFlow = new Map();        // "cat cp" -> $ over the run: what estates paid out
let monthsAudited = 0, legsSeen = 0, writesSeen = 0, balancesChecked = 0, debtChecked = 0;
const flowsByClass = new Map();     // class -> year -> "in|out cat cpClass" -> $
const ecoFlow = new Map();          // year -> "from>to:what" -> $ (economy ledger, city line only)
let ecoWorst = 0, ecoMonths = 0;
const coverage = new Map();         // class|field -> legs seen
// TWO ANSWERS TO ONE QUESTION, measured (reported, not failed): what the banks
// book as interest against what the borrowers the audit tracks paid them, and
// the deposits the banks carry against the cash the city's agents hold.
const interestBooked = new Map(), interestPaid = new Map();   // year -> $
const depositsVsCash = [];          // {seed, yr, deposits, cash}
const dormant = [];                 // {seed, what, n, cash}: money left on agents that no longer exist
const noncash = new Map();          // "class cat" -> {n, d}: debt that moved with no cash
// THE PRIVATE OWNERS' CLOSINGS (streetLoans.ts ownerSells / ownerCloses):
// "holder <cat> <other side>" -> $ over the run, and the flows the closure
// forbids — a buyer paying an owner off the books, money from nobody.
const owners = new Map();
const forbidden = [];               // {seed, m, a, cat, cp, d}
// "x:owner": a price paid to a private owner the register has no account for;
// "x:unrecorded...": an owner settled for a deed that left the register by a
// road with no closing, from nobody (a firm's groundbreak took 52 such sites in
// seed 11's first four years before claimJob paid the owner at the closing);
// "retiredUnpaid": an owner's note deleted with no closing to pay it.
// "exit": an owner's account closed with money still in it. What a sale leaves it is its own (holderSaved) and is there to
// buy the next building with; a part of it used to go at the quarter after an owner's last sale. (A dollar of rounding may.)
const FORBID = new Set(["x:none", "x:owner"]);
const forbidden_ = (l) => FORBID.has(l.cp) || l.cp.startsWith("x:unrecorded") || (classOf(l.a) === "holder" && (l.cat === "retiredUnpaid" || (l.cat === "exit" && Math.abs(l.d) > 1)));

const addFlow = (cls, yr, key, d) => {
  let y = flowsByClass.get(cls); if (!y) flowsByClass.set(cls, (y = new Map()));
  let t = y.get(yr); if (!t) y.set(yr, (t = new Map()));
  t.set(key, (t.get(key) ?? 0) + d);
};

// 1. RECONCILE every balance against its legs, over a month or over one step of the player's actions.
function reconcile(seed,m,when,before,after,legs,writes) {
  const yr = Math.floor(m / 12) + 1;
  const legSum = new Map();
  for (const l of legs) {
    const id = `${l.a}|${l.f}`;
    legSum.set(id, (legSum.get(id) ?? 0) + l.d);
    coverage.set(`${classOf(l.a)}|${l.f}`, (coverage.get(`${classOf(l.a)}|${l.f}`) ?? 0) + 1);
    // sources and uses: every leg, by class, year, direction, category and the other side's class
    if (l.f === "debt") { const k = `${classOf(l.a)} ${l.cat}`; const e = noncash.get(k) ?? { n: 0, d: 0 }; e.n++; e.d += l.d; noncash.set(k, e); }
    if (l.f === "cash" || l.f === "capital") addFlow(classOf(l.a), yr, `${l.d >= 0 ? "in " : "out"} ${l.cat} ${l.cp.startsWith("x:") ? l.cp : classOf(l.cp)}`, l.d);
    if (classOf(l.a) === "holder" || l.cp === "x:owner") { const k = `${classOf(l.a)} ${l.f} ${l.cat} ${l.cp.startsWith("x:") ? l.cp : classOf(l.cp)}`; owners.set(k, (owners.get(k) ?? 0) + l.d); }
    if (forbidden_(l)) forbidden.push({ seed, m, a: l.a, cat: l.cat, cp: l.cp, d: l.d });
  }
  const ids = new Set([...before.keys(), ...after.keys(), ...legSum.keys()]);
  const tracked = new Set([...before.keys(), ...after.keys()]);
  for (const id of ids) {
    if (id.startsWith("player|") || id.endsWith("|debt")) continue;   // the player is conserve's; debt is checked against the record below
    balancesChecked++;
    const d = (after.get(id) ?? 0) - (before.get(id) ?? 0);
    const L = legSum.get(id) ?? 0;
    const resid = residual(before.get(id)??0,after.get(id)??0,L);
    if (!legSum.has(id) && d!==0) count(classOf(id.split("|")[0])+"|"+id.split("|")[1]);
    if (!Number.isFinite(resid) || Math.abs(resid) >= 0.005) {
      // WHICH WRITE. Walk this balance's writes and legs in the order they
      // happened; a stretch where the writes and the legs stop agreeing and
      // never agree again is where the unexplained money moved.
      const ev = [
        ...writes.filter((w) => w.id === id).map((w) => ({ seq: w.seq, w: w.d, site: w.site })),
        ...legs.filter((l) => `${l.a}|${l.f}` === id).map((l) => ({ seq: l.seq, l: l.d, cat: l.cat })),
      ].sort((a, b) => a.seq - b.seq);
      let run = 0, lastZero = -1;
      ev.forEach((e, i) => { run += (e.w ?? 0) - (e.l ?? 0); if (Math.abs(run) <= TOL) lastZero = i; });
      const suspects = ev.slice(lastZero + 1).filter((e) => e.w !== undefined && Math.abs(e.w) > TOL);
      const trappedSum = writes.filter((w) => w.id === id).reduce((a, w) => a + w.d, 0);
      const untracked = Math.abs(d - trappedSum) > TOL;   // part of it moved on an object the month made or replaced
      if (!tracked.has(id)) {
        // legs booked against a balance that does not exist at either end
      }
      const rec = { seed, m, when, id, resid, d, L, suspects: suspects.map((e) => `${e.site} ${K(e.w)}`), untracked, cats: [...new Set(ev.filter((e) => e.cat).map((e) => e.cat))] };
      unexplained.push(rec);
      const sites = suspects.length ? suspects.map((e) => e.site) : [untracked ? "(no Rust write trace)" : "(legs disagree with writes)"];
      for (const st of new Set(sites)) {
        const b = bySite.get(st) ?? { n: 0, abs: 0, agents: new Set(), cls: new Set() };
        b.n++; b.abs += Math.abs(resid); b.agents.add(id); b.cls.add(classOf(id)); bySite.set(st, b);
      }
    }
  }
}

// 3. LOANS. What a borrower drew is what it owes: the change in its loans
//    on the record must be its principal legs (draw, repay, amortisation,
//    a note paid off) plus the debt that moved with no cash (a fee or
//    interest capitalised, a construction draw paid to the builder, a
//    deed handed back, a book assumed).
function loansMatch(seed,m,when,debt0,debt1,legs) {
  const implied = new Map();
  for (const l of legs) {
    if (l.f === "debt" || (l.f === "cash" && PRINCIPAL.has(l.cat))) {
      const id = `${l.a}|debt`;
      const e = implied.get(id) ?? { v: 0, cats: new Map() };
      e.v += l.d; e.cats.set(`${l.f === "debt" ? "~" : ""}${l.cat}`, (e.cats.get(`${l.f === "debt" ? "~" : ""}${l.cat}`) ?? 0) + l.d);
      implied.set(id, e);
    }
    if (l.cp === "bank:NONE") loanBreaks.push({ seed, m, when, id: l.a, off: l.d, why: `a ${l.cat} leg with no desk behind it (${l.cat} from nobody)`, cats: "" });
  }
  for (const id of new Set([...debt0.m.keys(), ...debt1.m.keys(), ...implied.keys()])) {
    if (!/^(rival|holder):/.test(id)) continue;
    const d = (debt1.m.get(id) ?? 0) - (debt0.m.get(id) ?? 0);
    const e = implied.get(id) ?? { v: 0, cats: new Map() };
    const tol = 0.005; // sub-cent arithmetic only
    debtChecked++;
    if (!Number.isFinite(d-e.v) || Math.abs(d - e.v) >= tol) {
      loanBreaks.push({ seed, m, when, id, off: d - e.v, why: `owes ${K(d)} more on the record, legs say ${K(e.v)}`,
        cats: [...e.cats.entries()].map(([k, v]) => `${k} ${K(v)}`).join(", ") });
    }
  }
}

for (const seed of SEEDS) {
  const parcels = structuredClone(P0), bbls=[...B0];
  let g = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
  const bot = makeConserveBot(E, { seed, START: g.cash });
  for (let m = 0; m < HZ; m++) {
    if (g.gameOver) throw Error("money audit stopped at seed "+seed+" M"+g.month);
    const before = snapshot(g);
    const debt0 = debts(g);
    const deadBefore = new Set((g.rivals ?? []).filter((r) => r.failedM !== undefined).map((r) => `rival:${r.id}`));
    const prev=g;
    const observed=observe(E,seed+"/"+(m+1),()=>E.advanceQuarter(g,parcels,bbls,adjacency));
    g=observed.value;
    for(const problem of audit(g,prev,parcels)) if(!errors.has(problem)) errors.set(problem,{seed,month:g.month});
    const legs=observed.legs.filter(l=>l.cat!==DROP_LEG);
    dropped+=observed.legs.length-legs.length;
    if(exportFile!=null) writeSync(exportFile,JSON.stringify({seed,month:g.month,phase:"month",legs})+"\n");
    for(const l of legs) if(l.cp.startsWith("x:unverified")) missingCP.set(l.cp,(missingCP.get(l.cp)??0)+1);
    if(!legs.length) throw Error("empty journal "+seed+" M"+g.month);
    distributionChecks(legs);
    const trades=checkClosings(legs);
    matchedClosings+=trades.matched;
    externalClosings+=trades.external;
    badClosings.push(...trades.violations);
    // A fund flow is an independent cross-check, not an extra payment.
    if(g.fund && prev.fund && g.fund.raisedM===prev.fund.raisedM){
      const gaps=new Map(fundEntries(prev,g).map(l=>[l.cat,l.d]));
      for(const l of legs) if(l.a==="fund" && l.f==="cash") gaps.set(l.cat,(gaps.get(l.cat)??0)-l.d);
      for(const [cat,gap] of gaps) if(!Number.isFinite(gap)||Math.abs(gap)>=0.005)
        errors.set("fund flow "+cat,{seed,month:g.month,gap});
    }
    const writes=observed.writes;   // every assignment to a tracked balance, with its line in the Rust source
    const after = snapshot(g);
    monthsAudited++;
    legsSeen += legs.length; writesSeen += writes.length;
    const yr = Math.floor(m / 12) + 1;

    reconcile(seed,m,"month",before,after,legs,writes);
    loansMatch(seed,m,"month",debt0,debts(g),legs);

    // 2. NET every payment between two tracked agents (cash-like balances).
    const pair = new Map();
    for (const l of legs) {
      if (l.cp.startsWith("x:") || l.cp.startsWith("bank:") || l.a.startsWith("bank:")) continue;
      if (l.f !== "cash") continue;
      // The player's cash is conserve's, booked by category with no counterparty;
      // the player books legs only for the price of a deed traded with a firm, so
      // only that nets here.
      if ((l.a === "player" || l.cp === "player") && l.cat !== "purchase" && l.cat !== "sale") continue;
      const [x, y] = l.a < l.cp ? [l.a, l.cp] : [l.cp, l.a];
      const k = `${x}~${y}`;
      const p = pair.get(k) ?? { sum: 0, cats: new Set() };
      p.sum += l.d; p.cats.add(`${l.a.split(":")[0]}:${l.cat}`); pair.set(k, p);
    }
    pairsChecked+=pair.size;
    for (const [k, p] of pair) if (!Number.isFinite(p.sum) || Math.abs(p.sum) >= TOL) netBreaks.push({ seed, m, k, sum: p.sum, cats: [...p.cats] });

    for (const l of legs) {
      if (l.a.startsWith("bank:") && l.cat === "interest") interestBooked.set(yr, (interestBooked.get(yr) ?? 0) + l.d);
      else if (l.cat === "interest" && l.cp.startsWith("bank:") && l.f === "cash") interestPaid.set(yr, (interestPaid.get(yr) ?? 0) - l.d);
    }
    if (m % 12 === 11) {
      let dep = 0, cash = Math.max(0, g.cash) + Math.max(0, g.fund?.cash ?? 0);
      for (const l of g.lenders ?? []) if (l.failedM === undefined) dep += l.dep?.total ?? 0;
      for (const [, v] of after) cash += Math.max(0, v);
      for (const r of g.rivals ?? []) cash -= Math.max(0, r.uncalled ?? 0) + Math.max(0, r.lineBal ?? 0);   // not cash: commitments and debt
      cash -= Math.max(0, g.fund?.uncalled ?? 0);
      for (const l of g.lenders ?? []) cash -= Math.max(0, l.capital);
      depositsVsCash.push({ seed, yr, deposits: dep, cash });
    }

    // households and tenant firms: the economy's own ledger
    const L = g.economy?.L;
    if (L) {
      ecoMonths++;
      const {sum,gross} = ledgerTotal(L);
      if (!(gross>0) || Math.abs(sum)>=TOL) errors.set("economy ledger",{seed,m,sum,gross});
      if (gross > 0) ecoWorst = Math.max(ecoWorst, Math.abs(sum));
      let t = ecoFlow.get(yr); if (!t) ecoFlow.set(yr, (t = new Map()));
      for (const [fk, v] of Object.entries(L.flow ?? {})) t.set(fk, (t.get(fk) ?? 0) + v);
    }

    {
      for (const r of g.rivals ?? []) {
        if (r.endReason !== "failed" || r.failedM === undefined) continue;
        const owed = Object.values(r.estate ?? {}).reduce((a, v) => a + Math.max(0, v), 0) + Math.max(0, r.lineBal ?? 0);
        if ((r.cash ?? 0) > TOL && owed > TOL) estateBreaks.push({ seed, m, id: `rival:${r.id}`, why: `holds ${K(r.cash)} while its creditors are owed ${K(owed)}` });
      }
      for (const l of legs) {
        if (deadBefore.has(l.a) && l.f === "cash" && l.d < 0) { const k = `${l.cat} ${l.cp.startsWith("x:") ? l.cp : classOf(l.cp)}`; estateFlow.set(k, (estateFlow.get(k) ?? 0) + l.d); }
      }
      // a firm that failed this month: what its desks charged off must have
      // left its record (the "chargedOff" debt legs), or the same dollars are
      // both a loss taken and a loan still owed at par
      for (const r of g.rivals ?? []) {
        if (r.endReason !== "failed" || deadBefore.has(`rival:${r.id}`)) continue;
        let charged = 0;
        for (const ln of g.lenders ?? []) for (const e of ln.lossLog ?? []) if (e.m === g.month && e.id === r.id && e.how === "firm failed") charged += e.amount;
        const cut = -legs.filter((l) => l.a === `rival:${r.id}` && l.f === "debt" && l.cat === "chargedOff").reduce((a, l) => a + l.d, 0);
        if (charged > cut + TOL) estateBreaks.push({ seed, m, id: `rival:${r.id}`, why: `failed: its desks charged off ${K(charged)} but ${K(charged - cut)} lacks a matching borrower write-down` });
      }
    }
    // THE PLAYER'S MOVES come after the month, and are held to the same rules: what they do to a firm, a bank, an owner or
    // the fund has its legs too (the player's own cash is conserve's).
    const start=snapshot(g), owed=debts(g);
    const actions=observe(E,seed+"/"+g.month+"/bot",()=>bot.step(g,parcels,m));
    for(const [id,d] of Object.entries(bot.gave)) start.set(id,(start.get(id)??0)+d);   // written by hand by the test, not moved
    reconcile(seed,m,"moves",start,snapshot(actions.value),actions.legs,actions.writes);
    loansMatch(seed,m,"moves",owed,debts(actions.value),actions.legs);
    postedActions+=actions.legs.length;
    if(exportFile!=null) writeSync(exportFile,JSON.stringify({seed,month:g.month,phase:"bot",legs:actions.legs})+"\n");
    g=actions.value;
  }
  // MONEY ON THE DEAD. A balance left on an agent that has stopped existing is
  // not a leak the identity sees (it never moves again), but it is money no
  // one can spend: say how much of it there is.
  const dead = (what, xs) => { const d = xs.filter((x) => x.dead && Math.abs(x.v) > TOL); dormant.push({ seed, what, n: d.length, cash: d.reduce((a, x) => a + x.v, 0) }); };
  for (const why of new Set((g.rivals ?? []).filter((r) => r.failedM !== undefined).map((r) => r.endReason ?? "?"))) {
    dead(`firms ${why} (cash)`, (g.rivals ?? []).map((r) => ({ dead: r.failedM !== undefined && (r.endReason ?? "?") === why, v: r.cash ?? 0 })));
    dead(`firms ${why} (uncalled)`, (g.rivals ?? []).map((r) => ({ dead: r.failedM !== undefined && (r.endReason ?? "?") === why, v: r.uncalled ?? 0 })));
  }
  dead("contractors", (g.econ?.gcs?.firms ?? []).map((f) => ({ dead: f.failedM !== undefined, v: f.cash ?? 0 })));
}

// ------------------------------------------------------------------ report
if(exportFile!=null) closeSync(exportFile);
if(DROP_LEG && !dropped) throw Error("no matching journal entry to drop "+DROP_LEG);
console.log({postedActions,dropped,unverifiedCounterparties:Object.fromEntries(missingCP)});
console.log("Unfunded private-owner cash floors",forbidden.filter(l=>l.cat==="floor").length,
  "dollars",forbidden.filter(l=>l.cat==="floor").reduce((x,l)=>x+l.d,0));
console.log(`\nTHE MONEY AUDIT — does every dollar in the city come from somewhere?`);
console.log(`${SEEDS.length} seeds x ${HZ} months · ${monthsAudited} months audited · ${balancesChecked.toLocaleString()} balance-months · ${legsSeen.toLocaleString()} legs · ${writesSeen.toLocaleString()} balance writes\n`);

console.log(`legs booked, by agent class and balance:`);
console.log("  " + [...coverage.entries()].sort().map(([k, n]) => `${k} ${n}`).join("  "));

console.log(`\nSOURCES AND USES — where money entered and left each class of agent, by year ($M; in > 0, out < 0)`);
const yrs = [...new Set([...flowsByClass.values()].flatMap((y) => [...y.keys()]))].sort((a, b) => a - b);
for (const [cls, ym] of [...flowsByClass.entries()].sort()) {
  const keys = new Set();
  for (const t of ym.values()) for (const k of t.keys()) keys.add(k);
  const rows = [...keys].map((k) => ({ k, v: yrs.map((y) => ym.get(y)?.get(k) ?? 0) }))
    .map((r) => ({ ...r, tot: r.v.reduce((a, b) => a + Math.abs(b), 0) }))
    .filter((r) => r.tot >= 1e3).sort((a, b) => b.tot - a.tot);
  console.log(`\n  ${cls.toUpperCase()}${" ".repeat(Math.max(1, 36 - cls.length))}${yrs.map((y) => `y${y}`.padStart(9)).join("")}`);
  for (const r of rows.slice(0, VERBOSE ? 99 : 18)) console.log(`    ${r.k.slice(0, 34).padEnd(35)}${r.v.map((x) => (x / 1e6).toFixed(2).padStart(9)).join("")}`);
  if (!VERBOSE && rows.length > 18) console.log(`    … ${rows.length - 18} smaller lines (VERBOSE=1)`);
  const net = yrs.map((y) => [...(ym.get(y)?.values() ?? [])].reduce((a, b) => a + b, 0));
  console.log(`    ${"NET".padEnd(35)}${net.map((x) => (x / 1e6).toFixed(2).padStart(9)).join("")}`);
}

if (ecoMonths) {
  console.log(`\n  HOUSEHOLDS AND TENANT FIRMS (economy ledger, flows across the city line)${yrs.map((y) => `y${y}`.padStart(9)).join("")}`);
  const keys = new Set();
  for (const t of ecoFlow.values()) for (const k of t.keys()) if (/(^|>)row[>:]/.test(k) || k.startsWith("row>")) keys.add(k);
  const rows = [...keys].map((k) => ({ k, v: yrs.map((y) => ecoFlow.get(y)?.get(k) ?? 0) })).map((r) => ({ ...r, tot: r.v.reduce((a, b) => a + Math.abs(b), 0) })).sort((a, b) => b.tot - a.tot);
  for (const r of rows.slice(0, 14)) console.log(`    ${r.k.slice(0, 34).padEnd(35)}${r.v.map((x) => (x / 1e6).toFixed(1).padStart(9)).join("")}`);
  console.log(`    ledger identity (balances sum to zero): worst month ${K(ecoWorst)} over ${ecoMonths} months`);
}

console.log(`  interest the banks booked on their books vs interest the borrowers this audit tracks paid them ($M/yr per seed; the player's coupons are in the first, not the second):`);
console.log(`    booked ${yrs.map((y) => ((interestBooked.get(y) ?? 0) / 1e6 / SEEDS.length).toFixed(2).padStart(8)).join("")}`);
console.log(`    paid   ${yrs.map(y=>interestPaid.has(y)?(interestPaid.get(y)/1e6/SEEDS.length).toFixed(2).padStart(8):"     n/a").join("")}`);
console.log(`  bank deposits (lenders.ts tickDeposits, sized to the books' funding need) vs the cash the city's tracked agents hold, year end ($M):`);
for (const sd of SEEDS) {
  const rows = depositsVsCash.filter((x) => x.seed === sd);
  console.log(`    seed ${String(sd).padEnd(6)} deposits ${rows.map((x) => (x.deposits / 1e6).toFixed(0).padStart(7)).join("")}`);
  console.log(`    ${" ".repeat(11)} agents' cash ${rows.map((x) => (x.cash / 1e6).toFixed(0).padStart(7)).join("")}`);
}

console.log(`  debt that moved with no cash, over the run (count, $M; + owed more, - owed less):`);
for (const [k, e] of [...noncash.entries()].sort((a, b) => Math.abs(b[1].d) - Math.abs(a[1].d))) console.log(`    ${k.padEnd(34)} ${String(e.n).padStart(6)}  ${(e.d / 1e6).toFixed(3).padStart(10)}`);
console.log(`  the private owners' money, over the run ($M; who was on the other side):`);
for (const [k, v] of [...owners.entries()].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))) if (Math.abs(v) >= 1e3) console.log(`    ${k.padEnd(44)} ${(v / 1e6 / SEEDS.length).toFixed(2).padStart(10)} /seed`);
console.log(`  money left on agents that no longer exist, at the end:`);
for (const d of dormant) if (d.n) console.log(`    seed ${String(d.seed).padEnd(6)} ${d.what.padEnd(28)} ${String(d.n).padStart(4)} agents  ${M(d.cash)}`);

console.log(`\n${"=".repeat(72)}`);
console.log(`RECONCILIATION — balance-months whose change the legs do not explain: ${unexplained.length}`);
if (bySite.size) {
  console.log(`\n  by call site (unexplained $ summed over every month it appears in):`);
  for (const [st, b] of [...bySite.entries()].sort((a, b) => b[1].abs - a[1].abs)) {
    console.log(`    ${M(b.abs).padStart(12)}  ${String(b.n).padStart(5)} mo  ${[...b.cls].join(",").padEnd(18)} ${st}`);
  }
  console.log(`\n  first cases:`);
  for (const u of unexplained.slice(0, VERBOSE ? 400 : 12)) {
    console.log(`    seed ${u.seed} M${u.m+1}${u.when==="moves"?" (the player's moves)":""}  ${u.id}  moved ${K(u.d)}  legs ${K(u.L)}  unexplained ${K(u.resid)}`);
    for (const st of u.suspects.slice(0, 4)) console.log(`        write ${st}`);
    if (u.untracked) console.log(`        part moved on an object made or replaced this month (no trap)`);
    if (u.cats.length) console.log(`        legs booked: ${u.cats.join(", ")}`);
  }
}
console.log(`\nNETTING — ${pairsChecked} eligible account pairs across monthly journals, ${netBreaks.length} out of balance`);
console.log({matchedClosings,externalClosings,failedClosings:badClosings.length});
if(!matchedClosings) console.error("FAIL  no independently verified Rust closings");
for(const entry of badClosings.slice(0,VERBOSE?400:12))console.error("FAIL closing",entry);
if(!pairsChecked) console.error("FAIL  no bilateral cash pairs exercised");
for (const b of netBreaks.slice(0, VERBOSE ? 400 : 12)) console.log(`    seed ${b.seed} M${b.m+1}  ${b.k}  off by ${K(b.sum)}  (${b.cats.join(", ")})`);

console.log(`\nLOANS — borrower-months whose debt on the record the legs do not explain: ${loanBreaks.length} (of ${debtChecked.toLocaleString()})`);
{
  const by = new Map();
  for (const b of loanBreaks) { const k = classOf(b.id); const e = by.get(k) ?? { n: 0, abs: 0 }; e.n++; e.abs += Math.abs(b.off); by.set(k, e); }
  for (const [k, e] of by) console.log(`    ${k.padEnd(12)} ${String(e.n).padStart(5)} borrower-months  ${M(e.abs)} unexplained`);
}
for (const b of loanBreaks.slice(0, VERBOSE ? 400 : 12)) console.log(`    seed ${b.seed} M${b.m+1}${b.when==="moves"?" (the player's moves)":""}  ${b.id}  ${b.why}  off ${K(b.off)}${b.cats ? `  (legs: ${b.cats})` : ""}`);

// DID THE RUN ASK THE QUESTION (conserve's rule): an identity nothing
// exercises passes for free. Every class of agent the map runs must have
// booked legs, or the run says so and fails.
const REQUIRED = ["rival|cash", "rival|uncalled", "rival|line", "rival|debt", "bank|capital", "holder|cash", "city|cash", "gc|cash",
  ...(SEEDS.some((x) => x % 2 === 1) ? ["fund|cash"] : [])];
const dead = REQUIRED.filter((k) => !(coverage.get(k) > 0));
if (dead.length) console.log(`\nFAIL  no legs at all for ${dead.join(", ")} — this run did not exercise them, so it proved nothing about them.`);

// THE OWNERS' CLOSURE: no private owner's money moves against nobody.
console.log(`\nOWNERS — legs whose other side is nobody (x:none), an owner off the books (x:owner), a closing never recorded (x:unrecorded) or a note retired unpaid: ${forbidden.length}`);
for (const f of forbidden.slice(0, VERBOSE ? 400 : 12)) console.log(`    seed ${f.seed} M${f.m+1}  ${f.a}  ${f.cat} ${f.cp}  ${K(f.d)}`);
console.log(`\nESTATES — failed firms holding their creditors' money, or charged twice for the same collateral: ${estateBreaks.length}`);
for (const f of estateBreaks.slice(0, VERBOSE ? 400 : 12)) console.log(`    seed ${f.seed} M${f.m+1}  ${f.id}  ${f.why}`);
if (estateFlow.size) console.log(`  what the failed firms' estates paid out, over the run ($M): ` + [...estateFlow].sort((a, b) => a[1] - b[1]).map(([k, v]) => `${k} ${(v / 1e6).toFixed(3)}`).join(" · "));
console.log("Independent account checks:",Object.fromEntries(errors));
console.log("Balance changes without journal coverage:",Object.fromEntries(uncovered));
const fails = Number(!matchedClosings) + badClosings.length + Number(!pairsChecked) + Number(!postedActions) + missingCP.size + errors.size + Number(ecoMonths!==monthsAudited || !monthsAudited) + uncovered.size + unexplained.length + netBreaks.length + loanBreaks.length + dead.length + forbidden.length + estateBreaks.length;
console.log(`\n${fails === 0 ? `${monthsAudited} months: every tracked balance moved by its legs, every payment met its other side, every loan matched the record.` : `FAIL  ${unexplained.length} unexplained balance-month(s), ${netBreaks.length} of ${pairsChecked} bilateral pairs out of balance, ${loanBreaks.length} loan movement(s) the legs do not explain.`}`);
process.exit(fails === 0 ? 0 : 1);
