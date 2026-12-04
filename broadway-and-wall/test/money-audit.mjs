// THE MONEY AUDIT — every dollar in the city came from somewhere, not just yours.
//
//   node test/money-audit.mjs                 two seeds, ten years
//   SEEDS=11 HZ=36 node test/money-audit.mjs  a quick pass
//   OPENING=dealt ...                         the opening dealt from the data (setup sourcedOpening, step 2b)
//   VERBOSE=1 ...                             every unexplained month, not the first few
//
// `conserve` reconciles the PLAYER's cash against the books every month and
// fails on one unexplained dollar. Nothing did that for anybody else: the
// firms on the street (their cash, their partners' undrawn commitments, their
// revolver), the banks (their capital), the private owners, the builders
// (land developers, homebuilders, the builder firms), the general
// contractors, City Hall and the fund vehicle. A firm's cash could move with
// nothing behind it and no harness in the repo would see it.
//
// This is that harness. Every write to one of those balances books a LEG
// (types.ts `mleg`: whose balance, which one, by how much, what for, and who
// was on the other side). Each month, for every agent and every balance:
//
//   1. RECONCILE.  Dbalance == the legs booked against it. A residual is a
//      dollar that moved without saying why. The harness puts an accessor on
//      every tracked balance for the month, so a residual names the write
//      that caused it — file, function, line — not just the agent.
//   2. NET.  A payment between two agents the audit tracks must leave one
//      and reach the other in the same amount: what a firm pays the player
//      for a building is what the player receives, what one firm pays
//      another is what the other gets.
//   3. LOANS.  What a firm draws is what it owes: its cash legs for loan
//      principal must equal the change in the loans on the record against it.
//
// And it prints, per agent class and year, where money entered the city and
// where it left (the legs whose other side is "x:", outside the city).
//
// The households and the tenant firms already keep a stock-flow-consistent
// ledger (economy.ts / sfc.ts: `transfer` is the only way money moves there);
// this file asserts its identity (the balances sum to zero) and prints its
// flows across the city line alongside the rest.
//
// It is a MEASUREMENT, off in the game: the probe is one branch on a flag.
import { assertFreshBundle } from "./fresh.mjs";
import { makeConserveBot } from "./conserve-bot.mjs";
assertFreshBundle();
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const BUNDLE = join(HERE, ".engine.mjs");
const E = await import(pathToFileURL(BUNDLE).href);
const { loadCity } = await import(pathToFileURL(join(HERE, "city.mjs")).href);

