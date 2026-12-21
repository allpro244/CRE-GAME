// A LONG GAME, PLAYED AND CHECKED: one command plays N years and says what broke, and when.
//
//   pnpm long-game                                        three players, five economies, 50 years on the small town
//   YEARS=20 PLAYERS=build ECON=777 pnpm long-game        one of them
//   BW_SIZE=giant BW_DENSITY=metropolis ECON=777 JOBS=2 pnpm long-game     the owner's benchmark city
//   FROM=<out>/<run>/y25.json.gz pnpm long-game           go on from a state saved near a failure
//
// Each run is its own process, up to the machine's cores at once (JOBS). Into OUT (a new temporary folder by default),
// one folder a run: years.jsonl (one row a year: time per month, save size, counts, vitals, what broke), a saved game
// every five years, and the save text either side of the first month of each kind of break.
//
// EVERY MONTH: month-audit.mjs (titles, debts, bank income), the player's cash against the ledger (conserve's identity,
// to the cent), dangling() and stuck(). EVERY YEAR: every number by its path, the size of every part of the save, and,
// with the QA engine (RS_QA), state-checks.mjs. EVERY FIFTH YEAR: the game is saved, opened the way the app opens a save
// (a fresh town, the save's lot cuts, prepareSaveForResume) in a second engine, and both play the next year with the
// same player: every month's save text must match, byte for byte once numbers are spelled one way (Rust writes some 5 as 5.0).
//
// A BROKE PLAYER ENDS THE GAME AND FREEZES THE WORLD (CLAUDE.md "Frozen world"). The run records it, hands the player a
// new cheque with nothing owed, and plays on, so the town is still tested; the row says how many times that happened.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { rsEngine, replacer, reviver, typedDir } from "./rs-engine.mjs";

const YEARS = Number(process.env.YEARS ?? 50), EVERY = Number(process.env.RELOAD_EVERY ?? 5);
assert(Number.isSafeInteger(YEARS) && YEARS > 0 && Number.isSafeInteger(EVERY) && EVERY > 0);
process.env.BW_SIZE ??= "hamlet";
process.env.BW_SEED ??= "20261216";
const OPEN = Number(process.env.MONEY ?? 20_000_000);

if (process.env.LONG_RUN) { await play(JSON.parse(process.env.LONG_RUN)); process.exit(0); }

// ---------------------------------------------------------------- the parent: the runs, side by side
const OUT = process.env.OUT ?? mkdtempSync(join(tmpdir(), "long-game-"));
mkdirSync(OUT, { recursive: true });
typedDir();   // built once, before the children start
const from = process.env.FROM;
const runs = from ? [{ ...JSON.parse(gunzipSync(readFileSync(from))).run, from }]
  : (process.env.ECON ?? "777,11,22,4242,12007").split(",").map(Number).flatMap((econ) =>
    (process.env.PLAYERS ?? "idle,hold,build").split(",").map((player) => ({ player, econ, size: process.env.BW_SIZE, town: Number(process.env.BW_SEED), density: process.env.BW_DENSITY ?? "" })));
