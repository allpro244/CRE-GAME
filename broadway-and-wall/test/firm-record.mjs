// THE FIRM RECORD'S LP IDENTITY (competitor rebuild step 9, PR 9.01; design
// step9-final §1.5). The record (firmRecord.ts) must carry exactly the outside
// equity the money probe sees cross each firm's account, month by month:
//
//   flows      Σ record.cf this month (less the in-kind `ik` pairs) equals the
//              probe's cash legs to or from x:lp / x:founders / x:heirs /
//              x:backer, within $1 per firm per month — less the openings (a
//              firm born this month opens its record at that NAV), the
//              terminal legs (windUp, checked against end.v below) and a
//              raider's take-over price (paid to the TARGET's partners);
//   ends       a cash wind-up or a take-private closes at what was paid out;
//              a take-over closes the target at the price the raider paid;
//   safety net no record closed by the safety net ("net") — every ending has
//              its own close.
//
//   pnpm engine && node test/firm-record.mjs
//   SEEDS=... MONTHS=...      defaults: seed 11, 60 months (~400 s on a loaded box;
//                             5,455 firm-months, 2,063 with outside flows,
//                             16 ends, max difference $0.00). The design's seven
//                             seeds are SEEDS=11,22,7777,4242,550991,12007,909)
//   PROGRESS=1                a line a year
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const SEEDS = (process.env.SEEDS ?? "11").split(",").map(Number);
const MONTHS = +(process.env.MONTHS ?? 60);
const OUTSIDE = new Set(["x:lp", "x:founders", "x:heirs", "x:backer"]);

E.moneyProbe.on = true;
E.moneyProbe.onMonth = (s) => E.mcut(s);
let fails = 0, checks = 0, maxDiff = 0, flowsSeen = 0, ends = {};
const fail = (msg) => { if (fails++ < 20) console.log("FAIL " + msg); };
const t0 = Date.now();
for (const seed of SEEDS) {
  let g = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
  for (let k = 0; k < MONTHS; k++) {
    if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
    const before = new Set((g.rivals ?? []).map((r) => r.id));
    E.moneyProbe.legs = [];
    g = E.advanceQuarter(g, parcels, bbls, adjacency);
    const anc = E.mancestry(g);
    const flow = new Map(), term = new Map();
    let takeover = 0;
    for (const l of E.moneyProbe.legs) {
      if (l.f !== "cash" || !OUTSIDE.has(l.cp) || !l.a.startsWith("rival:") || !anc.has(l.s)) continue;
      const id = l.a.slice(6);
      if (l.cat === "windUp") term.set(id, (term.get(id) ?? 0) + l.d);
      else if (l.cat === "takeoverPrice") takeover += l.d;
      else if (!before.has(id) && (l.cat === "raise" || l.cat === "founding")) continue;   // the opening
      else flow.set(id, (flow.get(id) ?? 0) + l.d);
    }
    E.moneyProbe.legs = [];
    const m = g.month;
    let takeoverEnds = 0;
    for (const r of g.rivals ?? []) {
      const rec = r.record;
      if (!rec) {
        if (r.failedM === undefined) fail(`seed ${seed} m${m} ${r.name}: a living firm with no record`);
        if (flow.has(r.id)) fail(`seed ${seed} m${m} ${r.name}: flows but no record`);
        continue;
      }
      let cf = 0;
      for (let i = 0; i < rec.cf.length; i += 2) if (rec.cf[i] === m) cf += rec.cf[i + 1];
      for (let i = 0; i < (rec.ik?.length ?? 0); i += 2) if (rec.ik[i] === m) cf -= rec.ik[i + 1];
      const want = flow.get(r.id) ?? 0;
      const d = Math.abs(-cf - want);
      checks++; if (want) flowsSeen++;
      maxDiff = Math.max(maxDiff, d);
      if (d > 1) fail(`seed ${seed} m${m} ${r.name}: record flows ${-cf}, probe ${want}`);
      if (!(rec.idx >= 0) || rec.cf.length % 2 || rec.yr.length % 3) fail(`seed ${seed} m${m} ${r.name}: malformed record`);
      if (r.failedM !== undefined && !rec.end) fail(`seed ${seed} m${m} ${r.name}: dead with an open record`);
      if (rec.end?.m === m) {
        ends[rec.end.why] = (ends[rec.end.why] ?? 0) + 1;
        if (rec.end.why === "net") fail(`seed ${seed} m${m} ${r.name}: closed by the safety net (${r.endReason})`);
        if ((rec.end.why === "woundUp" || rec.end.why === "takenPrivate") && Math.abs(rec.end.v + (term.get(r.id) ?? 0)) > 1)
          fail(`seed ${seed} m${m} ${r.name}: ${rec.end.why} at ${rec.end.v}, paid out ${-(term.get(r.id) ?? 0)}`);
        if (rec.end.why === "takeover") takeoverEnds += rec.end.v;
      }
    }
    if (Math.abs(takeoverEnds + takeover) > 1) fail(`seed ${seed} m${m}: take-over ends ${takeoverEnds}, prices paid ${-takeover}`);
    if (process.env.PROGRESS && m % 12 === 0) console.log(`  seed ${seed} m${m}: ${checks} firm-months, ${flowsSeen} with flows, ends ${JSON.stringify(ends)} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  }
  console.log(`seed ${seed}: ${(g.rivals ?? []).length} firms, ${(g.rivals ?? []).filter((r) => r.record?.end).length} ended (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
}
E.moneyProbe.on = false;
console.log(`${checks} firm-months checked, ${flowsSeen} with outside flows; max |record - probe| $${maxDiff.toFixed(2)}; ends ${JSON.stringify(ends)}`);
if (!flowsSeen) fail("no outside flows seen: the check checked nothing");
if (fails) { console.log(`${fails} failure(s)`); process.exit(1); }
console.log("PASS firm record: LP identity, terminal values, no safety-net close");
