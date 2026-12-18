// CONSERVATION — every dollar came from somewhere.
//
//   pnpm conserve                 three seeds, twenty years each, in parallel (~5 min)
//   pnpm conserve:full            seven seeds, fifty years each (nightly, pnpm check)
//   SEEDS=11,22 pnpm conserve     a subset
//   HZ=120 pnpm conserve          a quicker pass
//   RS_TYPED=<dir> pnpm conserve  the month driven by the Rust engine wherever a step is ported, the state held
//                                 in Rust between steps (src/engine/rsDrive.ts; build <dir> with
//                                 node tools/engine-rs.mjs --typed-state <dir>); RS_CROSS=1 crosses at every step
//   RS_TYPED=<dir> RS_IFACE=1 pnpm conserve   THE GAME ON RUST (the switch-on gate): the month held in Rust, and the
//                                 bot's every call through the interface switch, answered in Rust (src/iface);
//                                 BW_IFACE=shadow answers in TypeScript and lists every call Rust answers otherwise
//   ENGINE=rs pnpm conserve      RUST ONLY (TS_DELETE_MAP.md section 3): the new game, the month and every
//                                 call of the bot answered by the typed Rust build through test/rs-engine.mjs, with no
//                                 TypeScript engine loaded at all (what conserve becomes when src/engine/ is deleted);
//                                 the typed build is RS_TYPED=<dir>, or built once into engine-rs/target/typed-node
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
// ENGINE=rs: the game on Rust alone (test/rs-engine.mjs); no TypeScript bundle is read, so none is checked for freshness
const RS_ONLY = process.env.ENGINE === "rs";
if (!RS_ONLY) (await import("./fresh.mjs")).assertFreshBundle();
// RS_IFACE=1 (with RS_TYPED): THE GAME ON RUST (RUST_PORT_PLAN.md, the switch-on): the month held in Rust as below, and
// the bot's every engine call (its buys, loans, sales, reads) through the interface switch in `rs` mode, answered by
// Rust on a second instance of the typed build (the month's drive holds its own state). The bundle is the engine with
// the switch's wrappers over it (test/iface-bundle.mjs), built once by the parent.
const IFACE = !!process.env.RS_IFACE && !RS_ONLY;
if (IFACE && !process.env.RS_TYPED) { console.error("conserve: RS_IFACE needs RS_TYPED=<dir> (node tools/engine-rs.mjs --typed-state <dir>)"); process.exit(2); }
if (IFACE) {
  process.env.BW_IFACE ||= "rs";   // BW_IFACE=shadow: TypeScript answers, Rust is asked too, and every difference is listed
  if (!process.env.CONSERVE_CHILD && !(await import("./iface-bundle.mjs")).buildIfaceBundle()) process.exit(1);
}
const E = RS_ONLY ? await (await import("./rs-engine.mjs")).rsEngine()
  : await import(pathToFileURL(join(HERE, IFACE ? ".engine-iface.mjs" : ".engine.mjs")).href);   // a file URL: Windows paths are not import specifiers
const { loadCity } = await import(pathToFileURL(join(HERE, "city.mjs")).href);

const { parcels: P0, adjacency, bbls } = loadCity(0, E.normalizeParcels);
// RS_TYPED=<dir>: the typed Rust engine that drives the month (phase 4's switch-on, src/engine/rsDrive.ts)
const RS = process.env.RS_TYPED && !RS_ONLY ? (await import("node:module")).createRequire(import.meta.url)(join(process.env.RS_TYPED, "engine_rs.js")) : null;
// the switch's own instance of the typed build (its memory apart from the month's drive)
const RS_PAGE = IFACE ? await (async () => {
  const { cpSync, mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "conserve-page-rs-"));
  cpSync(process.env.RS_TYPED, dir, { recursive: true });
  return (await import("node:module")).createRequire(import.meta.url)(join(dir, "engine_rs.js"));
})() : null;
const FULL = !!process.env.CONSERVE_FULL;
const SEEDS = (process.env.SEEDS ?? (FULL ? "550991,12007,73303,11,22,33,4242" : "550991,12007,22")).split(",").map(Number);
const HZ = Number(process.env.HZ ?? (FULL ? 600 : 240));
// a child runs one seed and hands its result back to the parent as JSON
const CHILD = !!process.env.CONSERVE_CHILD;
// A dollar is a dollar. The tolerance exists only for the rounding the engine
// does at the edges of a cent, not to give a real leak somewhere to hide.
const TOL = 1000;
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
const coverage = {};
for (const k of [...IN, ...OUT]) coverage[k] = 0;

