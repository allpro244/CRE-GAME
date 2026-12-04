// MARKET APPETITE AS DRY POWDER (step 10.10): the street's dry-powder ratio,
// recorded at each month's close, over the median of its record since the
// game began. Empty history reads 1; the record rides in the save.
//   pnpm engine && node test/dry-powder.mjs [years]
import { assertFreshBundle } from "./fresh.mjs";
if (!process.env.ENGINE) assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(process.env.ENGINE ? join(HERE, "..", process.env.ENGINE) : join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));

let fails = 0;
const ok = (name, cond, detail = "") => {
  if (!cond) { fails++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
  else console.log(`PASS  ${name}${detail ? " — " + detail : ""}`);
};

const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const years = Number(process.argv[2] ?? 2);

let g = E.firstListings(E.newGame(12007, parcels), parcels, bbls);
ok("no record yet reads 1", !g.dryHist?.length && E.marketAppetite(g) === 1, `appetite ${E.marketAppetite(g)}`);

const series = [];
let bad = 0, t0 = Date.now();
for (let m = 0; m < years * 12 && !g.gameOver; m++) {
  const n0 = g.dryHist?.length ?? 0;
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  const h = g.dryHist ?? [];
  if (h.length !== n0 + 1) bad++;
  const x = h[h.length - 1];
  if (!(x >= 0 && x <= 1)) bad++;
  const a = E.marketAppetite(g);
  const srt = [...h].sort((p, q) => p - q), med = (srt[(srt.length - 1) >> 1] + srt[srt.length >> 1]) / 2;
  if (!(Number.isFinite(a) && a >= 0) || (med > 0 && Math.abs(a - x / med) > 1e-12)) bad++;
  series.push(a);
}
const ms = (Date.now() - t0) / Math.max(1, series.length);
ok("one ratio a month, a share in [0, 1], appetite = latest / expanding median", bad === 0, `${bad} bad of ${series.length} months`);
const q = (p) => { const s = [...series].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
console.log(`appetite over ${years}y: p10 ${q(0.1).toFixed(2)} p50 ${q(0.5).toFixed(2)} p90 ${q(0.9).toFixed(2)}; dry ratio last ${g.dryHist.at(-1)}; ${ms.toFixed(0)} ms/month`);
for (let y = 0; y < years; y++) {
  const row = series.slice(y * 12, y * 12 + 12);
  if (row.length) console.log(`  year ${y + 1}: ${row.map((v) => v.toFixed(2)).join(" ")}`);
}
ok("appetite moves (not a constant)", q(0.9) - q(0.1) > 0.01, `p10 ${q(0.1).toFixed(3)} p90 ${q(0.9).toFixed(3)}`);

// The record rides in the save, so a resumed game reads against the same normal.
const saved = JSON.parse(E.exportSaveText(g)).state;
ok("the save keeps the record", Array.isArray(saved.dryHist) && saved.dryHist.length === g.dryHist.length
  && saved.dryHist.every((v, i) => v === g.dryHist[i]), `${saved.dryHist?.length} of ${g.dryHist.length}`);

console.log(fails ? `\n${fails} FAIL` : "\nall pass");
process.exit(fails ? 1 : 0);