const { parcels: P0, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const SEEDS = (process.env.SEEDS ?? "11,22").split(",").map(Number);
const HZ = Number(process.env.HZ ?? 120);
const VERBOSE = !!process.env.VERBOSE;
const DROP_LEG = process.env.DROP_LEG ?? null;
// A dollar is a dollar: the tolerance is the engine's own rounding at the edge
// of a cent (Math.round on a balance), never room for a leak to hide in.
const TOL = 2;
const M = (n) => `${n < 0 ? "-" : ""}$${(Math.abs(n) / 1e6).toFixed(3)}M`;
const K = (n) => `${n < 0 ? "-" : ""}$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;

// ------------------------------------------------------------------ accounts
// Every balance the audit tracks: [owner key, object, property, leg field].
// The owner key and field are what `mleg` calls name.
function accounts(s) {
  const out = [];
  for (const r of s.rivals ?? []) {
    const k = `rival:${r.id}`;
    out.push([k, r, "cash", "cash"], [k, r, "uncalled", "uncalled"], [k, r, "lineBal", "line"]);
  }
  for (const l of s.lenders ?? []) out.push([`bank:${l.name}`, l, "capital", "capital"]);
  for (const [n, d] of Object.entries(s.growth?.devs ?? {})) out.push([`landdev:${n}`, d, "cash", "cash"]);
  for (const [n, b] of Object.entries(s.homes?.builders ?? {})) out.push([`homebuilder:${n}`, b, "cash", "cash"]);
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
  return out;
}
const classOf = (key) => key.split(":")[0];
// WHAT EACH BORROWER OWES ON THE RECORD — the loans themselves, not a cached
// total: a firm's mortgages (s.cityLoans), its line and its construction
// balances (rivalDebt.ts syncDebt's sum, read from the rows), and the land
// developers' and homebuilders' desk balances.
function debts(s) {
  const m = new Map(), rows = new Map();
  const add = (k, v) => m.set(k, (m.get(k) ?? 0) + (Number(v) || 0));
  for (const r of s.rivals ?? []) add(`rival:${r.id}|debt`, r.lineBal ?? 0);
  for (const x of Object.values(s.cityLoans ?? {})) { add(`rival:${x.obligorId}|debt`, x.balance); rows.set(`rival:${x.obligorId}|debt`, (rows.get(`rival:${x.obligorId}|debt`) ?? 0) + 1); }
  for (const j of s.cityJobs ?? []) if (j.firmId) add(`rival:${j.firmId}|debt`, j.debt ?? 0);
  for (const [n, d] of Object.entries(s.growth?.devs ?? {})) add(`landdev:${n}|debt`, d.debt ?? 0);
  for (const [n, b] of Object.entries(s.homes?.builders ?? {})) add(`homebuilder:${n}|debt`, b.debt ?? 0);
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
    m.set(id, (m.get(id) ?? 0) + (Number(o[p]) || 0));
  }
  for (const [id, v] of holderBalances(s)) m.set(id, v);
  return m;
}

// ------------------------------------------------------------------ call sites
// A trapped write's stack names a line of the bundle; the bundle keeps each
// module's path in a comment above it, and its statements read as the
// source's do, so the line is found again in the source file by its text.
const BLINES = readFileSync(BUNDLE, "utf8").split("\n");
const MODS = [];
BLINES.forEach((t, i) => { const m = /^\/\/ (src\/\S+\.tsx?)$/.exec(t); if (m) MODS.push([i + 1, m[1]]); });
const srcCache = new Map();
const siteCache = new Map();
function siteOfLine(n) {
  if (siteCache.has(n)) return siteCache.get(n);
  let mod = "?";
  for (const [ln, p] of MODS) { if (ln <= n) mod = p; else break; }
  let where = `${mod.replace("src/engine/", "")}:?`;
  const text = (BLINES[n - 1] ?? "").trim();
  if (mod !== "?" && text) {
    if (!srcCache.has(mod)) { try { srcCache.set(mod, readFileSync(join(HERE, "..", mod), "utf8").split("\n").map((x) => x.trim())); } catch { srcCache.set(mod, []); } }
    const src = srcCache.get(mod);
    const hits = [];
    src.forEach((t, i) => { if (t === text) hits.push(i + 1); });
    if (!hits.length) {
      // esbuild re-spaces some statements: compare without whitespace or quote style
      const norm = (x) => x.replace(/\s+/g, "").replace(/'/g, '"').replace(/;$/, "");
      const nt = norm(text);
      src.forEach((t, i) => { if (norm(t) === nt) hits.push(i + 1); });
      if (!hits.length && nt.length > 12) src.forEach((t, i) => { const ns = norm(t); if (ns.length > 12 && (ns.includes(nt.slice(0, 40)) || nt.includes(ns.slice(0, 40)))) hits.push(i + 1); });
    }
    if (hits.length) where = `${mod.replace("src/engine/", "")}:${hits.slice(0, 3).join("|")}`;
  }
  siteCache.set(n, where);
  return where;
}
function callSite(stack) {
  for (const f of stack.split("\n").slice(2)) {
    const m = /(?:at ([\w$.<>]+) \()?[^()]*\.engine\.mjs:(\d+):\d+\)?$/.exec(f.trim());
    if (m) return `${siteOfLine(Number(m[2]))} ${(m[1] ?? "").split(".").pop()}`.trim();
  }
  return "?";
}

// ------------------------------------------------------------------ the month
let writes = [];          // trapped writes this month: {id, d, seq, site}
let monthState = null, startFund = null;
E.moneyProbe.on = true;
E.moneyProbe.onMonth = (s) => {
  monthState = s;
  startFund = s.fund ?? null;
  E.mcut(s);
  writes = [];
  for (const [k, o, p, f] of accounts(s)) {
    // A balance the object does not carry yet (a firm's first line draw) gets
    // the accessor too, reading undefined as before: nothing in the engine
    // tests these keys with `in` (checked: grep), so the read is unchanged.
    const desc = Object.getOwnPropertyDescriptor(o, p);
    if (desc && !("value" in desc)) continue;
    let v = desc ? desc.value : undefined;
    const id = `${k}|${f}`;
    Object.defineProperty(o, p, {
      configurable: true, enumerable: true,
      get() { return v; },
      set(x) {
        const d = (Number(x) || 0) - (Number(v) || 0);
        if (d !== 0 || !Number.isFinite(x)) writes.push({ id, d, seq: E.moneyProbe.seq++, site: callSite(new Error().stack ?? ""), bad: !Number.isFinite(x) && x !== undefined });
        v = x;
      },
    });
  }
};

// ------------------------------------------------------------------ the run
const unexplained = [];             // {seed, m, id, resid, suspects}
const bySite = new Map();           // site -> {n, abs, agents:Set}
const netBreaks = [];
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
const FORBID = new Set(["x:none", "x:owner"]);
const forbidden_ = (l) => FORBID.has(l.cp) || l.cp.startsWith("x:unrecorded") || (classOf(l.a) === "holder" && l.cat === "retiredUnpaid");

const addFlow = (cls, yr, key, d) => {
  let y = flowsByClass.get(cls); if (!y) flowsByClass.set(cls, (y = new Map()));
  let t = y.get(yr); if (!t) y.set(yr, (t = new Map()));
  t.set(key, (t.get(key) ?? 0) + d);
};

for (const seed of SEEDS) {
  const parcels = JSON.parse(JSON.stringify(P0));
  // BW_CITY=region: the region map, where the land developers and homebuilders work (conserve's switch)
  const where = process.env.BW_CITY === "region" ? { citySize: "region", cityLots: bbls.length } : undefined;
  const setup = process.env.OPENING === "dealt" ? { sourcedOpening: true } : undefined;
  let g = E.firstListings(E.newGame(seed, parcels, undefined, setup, where), parcels, bbls);
  const bot = makeConserveBot(E, { seed, START: g.cash });
  for (let m = 0; m < HZ; m++) {
    if (g.gameOver) g = { ...g, gameOver: null, cash: Math.max(g.cash, 6e6) };
    const before = snapshot(g);
    const debt0 = debts(g);
    const deadBefore = new Set((g.rivals ?? []).filter((r) => r.failedM !== undefined).map((r) => `rival:${r.id}`));
    E.moneyProbe.legs = [];
    g = E.advanceQuarter(g, parcels, bbls, adjacency);
    if (g !== monthState) { E.moneyProbe.legs = []; continue; }   // the game was over: nothing ran
    // The legs of the state the month ended on and of every copy it descends
    // from or absorbed (types.ts mancestry), and their fund vehicles'
    // (moveFundCash is handed the vehicle, not the state). A copy an action
    // threw away — a quote, a trial close — took its legs with it.
    const valid = E.mancestry(g);
    const vehicles = new Set([...valid].map((x) => x.fund).filter(Boolean));
    if (startFund) vehicles.add(startFund);
    // DROP_LEG=<cat>: the harness's own control — throw away every leg of one
    // category and the audit must fail, naming it (a test that cannot fail is a fake).
    const legs = E.moneyProbe.legs.filter((l) => (valid.has(l.s) || vehicles.has(l.s)) && l.cat !== DROP_LEG);
    E.moneyProbe.legs = [];
    const after = snapshot(g);
    monthsAudited++;
    legsSeen += legs.length; writesSeen += writes.length;
    const yr = Math.floor(m / 12) + 1;

    // 1. RECONCILE every balance against its legs.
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
      const resid = d - L;
      if (!Number.isFinite(resid) || Math.abs(resid) > TOL) {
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
        const rec = { seed, m, id, resid, d, L, suspects: suspects.map((e) => `${e.site} ${K(e.w)}`), untracked, cats: [...new Set(ev.filter((e) => e.cat).map((e) => e.cat))] };
        unexplained.push(rec);
        const sites = suspects.length ? suspects.map((e) => e.site) : [untracked ? `(no trapped write: ${tracked.has(id) ? "object made or replaced this month" : "legs on a balance that does not exist"})` : "(legs disagree with writes)"];
        for (const st of new Set(sites)) {
          const b = bySite.get(st) ?? { n: 0, abs: 0, agents: new Set(), cls: new Set() };
          b.n++; b.abs += Math.abs(resid); b.agents.add(id); b.cls.add(classOf(id)); bySite.set(st, b);
        }
      }
    }

    // 3. LOANS. What a borrower drew is what it owes: the change in its loans
    //    on the record must be its principal legs (draw, repay, amortisation,
    //    a note paid off) plus the debt that moved with no cash (a fee or
    //    interest capitalised, a construction draw paid to the builder, a
    //    deed handed back, a book assumed).
    {
      const debt1 = debts(g);
      const implied = new Map();
      for (const l of legs) {
        if (l.f === "debt" || (l.f === "cash" && PRINCIPAL.has(l.cat))) {
          const id = `${l.a}|debt`;
          const e = implied.get(id) ?? { v: 0, cats: new Map() };
          e.v += l.d; e.cats.set(`${l.f === "debt" ? "~" : ""}${l.cat}`, (e.cats.get(`${l.f === "debt" ? "~" : ""}${l.cat}`) ?? 0) + l.d);
          implied.set(id, e);
        }
        if (l.cp === "bank:NONE") loanBreaks.push({ seed, m, id: l.a, off: l.d, why: `a ${l.cat} leg with no desk behind it (${l.cat} from nobody)`, cats: "" });
      }
      for (const id of new Set([...debt0.m.keys(), ...debt1.m.keys(), ...implied.keys()])) {
        if (!/^(rival|landdev|homebuilder|holder):/.test(id)) continue;
        const d = (debt1.m.get(id) ?? 0) - (debt0.m.get(id) ?? 0);
        const e = implied.get(id) ?? { v: 0, cats: new Map() };
        const tol = TOL + 0.5 * Math.max(debt0.rows.get(id) ?? 0, debt1.rows.get(id) ?? 0);   // amortisation rounds each row to the dollar
        debtChecked++;
        if (Math.abs(d - e.v) > tol) {
          loanBreaks.push({ seed, m, id, off: d - e.v, why: `owes ${K(d)} more on the record, legs say ${K(e.v)}`,
            cats: [...e.cats.entries()].map(([k, v]) => `${k} ${K(v)}`).join(", ") });
        }
      }
    }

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
    for (const [k, p] of pair) if (Math.abs(p.sum) > TOL) netBreaks.push({ seed, m, k, sum: p.sum, cats: [...p.cats] });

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
      const sum = E.ledgerSum(L), gross = E.ledgerGross(L);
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
        if (charged > cut + TOL) estateBreaks.push({ seed, m, id: `rival:${r.id}`, why: `failed: its desks charged off ${K(charged)} and its record still owes ${K(charged - cut)} of it at par` });
      }
    }
    g = bot.step(g, parcels, m);
  }
  // MONEY ON THE DEAD. A balance left on an agent that has stopped existing is
  // not a leak the identity sees (it never moves again), but it is money no
  // one can spend: say how much of it there is.
  const dead = (what, xs) => { const d = xs.filter((x) => x.dead && Math.abs(x.v) > TOL); dormant.push({ seed, what, n: d.length, cash: d.reduce((a, x) => a + x.v, 0) }); };
  for (const why of new Set((g.rivals ?? []).filter((r) => r.failedM !== undefined).map((r) => r.endReason ?? "?"))) {
    dead(`firms ${why} (cash)`, (g.rivals ?? []).map((r) => ({ dead: r.failedM !== undefined && (r.endReason ?? "?") === why, v: r.cash ?? 0 })));
    dead(`firms ${why} (uncalled)`, (g.rivals ?? []).map((r) => ({ dead: r.failedM !== undefined && (r.endReason ?? "?") === why, v: r.uncalled ?? 0 })));
  }
  dead("land developers", Object.values(g.growth?.devs ?? {}).map((d) => ({ dead: d.failedM !== undefined, v: d.cash ?? 0 })));
  dead("homebuilders", Object.values(g.homes?.builders ?? {}).map((b) => ({ dead: b.failedM !== undefined, v: b.cash ?? 0 })));
  dead("contractors", (g.econ?.gcs?.firms ?? []).map((f) => ({ dead: f.failedM !== undefined, v: f.cash ?? 0 })));
}

// ------------------------------------------------------------------ report
console.log(`\nTHE MONEY AUDIT — does every dollar in the city come from somewhere?`);
console.log(`${SEEDS.length} seeds x ${HZ} months · ${monthsAudited} months audited · ${balancesChecked.toLocaleString()} balance-months · ${legsSeen.toLocaleString()} legs · ${writesSeen.toLocaleString()} trapped writes\n`);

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

console.log(`\nTWO ANSWERS (measured, not failed):`);
console.log(`  interest the banks booked on their books vs interest the borrowers this audit tracks paid them ($M/yr; the player's coupons are in the first, not the second):`);
console.log(`    booked ${yrs.map((y) => ((interestBooked.get(y) ?? 0) / 1e6 / SEEDS.length).toFixed(2).padStart(8)).join("")}`);
console.log(`    paid   ${yrs.map((y) => ((interestPaid.get(y) ?? 0) / 1e6 / SEEDS.length).toFixed(2).padStart(8)).join("")}`);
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
    console.log(`    seed ${u.seed} m${u.m}  ${u.id}  moved ${K(u.d)}  legs ${K(u.L)}  unexplained ${K(u.resid)}${u.resid > 0 ? " (money APPEARED)" : " (money VANISHED)"}`);
    for (const st of u.suspects.slice(0, 4)) console.log(`        write ${st}`);
    if (u.untracked) console.log(`        part moved on an object made or replaced this month (no trap)`);
    if (u.cats.length) console.log(`        legs booked: ${u.cats.join(", ")}`);
  }
}
console.log(`\nNETTING — payments between two tracked agents that do not net: ${netBreaks.length}`);
for (const b of netBreaks.slice(0, VERBOSE ? 400 : 12)) console.log(`    seed ${b.seed} m${b.m}  ${b.k}  off by ${K(b.sum)}  (${b.cats.join(", ")})`);