const nameOf = (r) => `${r.size}${r.density ? "-" + r.density : ""}-${r.econ}-${r.player}`;
console.log(`${runs.length} runs of ${YEARS} years, into ${OUT}`);
const queue = [...runs], done = [];
await Promise.all(Array.from({ length: Math.min(runs.length, Number(process.env.JOBS ?? availableParallelism())) }, async () => {
  while (queue.length) {
    const run = queue.shift(), dir = join(OUT, nameOf(run));
    mkdirSync(dir, { recursive: true });
    const env = { ...process.env, LONG_RUN: JSON.stringify({ ...run, dir }), BW_SIZE: run.size, BW_SEED: String(run.town), BW_DENSITY: run.density };
    const [code, err] = await new Promise((res) => {
      const ch = spawn(process.execPath, ["--max-old-space-size=8192", fileURLToPath(import.meta.url)], { env, stdio: ["ignore", "inherit", "pipe"] });
      let e = "";
      ch.stderr.on("data", (d) => { e = (e + d).slice(-4000); });
      ch.on("close", (c, sig) => res([c ?? sig, e]));
    });
    let sum = null;
    try { sum = JSON.parse(readFileSync(join(dir, "summary.json"), "utf8")); } catch { /* it died before it could say */ }
    done.push({ name: nameOf(run), code, err, sum });
    console.log(`${nameOf(run)}: ${sum ? `${sum.years} years, ${sum.breaks.length} kinds of break` : "no result"}${code ? `, exit ${code}: ${err.split("\n").filter((l) => /Error|panic/.test(l)).slice(0, 2).join(" | ")}` : ""}`);
  }
}));
console.log(`\n${"run".padEnd(30)}${"years".padStart(6)}${"broke".padStart(6)}${"ms/month y1".padStart(13)}${"last".padStart(7)}${"MB y1".padStart(7)}${"last".padStart(6)}${"reloads".padStart(9)}  breaks`);
for (const { name, sum, code } of done.sort((a, b) => (a.name < b.name ? -1 : 1))) {
  if (!sum) { console.log(`${name.padEnd(30)}  crashed (${code})`); continue; }
  console.log(`${name.padEnd(30)}${String(sum.years).padStart(6)}${String(sum.broke.length).padStart(6)}${String(sum.first.ms).padStart(13)}${String(sum.last.ms).padStart(7)}${String(sum.first.mb).padStart(7)}${String(sum.last.mb).padStart(6)}${`${sum.reloads.filter((r) => r.same).length}/${sum.reloads.length}`.padStart(9)}  ${sum.breaks.length || "none"}`);
}
const kinds = new Map();
for (const { name, sum } of done) for (const b of sum?.breaks ?? []) { const k = kinds.get(b.code) ?? { runs: new Set(), n: 0, first: null }; k.runs.add(name); k.n += b.n; if (!k.first || b.m < k.first.m) k.first = { ...b, name }; kinds.set(b.code, k); }
if (kinds.size) console.log("\nWHAT BROKE (runs, cases, the earliest)");
for (const [code, k] of [...kinds].sort((a, b) => b[1].runs.size - a[1].runs.size)) console.log(`  ${code}: ${k.runs.size} runs, ${k.n} cases, first ${k.first.name} M${k.first.m} ${k.first.where} ${k.first.detail}`);
process.exit(done.some((d) => d.code || !d.sum || d.sum.years < YEARS || d.sum.breaks.length || d.sum.reloads.some((r) => !r.same)) ? 1 : 0);

