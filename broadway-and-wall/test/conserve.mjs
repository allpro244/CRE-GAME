// CONSERVATION — every dollar came from somewhere.
//
//   pnpm conserve                 three seeds, twenty years each, in parallel (~5 min)
//   pnpm conserve:full            seven seeds, fifty years each (nightly, pnpm check)
//   SEEDS=11,22 pnpm conserve     a subset
//   HZ=120 pnpm conserve          a quicker pass
//   RS_TYPED=<dir> pnpm conserve  a typed Rust build already made (node tools/engine-rs.mjs --typed-state <dir>);
//                                 else it is built once into engine-rs/target/typed-node
//
// THE GAME ON RUST (TS_RETIRE_PLAN.md step 5; the TypeScript engine is deleted): the new game, the month and every call
// of the bot are answered by the typed Rust build through test/rs-engine.mjs.
//
// SHORT BY DEFAULT (2026-12-08). Seven seeds x fifty years one after another
// took about 80 minutes, so the check CLAUDE.md asks for after every money
// change was either skipped or waited on for an hour. Twenty years still runs
// mortgages to their balloons, refinancing and a downturn; the full run keeps
// the long tail (second cycles, long holds) and runs nightly. Each seed runs
// in its own process, as many at once as the machine has cores.
//
// The engine records a P&L through `logBooks` and it enforces nothing. There
// are eighty places that write `s.cash` against fifty-nine that write to the
// ledger, and for most of this project's life nobody had checked whether those
// two agree. They did not. A NaN once ate the player's entire bankroll in
// silence because there was nothing in the model whose job was to notice.
//
// This is that job. Every month, the change in cash must equal what the books
// say happened, plus the two balance-sheet movements that ARE cash and are not
// income or expense — drawing or repaying the revolver, and taking or handing
// back a tenant deposit:
//
//   Dcash  ==  (noi + sold + interest)
//            - (debtSvc + leasing + capex + dev + taxes + bought + ga)
//            + Dloc.balance
//            + Ddeposits
//
// Anything left over is a dollar that moved without telling anyone. The sign
// says what kind of fault it is: money DISAPPEARING is a payment nobody
// booked, money APPEARING is a liability released without recording the gain.
// Both were real and both were found by this file — the balloon shortfall at
// a maturity, which is the largest cheque a levered owner ever writes and was
// invisible on the Books page, and the forfeited deposit of a tenant who went
// dark, which improved net worth with no entry anywhere.
//
// It is a MEASUREMENT, not a runtime assertion. It belongs in the harnesses
// where it can run a hundred thousand months, not in the tick where it would
// cost every player a reconciliation they did not ask for.
import { makeConserveBot } from "./conserve-bot.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await (await import("./rs-engine.mjs")).harnessEngine();
const { loadCity } = await import(pathToFileURL(join(HERE, "city.mjs")).href);

const { parcels: P0, adjacency, bbls:B0 } = loadCity(0, E.normalizeParcels);
const FULL = !!process.env.CONSERVE_FULL;
// (the short run's three have to use every line of the ledger between them, or it fails below: 4242 signs commercial leases, which
// 22 stopped doing when flats came to be priced on each building's own lettings. 22 still plays in the full run)
const SEEDS = (process.env.SEEDS ?? (FULL ? "550991,12007,73303,11,22,33,4242" : "550991,12007,4242")).split(",").map(Number);
const HZ = Number(process.env.HZ ?? (FULL ? 600 : 240));
if (![HZ,...SEEDS].every(x=>Number.isSafeInteger(x) && x>0) || new Set(SEEDS).size!==SEEDS.length || SEEDS.some(x=>x>0xffffffff)) throw Error("invalid test sample");
// a child runs one seed and hands its result back to the parent as JSON
const CHILD = !!process.env.CONSERVE_CHILD;
// A dollar is a dollar. The tolerance exists only for the rounding the engine
// does at the edges of a cent, not to give a real leak somewhere to hide.
import {cashBreak} from "./ledger.mjs";
import {playOn} from "./play-on.mjs";
// SETUP_JSON='{"inherit":3}' runs the same bot on a setup-page world (engine/setup.ts).
const SETUP = process.env.SETUP_JSON ? JSON.parse(process.env.SETUP_JSON) : undefined;