console.log(`\nLOANS — borrower-months whose debt on the record the legs do not explain: ${loanBreaks.length} (of ${debtChecked.toLocaleString()})`);
{
  const by = new Map();
  for (const b of loanBreaks) { const k = classOf(b.id); const e = by.get(k) ?? { n: 0, abs: 0 }; e.n++; e.abs += Math.abs(b.off); by.set(k, e); }
  for (const [k, e] of by) console.log(`    ${k.padEnd(12)} ${String(e.n).padStart(5)} borrower-months  ${M(e.abs)} unexplained`);
}
for (const b of loanBreaks.slice(0, VERBOSE ? 400 : 12)) console.log(`    seed ${b.seed} m${b.m}  ${b.id}  ${b.why}  off ${K(b.off)}${b.cats ? `  (legs: ${b.cats})` : ""}`);

// DID THE RUN ASK THE QUESTION (conserve's rule): an identity nothing
// exercises passes for free. Every class of agent the map runs must have
// booked legs, or the run says so and fails.
const REQUIRED = ["rival|cash", "rival|uncalled", "rival|line", "rival|debt", "bank|capital", "holder|cash", "city|cash", "gc|cash",
  ...(SEEDS.some((x) => x % 2 === 1) ? ["fund|cash"] : []),
  ...(process.env.BW_CITY === "region" ? ["landdev|cash", "homebuilder|cash"] : [])];