// ---------------------------------------------------------------- one run
async function play(run) {
  const { loadCity, appWhere } = await import("./city.mjs");
  const { makeCity, PROCEDURAL, CITY_PLAN } = await import("../src/citygen/index.mjs");
  const { audit } = await import("./month-audit.mjs");
  const { cashBreak } = await import("./ledger.mjs");
  const { dangling, stuck, numbers, sizes, vitals } = await import("./long-game-checks.mjs");
  const { PLAYERS } = await import("./long-game-players.mjs");
  const { playOn } = await import("./play-on.mjs");
  const dir = run.dir, E = await rsEngine();
  const QA = process.env.RS_QA && process.env.STATE_CHECKS !== "0" ? { E: await (await import("./qa-engine.mjs")).qaEngine(), check: (await import("./state-checks.mjs")).checkInvariants } : null;

  // the engine's own month, apart from the crossing to JSON and back that only a harness pays
  let ms = 0;
  const run0 = E.rs.month_run_held;
  E.rs.month_run_held = (...a) => { const t = performance.now(); try { return run0(...a); } finally { ms += performance.now() - t; } };

  const city = loadCity(0, E.normalizeParcels);
  const { parcels: P, bbls: B, adjacency: A } = city;
  let g, mem = {}, broke = [], t0 = 0;
  if (run.from) {
    const f = JSON.parse(gunzipSync(readFileSync(run.from)), reviver);
    ({ mem, broke } = f);
    g = open(E, JSON.parse(f.text, reviver), P, B, A);
    t0 = g.month;
  } else {
    // as the setup page deals it: the lot count sizes the rivals, and the store stamps the town on the opening state
    g = E.firstListings(E.newGame(run.econ, P, OPEN, { inherit: 4 }, appWhere(city)), P, B);
    g = { ...g, cityIsland: city.city, citySeed: city.seed, citySize: city.size, cityDev: run.density || "established", cityPlan: CITY_PLAN, cityParks: "medium", cityStreets: "natural", cityLots: B.length, autoLeaseNew: false };
    E.loadTown(P, A);
  }
  const breaks = new Map(), rows = [], reloads = [], paths = { nulls: {}, odd: {}, neg: {} };
  const note = (m, code, where, detail, keep) => {
    const b = breaks.get(code);
    if (b) { b.n++; b.last = m; if (b.where !== where && b.also.length < 8 && !b.also.includes(where)) b.also.push(where); return; }
    breaks.set(code, { code, m, where, detail: String(detail).slice(0, 240), n: 1, last: m, also: [] });
    if (keep) { const f = join(dir, `m${m}-${code.replace(/\W+/g, "_").slice(0, 60)}`); if (keep.before) writeFileSync(`${f}.before.json.gz`, gzipSync(keep.before)); writeFileSync(`${f}.after.json.gz`, gzipSync(E.checkpoint(g))); }
  };
  const step = PLAYERS[run.player](E, mem);
  let shadow = null;   // the reopened game playing beside this one: { E, g, P, B, A, step, mem, at, left }

  let row = null, monthsMs = [];
  for (let m = t0 + 1; m <= YEARS * 12; m++) {
    const prev = g, books = cashSide(prev), before = m % 12 === 1 || breaks.size < 40 ? E.checkpoint(g) : null;
    ms = 0;
    g = E.advanceMonth(g, P, B, A);
    monthsMs.push(ms);
    if (g.month !== m) { note(m, "the clock stopped", "game", `M${g.month}`); break; }
    const ticked = g;
    if (!g.gameOver) g = step(g, P, OPEN);
    // the player's cash against the ledger, across the month and the player's own moves
    const now = cashSide(g), gap = now.cash - books.cash - (now.booked - books.booked) - (now.loc - books.loc) - (now.dep - books.dep);
    if (cashBreak(gap)) note(m, "player cash with no ledger entry", "player", `$${gap.toFixed(2)}`, { before });
    const seen = new Set();
    for (const e of audit(ticked, prev, P)) { const w = e.split(" ").pop(); note(m, `audit: ${e.slice(0, e.length - w.length).trim()}`, w, "", { before }); seen.add(e); }
    for (const x of [...dangling(g, P), ...stuck(g)]) note(m, x.code, x.where, x.detail, { before });

    if (shadow) {
      shadow.g = shadow.E.advanceMonth(shadow.g, shadow.P, shadow.B, shadow.A);
      if (!shadow.g.gameOver) shadow.g = shadow.step(shadow.g, shadow.P, OPEN);
      const a = plain(E.checkpoint(g)), b = plain(shadow.E.checkpoint(shadow.g));
      const over = !!g.gameOver;
      if (a !== b) {
        const x = JSON.parse(a), y = JSON.parse(b);
        const keys = [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => JSON.stringify(x[k]) !== JSON.stringify(y[k]));
        writeFileSync(join(dir, `reload-m${m}.live.json.gz`), gzipSync(a)); writeFileSync(join(dir, `reload-m${m}.reopened.json.gz`), gzipSync(b));
        reloads.push({ at: shadow.at, same: false, m, keys });
        note(m, "a reopened save plays a different month", keys.join(","), `saved M${shadow.at}`);
        shadow = null;
      } else if (--shadow.left === 0 || over) { reloads.push({ at: shadow.at, same: true, months: 12 - shadow.left }); shadow = null; }
    }

    if (g.gameOver) {
      broke.push({ m, cause: String(g.gameOver.cause ?? "").slice(0, 120), kind: g.gameOver.kind });
      g = playOn(g, OPEN / 4);
    }
    if (m % 12) continue;

    // ---- the year
    const text = E.checkpoint(g), num = numbers(g), size = sizes(g, replacer);
    for (const k of Object.keys(paths)) for (const [p, e] of num[k]) { const o = (paths[k][p] ??= { m, ...e }); if (e.min < o.min) o.min = e.min; o.last = m; }
    for (const [p, e] of num.odd) note(m, "a number that is not finite", p, e.where);
    if (QA) {
      try { QA.E.reloadTown(P, A); for (const v of QA.check(QA.E, structuredClone(ticked), P, prev)) note(m, `state: ${v.code}: ${v.detail.replace(/[-\d.,$]+/g, "#").slice(0, 80)}`, v.where, v.detail, { before }); }
      catch (e) { note(m, "state checks could not run", "harness", e.message); }
    }
    const v = vitals(g);
    row = { y: m / 12, ms: +(monthsMs.reduce((a, x) => a + x, 0) / monthsMs.length).toFixed(0), msMax: +Math.max(...monthsMs).toFixed(0), mb: +(Buffer.byteLength(text) / 1e6).toFixed(2), cash: Math.round(g.cash), nw: Math.round(E.netWorth(g, P)), ...v, broke: broke.length, breaks: breaks.size };
    rows.push(row); monthsMs = [];
    appendFileSync(join(dir, "years.jsonl"), JSON.stringify({ ...row, sizes: size }) + "\n");
    if (process.env.VERBOSE) console.log(run.econ, run.player, JSON.stringify(row).slice(0, 300));
    if (m % (EVERY * 12) === 0) {
      writeFileSync(join(dir, `y${m / 12}.json.gz`), gzipSync(JSON.stringify({ run: { ...run, dir: undefined, from: undefined }, mem, broke, text })));
      if (m < YEARS * 12 && !shadow) {
        // opened as the app opens it: a town built again from the save's own seed, in an engine that never saw this game
        const made = makeCity(PROCEDURAL, g.citySeed, { planV: g.cityPlan, size: g.citySize, density: run.density || undefined, streets: g.cityStreets });
        const R = await rsEngine(undefined, { copy: true });
        R.normalizeParcels(made.parcels);
        const bb = Object.keys(made.parcels), smem = structuredClone(mem);
        const sg = open(R, JSON.parse(text, reviver), made.parcels, bb, made.adjacency);
        const back = R.checkpoint(sg);
        if (diffKeys(text, back)) note(m, "a save opens as a different game", diffKeys(text, back), "");
        shadow = { E: R, g: sg, P: made.parcels, B: bb, A: made.adjacency, step: PLAYERS[run.player](R, smem), at: m, left: 12 };
      }
    }
  }
  // markets that stopped moving: a standing number the same to five figures for the last ten years
  if (rows.length >= 15) for (const k of ["vac", "rent"]) for (const u of Object.keys(rows.at(-1)[k])) if (new Set(rows.slice(-10).map((r) => r[k][u])).size === 1) note(rows.at(-1).y * 12, `${k} has not moved in ten years`, u, rows.at(-1)[k][u]);
  writeFileSync(join(dir, "summary.json"), JSON.stringify({ run, years: rows.at(-1)?.y ?? 0, first: rows[0], last: rows.at(-1), broke, reloads, breaks: [...breaks.values()], paths, did: mem.did ?? {}, no: mem.no ?? {} }, null, 1));
}