// `borrowed` is NET principal through cash, signed — new mortgage/facility
// principal drawn (+) less principal prepaid (−: cures, paydowns, payoffs,
// refinance paydowns, releases). It closed conserve's old blind spot on
// cash-out refinance and facility draws, and since 2026-11-28 it carries the
// prepayments that used to be booked as debt service (types.ts logPrincipal).
// It stays on the IN side: a negative entry is an outflow.
// `lpCalled` / `lpDistributed` are fund equity in/out against the vehicle's
// second cash account — conserve reconciles Δ(cash + fund.cash).
const IN = ["noi", "sold", "interest", "borrowed", "lpCalled", "fees"];
const OUT = ["debtSvc", "leasing", "capex", "dev", "taxes", "bought", "ga", "lpDistributed"];
const M = (n) => `$${(n / 1e6).toFixed(3)}M`;

const bookTotals = (g) => {
  const t = {};
  for (const k of [...IN, ...OUT]) t[k] = 0;
  for (const y of g.books ?? []) for (const k of [...IN, ...OUT]) t[k] += y[k] ?? 0;
  return t;
};
const depositsHeld = (g) => {
  let d = 0;
  for (const h of Object.values(g.holdings ?? {})) for (const t of h.tenants ?? []) d += t.deposit ?? 0;
  return d;
};
const liquidity = (g) => g.cash + (g.fund?.cash ?? 0);

const rows = [];
let totalBreaks = 0, months = 0, funded = 0;
// WHAT THE RUN ACTUALLY TOUCHED. An identity is only worth what it is asked
// about: `Dcash == books + Dloc + Ddeposits` holds trivially for a player who
// does nothing, and this file spent a stretch proving exactly that. Every
// category the bot is supposed to exercise has to move, or the run is not a
// test of anything and says so.
const coverage = {fundFees:0};
for (const k of [...IN, ...OUT]) coverage[k] = 0;