const dead = REQUIRED.filter((k) => !(coverage.get(k) > 0));
if (dead.length) console.log(`\nFAIL  no legs at all for ${dead.join(", ")} — this run did not exercise them, so it proved nothing about them.`);

// THE OWNERS' CLOSURE: no private owner's money moves against nobody.
console.log(`\nOWNERS — legs whose other side is nobody (x:none), an owner off the books (x:owner), a closing never recorded (x:unrecorded) or a note retired unpaid: ${forbidden.length}`);
for (const f of forbidden.slice(0, VERBOSE ? 400 : 12)) console.log(`    seed ${f.seed} m${f.m}  ${f.a}  ${f.cat} ${f.cp}  ${K(f.d)}`);
console.log(`\nESTATES — failed firms holding their creditors' money, or charged twice for the same collateral: ${estateBreaks.length}`);
for (const f of estateBreaks.slice(0, VERBOSE ? 400 : 12)) console.log(`    seed ${f.seed} m${f.m}  ${f.id}  ${f.why}`);
if (estateFlow.size) console.log(`  what the failed firms' estates paid out, over the run ($M): ` + [...estateFlow].sort((a, b) => a[1] - b[1]).map(([k, v]) => `${k} ${(v / 1e6).toFixed(3)}`).join(" · "));
const fails = unexplained.length + netBreaks.length + loanBreaks.length + dead.length + forbidden.length + estateBreaks.length;
console.log(`\n${fails === 0 ? `${monthsAudited} months: every balance moved by exactly the legs booked against it, and every payment between agents netted.` : `FAIL  ${unexplained.length} unexplained balance-month(s), ${netBreaks.length} payment(s) that do not net, ${loanBreaks.length} loan(s) off the record.`}`);
process.exit(fails === 0 ? 0 : 1);