/** Everything that may move the player's cash: the ledger's lines, the credit line's balance, deposits held (conserve.mjs). */
function cashSide(g) {
  let booked = 0, dep = 0;
  for (const y of g.books ?? []) {
    for (const k of ["noi", "sold", "interest", "borrowed", "lpCalled", "fees"]) booked += y[k] ?? 0;
    for (const k of ["debtSvc", "leasing", "capex", "dev", "taxes", "bought", "ga", "lpDistributed"]) booked -= y[k] ?? 0;
  }
  for (const h of Object.values(g.holdings)) for (const t of h.tenants) dep += t.deposit ?? 0;
  return { cash: g.cash + (g.fund?.cash ?? 0), booked, loc: g.loc?.balance ?? 0, dep };
}
/** The save's text with its numbers written one way: Rust keeps some columns' own spelling (5 and 5.0 are one number). */
function plain(text) { return JSON.stringify(JSON.parse(text)); }
function diffKeys(a, b) {
  const x = JSON.parse(a), y = JSON.parse(b);
  // monthReserve is the month's own note, dropped by a save on purpose (types.ts: a loaded save reads fresh)
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => k !== "monthReserve" && JSON.stringify(x[k]) !== JSON.stringify(y[k])).join(",");
}
/** src/state/store.ts resume: the town's lots cut again as the save cut them (nativeMonth.ts nativeRestoreCuts), then the save prepared. */
function open(E, s, P, B, A) {
  E.reloadTown(P, A);
  if (s.cutOrder?.length || s.splits?.length) {
    const ok = (r, what) => { if (String(r).startsWith("error")) throw Error(`${what}: ${String(r).slice(0, 200)}`); return r; };
    ok(E.rs.creation_json("restoreCuts", "[]", JSON.stringify(s, replacer)), "restoreCuts");
    const got = ok(E.rs.creation_json("parcelsDump", "[]", "null"), "parcelsDump");
    const cut = JSON.parse(JSON.parse(got.slice(got.indexOf("\u0001") + 1)));
    for (const [b, r] of Object.entries(cut)) { if (!P[b]) { P[b] = r; B.push(b); } }
    for (const sp of s.splits ?? []) if (cut[sp.parent]) P[sp.parent] = cut[sp.parent];
    E.reloadTown(P, A);
  }
  const r = E.prepareSaveForResume(s);
  if (!r.ok) throw Error(`the save was refused: ${r.reason}`);
  return r.state;
}