async function runSeed(seed) {
  const parcels = structuredClone(P0), bbls=[...B0];
  E.loadTown(parcels, adjacency);
  let g = E.firstListings(E.newGame(seed, parcels, undefined, SETUP), parcels, bbls);
  const START = g.cash;
  const bot = makeConserveBot(E, { seed, START });
  let prev = { cash: liquidity(g), books: bookTotals(g), loc: g.loc?.balance ?? 0, dep: depositsHeld(g) };
  const breaks = [];
  const broke = [];
  let worst = 0, cum = 0, broken = 0;
  const t0 = performance.now();

  for (let m = 0; m < HZ; m++) {
    g = E.advanceQuarter(g, parcels, bbls, adjacency);
    g = bot.step(g, parcels, m);

    // Management fees transfer from the fund to the sponsor and cancel
    // in consolidated liquidity. Observe them separately from outside fees.
    if(g.fund?.flows?.fee < 0) coverage.fundFees++;
    const nb = bookTotals(g), nl = g.loc?.balance ?? 0, nd = depositsHeld(g);
    let inflow = 0, outflow = 0;
    for (const k of IN) inflow += nb[k] - prev.books[k];
    for (const k of OUT) outflow += nb[k] - prev.books[k];
    for (const k of [...IN, ...OUT]) coverage[k] += Math.abs(nb[k]-prev.books[k]);
    const explained = inflow - outflow + (nl - prev.loc) + (nd - prev.dep);
    const resid = (liquidity(g) - prev.cash) - explained;
    if (Math.abs(resid)>Math.abs(worst)) worst=resid;
    cum += resid;
    months++;
    if (!Number.isFinite(resid)) throw Error("nonfinite cash residual at seed "+seed+" M"+g.month);
    if (cashBreak(resid)) {
      broken++;

      if (breaks.length < 6) {
        // WHICH COMPONENT MOVED. A residual says a dollar has no entry; it does
        // not say which line it should have been on. These are the raw deltas
        // for the failing month, so the next reader starts from evidence rather
        // than from a hypothesis about deposits.
        const parts = {};
        for (const k of [...IN, ...OUT]) { const d = nb[k] - prev.books[k]; if (d) parts[k] = Math.round(d); }
        breaks.push({
          m:g.month, resid,
          dCash: Math.round(liquidity(g) - prev.cash),
          dLoc: Math.round(nl - prev.loc),
          dDep: Math.round(nd - prev.dep),
          parts,
          news: (g.news ?? []).filter((n) => n.q === g.month).map((n) => n.text.slice(0, 90)),
        });
      }
    }
    prev = { cash: liquidity(g), books: nb, loc: nl, dep: nd };
    // the bot went under: that month is judged above, then it starts again on a new cheque, so every month is reconciled
    if (g.gameOver) { broke.push(g.month); g = playOn(g, START); prev = { cash: liquidity(g), books: nb, loc: g.loc?.balance ?? 0, dep: nd }; }
  }
  const ms = performance.now() - t0;
  totalBreaks += broken;
  funded += bot.funded;

  // HASH=1: the end state's fingerprint, for proving a refactor changed nothing. HASH=canon: with every object's keys
  // sorted and Infinity, -0 and NaN told apart, so a state Rust wrote (its own key order) hashes as TypeScript's.
  // HASH=save: canon, but -0 is 0, as a saved game writes it (TS_RETIRE_PLAN.md: the only TS/Rust difference seen in
  // 60 months was one -0). HASH_DUMP=<prefix>: also write the canonical state to <prefix>-<seed>.json, to diff two runs.
  if (process.env.HASH) {
    const { createHash } = await import("node:crypto");
    const signed = process.env.HASH !== "save";
    const canon = (x) => typeof x === "number" ? (Number.isFinite(x) ? (signed && Object.is(x, -0) ? "#-0" : x) : `#${x}`)
      : !x || typeof x !== "object" ? x : ArrayBuffer.isView(x) ? [x.constructor.name, ...x]
      : Array.isArray(x) ? x.map(canon) : Object.fromEntries(Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => [k, canon(x[k])]));
    const text = process.env.HASH === "canon" || process.env.HASH === "save" ? JSON.stringify(canon(g)) : JSON.stringify(g);
    if (process.env.HASH_DUMP) (await import("node:fs")).writeFileSync(`${process.env.HASH_DUMP}-${seed}.json`, JSON.stringify(canon(g), null, 1));
    console.log(`HASH conserve seed ${seed} ${createHash("sha256").update(text).digest("hex").slice(0, 16)}`);
  }
  rows.push({ seed, breaks, broken, worst, cum, ms, broke });
}

if (CHILD || SEEDS.length === 1) {
  for (const seed of SEEDS) await runSeed(seed);
  if (CHILD) { console.log("CONSERVE_RESULT " + JSON.stringify({ rows, totalBreaks, months, funded, coverage })); process.exit(0); }
} else {
  // one process a seed, up to the machine's cores at once
  const { spawn } = await import("node:child_process");
  const { availableParallelism } = await import("node:os");
  const run = (seed) => new Promise((res, rej) => {
    const ch = spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, SEEDS: String(seed), HZ: String(HZ), CONSERVE_CHILD: "1" }, stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    ch.stdout.on("data", (d) => { out += d; });
    ch.on("error", rej);
    ch.on("close", (code,signal) => {
      if (code!==0) return rej(new Error("conservation seed "+seed+" exited "+(signal??code)));
      const line = out.split("\n").find((l) => l.startsWith("CONSERVE_RESULT "));
      if (!line) { process.stdout.write(out); rej(new Error(`seed ${seed} exited ${code} with no result`)); return; }
      for (const l of out.split("\n")) if (l.startsWith("HASH ")) console.log(l);
      try {
        const result=JSON.parse(line.slice(16));
        if(result.rows.length!==1 || result.rows[0].seed!==seed || result.months!==HZ ||
           result.totalBreaks!==result.rows[0].broken) throw Error("incomplete conservation child "+seed);
        res(result);
      } catch(error){rej(error);}
    });
  });
  const queue = [...SEEDS], got = new Map();
  await Promise.all(Array.from({ length: Math.min(SEEDS.length, availableParallelism()) }, async () => {
    while (queue.length) { const seed = queue.shift(); got.set(seed, await run(seed)); }
  }));
  for (const seed of SEEDS) {
    const r = got.get(seed);
    rows.push(...r.rows); totalBreaks += r.totalBreaks; months += r.months; funded += r.funded;
    for (const k of Object.keys(coverage)) coverage[k] += r.coverage[k] ?? 0;
  }
}

