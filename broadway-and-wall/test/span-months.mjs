// A YEAR CLICK PLAYS THE SAME MONTHS AS TWELVE MONTH CLICKS.
//
//   pnpm engine && node test/span-months.mjs     (SEEDS=550991,12007 MONTHS=24 by default)
//
// A Year or Skip click (sim.ts advanceUntilAttention) ticks ONE copy of the
// state in place, month after month; a Month click (advanceMonth) ticks a
// fresh copy each month. A view kept on the state object for longer than its
// month is read by the in-place run only (competitor rebuild step 6.01).
// Three were: the plan library's conversion schemes (plans.ts REUSE_MEMO,
// never dropped, so a span priced every conversion on the scheme of the
// month it was first asked), the names firms in town go by (leasing.ts
// namesInUse: seed 12007, month 10, a new firm took another name than ten
// Month clicks gave it) and the blocks' skyline (value.ts corniceDatum). The
// month now starts with none of them (sim.ts freshMonthViews). Each town
// here plays MONTHS months both ways from the same opening, each on its own
// copy of the parcel table (the engine writes it), and the two must end
// byte-identical: the JSON of the state and of the parcel table. A span that
// stops early (a month that needs the player) is compared at the month it
// stopped, and the next span starts from there, as the player's next click
// would (with the stops seen so far), until MONTHS months are played.
//
// STANDING FACT: no playtest in this repo is based on Manhattan. Every
// harness run and number here is a GENERATED city.
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);

const SEEDS = (process.env.SEED ?? process.env.SEEDS ?? "550991,12007").split(",").map(Number);
const MONTHS = Number(process.env.MONTHS ?? 24);
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fails++; };
const hash = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");

for (const seed of SEEDS) {
  const p0 = structuredClone(parcels);
  const g0 = E.firstListings(E.newGame(seed, p0), p0, bbls);
  // a: spans, each one copy ticked in place; b: single months, one fresh copy each
  const pa = structuredClone(p0), pb = structuredClone(p0);
  let a = structuredClone(g0), b = structuredClone(g0), played = 0;
  const seen = [];
  while (played < MONTHS && !a.gameOver) {
    const span = E.advanceUntilAttention(a, pa, bbls, adjacency, MONTHS - played, seen);
    if (!(span.months > 0)) break;
    if (span.key) seen.push(span.key);
    a = span.s;
    for (let m = 0; m < span.months; m++) b = E.advanceMonth(b, pb, bbls, adjacency);
    played += span.months;
    ok(hash(a) === hash(b) && hash(pa) === hash(pb),
      `seed ${seed}: months ${played - span.months + 1}-${played} as one span (stop "${span.reason ?? "none"}") end byte-identical to single months, state and parcel table`);
  }
  ok(played === MONTHS || a.gameOver, `seed ${seed}: ${played} of ${MONTHS} months played`);
}
console.log(fails ? `\n${fails} FAILED` : "\nall equal");
process.exit(fails ? 1 : 0);
