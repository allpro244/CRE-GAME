// THE MONTH WITH HELPERS IS THE MONTH WITHOUT THEM.
//
//   pnpm engine && node test/helpers-determinism.mjs [--from state.bin] [--months 6] [--helpers 3]
//   MEMO_CHECK=1 ...     also re-strikes every price a helper hands over (value.ts seedLandPrices)
//
// Option 2 step 1 (ENGINE_SPEED_OPTIONS.md): as the firms' turn opens, helper
// threads price the town's lots on a copy of the land market and the month
// puts their prices into its memo (sim.ts advanceMonthWith). That is only
// allowed if it changes nothing, so this closes the same months both ways —
// advanceMonth on one thread, advanceMonthWith on helpers (tools/month-helpers.mjs)
// — and checks the states every month, value for value.
import { readFileSync } from "node:fs";
import { serialize, deserialize } from "node:v8";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ENGINE = join(HERE, ".engine.mjs");
const E = await import(ENGINE);
const { loadCity, appWhere } = await import(join(HERE, "city.mjs"));
const { monthHelpers } = await import(join(HERE, "..", "tools", "month-helpers.mjs"));
const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const FROM = flag("from", ""), MONTHS = Number(flag("months", 6)), N = Number(flag("helpers", 3));
if (process.env.MEMO_CHECK) E.memoCheck.on = true;

const c = loadCity(0, E.normalizeParcels);
const { parcels, bbls, adjacency } = c;
const start = FROM ? deserialize(readFileSync(FROM)) : E.firstListings(E.newGame(550991, parcels, undefined, undefined, appWhere(c)), parcels, bbls);
// the state as JSON, typed-array columns as their exact bytes (as test/worker-determinism.mjs):
// v8's own serialisation records which objects are shared, which two plain runs
// of the same month do not agree on, so it is not a test of the numbers
const hash = (s) => createHash("sha256").update(JSON.stringify(s, (_k, v) =>
  ArrayBuffer.isView(v) ? { [v.constructor.name]: Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString("base64") } : v,
)).digest("hex").slice(0, 16);
const h = await monthHelpers(ENGINE, N);
let a = deserialize(serialize(start)), b = deserialize(serialize(start)), fails = 0;
let ta = 0, tb = 0;
for (let m = 0; m < MONTHS; m++) {
  let t = performance.now();
  a = E.advanceMonth(a, parcels, bbls, adjacency);
  ta += performance.now() - t; t = performance.now();
  b = await E.advanceMonthWith(b, parcels, bbls, adjacency, h);
  tb += performance.now() - t;
  const ha = hash(a), hb = hash(b);
  console.log(`${ha === hb ? "PASS" : "FAIL"}  month ${a.month}  ${ha}${ha === hb ? "" : " vs " + hb}`);
  if (ha !== hb) fails++;
}
// and a span (the Year button) both ways
const sa = E.advanceUntilAttention(a, parcels, bbls, adjacency, 3);
const sb = await E.advanceUntilAttentionWith(b, parcels, bbls, adjacency, 3, undefined, h);
const same = hash(sa.s) === hash(sb.s) && sa.months === sb.months && sa.reason === sb.reason;
console.log(`${same ? "PASS" : "FAIL"}  a span of ${sa.months} month(s), stopped on ${sa.reason ?? "nothing"}`);
if (!same) fails++;
h.close();
console.log(`one thread ${(ta / MONTHS).toFixed(0)} ms/month, ${N} helpers ${(tb / MONTHS).toFixed(0)} ms/month`);
if (fails) { console.log(`${fails} FAIL`); process.exit(1); }
console.log("helpers change nothing");