console.log(`\nCONSERVATION — does every dollar come from somewhere?`);
console.log(`${SEEDS.length} seeds x ${HZ} months, a player leasing at market and buying on a clock\n`);
console.log(`seed        out of balance   worst single month   cumulative unexplained   time   (the game on Rust)`);
for (const r of rows) {
  console.log(`${String(r.seed).padEnd(12)}${String(r.broken || "none").padEnd(17)}${M(r.worst).padStart(14)}${M(r.cum).padStart(24)}${`${(r.ms / 1000).toFixed(1)} s`.padStart(9)}`);
  console.log("  worst and cumulative residuals in dollars",r.worst,r.cum);
  for (const b of r.breaks) {
    console.log(`   m${String(b.m).padStart(3)}  unexplained ${M(b.resid)}${b.resid > 0 ? "   (money APPEARED — a liability released with no entry)" : "   (money VANISHED — a payment nobody booked)"}`);
    console.log(`         dCash ${b.dCash}  dLoc ${b.dLoc}  dDeposits ${b.dDep}  books ${JSON.stringify(b.parts)}`);
    for (const n of b.news.slice(0, 4)) console.log(`         · ${n}`);
    for (const n of b.news) console.log(`        | ${n}`);
  }
}
console.log(`\n${"=".repeat(64)}`);

// DID THE RUN ASK THE QUESTION. Before reporting that every dollar came from
// somewhere, check that dollars went anywhere: an identity nothing exercises
// reports a pass it did not earn. `sold` is exempt — the bot only lists when it
// is short, so a run where it never had to is a healthy run, not a dead one.
// `borrowed` is on the income side of the identity — net principal through
// cash, signed. A silent exemption here is the same fault as the dead bot:
// both sides zero, the run prints a pass it did not earn. Coverage reads the
// run total's magnitude, so repayments alone can exercise it — still a real
// principal movement through the identity. `sold` stays exempt — the bot only
// lists when it is short.
// The current sponsor bot raises funds. Only legacy syndications book
// separate fees in BooksYear. Require those entries in an isolated contract
// and keep their amounts out of the campaign totals printed below.
const {contracts}=await import("./contract-probes.mjs");
await contracts();
const REQUIRED = ["noi", "interest", "borrowed", "debtSvc", "leasing", "capex", "taxes", "bought", "dev", "ga", "lpCalled", "lpDistributed"];
const dead = REQUIRED.filter((k) => coverage[k] === 0);
for (const r of rows) if (r.broke.length) console.log(`seed ${r.seed}: went under and started again at month ${r.broke.join(", ")}`);
console.log(`campaign ledger exercised: ${[...IN, ...OUT].map((k) => `${k} ${coverage[k] ? "yes" : "NO"}`).join("  ")}`);
console.log(`funds raised: ${funded}, months with cumulative internal management fees: ${coverage.fundFees}`);
if (months!==HZ*SEEDS.length || months===0) throw Error("incomplete player history");
if (!funded && SEEDS.some((x) => x % 2 === 1)) {
  console.log(`\nFAIL  no odd seed raised a fund — the vehicle's flows went untested.`);
  process.exit(1);
}
if (dead.length) {
  console.log(`\nFAIL  missing campaign coverage for ${dead.join(", ")}.`);
  console.log(`      An identity holds trivially for a player who does not transact. Check the`);
  console.log(`      bot's cash thresholds against the opening bankroll before reading anything`);
  console.log(`      else in this file: that is exactly how it broke last time.`);
  process.exit(1);
}

if(rows.some(r=>cashBreak(r.cum))) throw Error("cumulative player cash did not reconcile to the cent");
if (totalBreaks === 0) {
  console.log(`${months.toLocaleString()} player months reconciled against the recorded flows.`);
} else {
  console.log(`${totalBreaks} month(s) do not balance across ${months.toLocaleString()} reconciled.`);
  console.log(`A residual is not a rounding error — it is a cash movement with no entry behind it.`);
}
process.exit(totalBreaks === 0 ? 0 : 1);