async function runSeed(seed) {
  const parcels = JSON.parse(JSON.stringify(P0));
  if (RS_ONLY) E.loadTown(parcels, adjacency);
  let g = E.firstListings(E.newGame(seed, parcels, undefined, SETUP), parcels, bbls);
  const START = g.cash;
  const bot = makeConserveBot(E, { seed, START });
  let prev = { cash: liquidity(g), books: bookTotals(g), loc: g.loc?.balance ?? 0, dep: depositsHeld(g) };
  const breaks = [];
  let worst = 0, cum = 0;
  const drive = RS ? E.installRsDrive(RS, { parcels: () => parcels, bbls: () => bbls }, adjacency, { held: !process.env.RS_CROSS }) : null;
  if (IFACE) { E.install(RS_PAGE, { parcels: () => parcels, adjacency: () => adjacency ?? null, cuts: () => g.cutOrder?.length ?? 0 }); E.ifaceReset(); }   // as the page does (iface/page.ts): a cut reloads the table
  const t0 = performance.now();

  for (let m = 0; m < HZ; m++) {
    g = E.advanceQuarter(g, parcels, bbls, adjacency);
    if (IFACE) E.ifaceState(g);
    g = bot.step(g, parcels, m);

    const nb = bookTotals(g), nl = g.loc?.balance ?? 0, nd = depositsHeld(g);
    let inflow = 0, outflow = 0;
    for (const k of IN) inflow += nb[k] - prev.books[k];
    for (const k of OUT) outflow += nb[k] - prev.books[k];
    const explained = inflow - outflow + (nl - prev.loc) + (nd - prev.dep);
    const resid = (liquidity(g) - prev.cash) - explained;
    cum += resid;
    months++;
    if (Math.abs(resid) > TOL) {
      if (Math.abs(resid) > Math.abs(worst)) worst = resid;
      if (breaks.length < 6) {
        // WHICH COMPONENT MOVED. A residual says a dollar has no entry; it does
        // not say which line it should have been on. These are the raw deltas
        // for the failing month, so the next reader starts from evidence rather
        // than from a hypothesis about deposits.
        const parts = {};
        for (const k of [...IN, ...OUT]) { const d = nb[k] - prev.books[k]; if (d) parts[k] = Math.round(d); }
        breaks.push({
          m, resid,
          dCash: Math.round(liquidity(g) - prev.cash),
          dLoc: Math.round(nl - prev.loc),
          dDep: Math.round(nd - prev.dep),
          parts,
          news: (g.news ?? []).filter((n) => n.q === g.month).map((n) => n.text.slice(0, 90)),
        });
      }
    }
    prev = { cash: liquidity(g), books: nb, loc: nl, dep: nd };
    if (g.gameOver) break;
  }
  const ms = performance.now() - t0;
  if (drive) { drive.release(g); drive.uninstall(); }
  totalBreaks += breaks.length;
  funded += bot.funded;
  for (const k of [...IN, ...OUT]) coverage[k] += Math.abs(bookTotals(g)[k] ?? 0);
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
  // the bot's calls through the switch: how many Rust answered, and why the rest fell through to TypeScript
  const iface = IFACE ? Object.values(E.ifaceReport()).reduce((a, c) => {
    a.calls += c.calls; a.rs += c.rs;
    for (const [k, n] of Object.entries(c.fell)) a.fell[k] = (a.fell[k] ?? 0) + n;
    return a;
  }, { calls: 0, rs: 0, fell: {} }) : undefined;
  if (IFACE && process.env.BW_IFACE === "shadow") for (const [n, c] of Object.entries(E.ifaceReport())) if (c.differ) console.log(`SHADOW ${seed} ${n}: ${c.differ} of ${c.calls} differ; ${c.diffs.slice(0, 2).map((d) => `${d.path} ts ${JSON.stringify(d.ts)?.slice(0, 120)} rs ${JSON.stringify(d.rs)?.slice(0, 120)}`).join("; ")}`);
  rows.push({ seed, breaks, worst, cum, ms, iface, rs: drive ? { driven: Object.values(drive.driven).reduce((a, b) => a + b, 0), crossings: drive.crossings } : undefined });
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
    ch.on("close", (code) => {
      const line = out.split("\n").find((l) => l.startsWith("CONSERVE_RESULT "));
      if (!line) { process.stdout.write(out); rej(new Error(`seed ${seed} exited ${code} with no result`)); return; }
      for (const l of out.split("\n")) if (l.startsWith("HASH ")) console.log(l);
      res(JSON.parse(line.slice(16)));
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
console.log(`seed        out of balance   worst single month   cumulative unexplained   time${RS ? "   (Rust-driven)" : RS_ONLY ? "   (Rust only: no TypeScript engine loaded)" : ""}`);
for (const r of rows) {
  console.log(`${String(r.seed).padEnd(12)}${String(r.breaks.length ? ">=" + r.breaks.length : "none").padEnd(17)}${M(r.worst).padStart(14)}${M(r.cum).padStart(24)}${`${(r.ms / 1000).toFixed(1)} s`.padStart(9)}${r.rs ? `   ${r.rs.driven} Rust steps, ${r.rs.crossings} crossings` : ""}${r.iface ? `; the bot's calls ${r.iface.rs} of ${r.iface.calls} answered by Rust${Object.keys(r.iface.fell).length ? ` (fell: ${Object.entries(r.iface.fell).map(([k, n]) => `${k} ${n}`).join(", ")})` : ""}` : ""}`);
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
const REQUIRED = ["noi", "interest", "borrowed", "debtSvc", "leasing", "capex", "taxes", "bought", "dev", "ga", "lpCalled", "lpDistributed"];
// with the switch on, Rust must have answered the bot (a switch that answered nothing proves nothing)
if (IFACE && !rows.some((r) => r.iface?.rs > 0)) { console.error("FAIL  RS_IFACE: Rust answered none of the bot's calls"); process.exitCode = 1; }
const dead = REQUIRED.filter((k) => coverage[k] === 0);
console.log(`ledger exercised: ${[...IN, ...OUT].map((k) => `${k} ${coverage[k] ? "yes" : "NO"}`).join("  ")}`);
console.log(`funds raised: ${funded} (LP calls, fees and distributions settled through this identity)`);
if (!funded && SEEDS.some((x) => x % 2 === 1)) {
  console.log(`\nFAIL  no odd seed raised a fund — the vehicle's flows went untested.`);
  process.exit(1);
}
if (dead.length) {
  console.log(`\nFAIL  the bot never moved ${dead.join(", ")} — this run proved nothing.`);
  console.log(`      An identity holds trivially for a player who does not transact. Check the`);
  console.log(`      bot's cash thresholds against the opening bankroll before reading anything`);
  console.log(`      else in this file: that is exactly how it broke last time.`);
  process.exit(1);
}

if (totalBreaks === 0) {
  console.log(`${months.toLocaleString()} months reconciled. Every dollar came from somewhere.`);
} else {
  console.log(`${totalBreaks} month(s) do not balance across ${months.toLocaleString()} reconciled.`);
  console.log(`A residual is not a rounding error — it is a cash movement with no entry behind it.`);
}
process.exit(totalBreaks === 0 ? 0 : 1);
