// scratch: how noisy is each quality band's rent swing, and what does it do to a Trophy vs a Standard building?
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, process.env.BUNDLE ?? ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls } = loadCity(0, E.normalizeParcels);
const SEED = Number(process.env.SEED ?? 12007), M = Number(process.env.M ?? 120);
let g = E.firstListings(E.newGame(SEED, parcels, 5e9), parcels, bbls);
const K = ["office", "retail", "industrial", "multifamily"];
const hist = Object.fromEntries(K.map((k) => [k, []]));
for (let m = 0; m < M; m++) {
  g = E.advanceMonth(g, parcels, bbls, {}); if (g.gameOver) g = { ...g, gameOver: null, cash: 5e9 };
  for (const k of K) { const bk = g.econ.bands?.[k]; if (bk) hist[k].push({ rent: [...bk.rent], share: bk.stock.map((s) => s / bk.stock.reduce((a, v) => a + v, 0)) }); }
}
for (const k of K) {
  const h = hist[k].slice(12);
  let line = `${k.padEnd(12)}`;
  const sds = [], ranges = [];
  for (let b = 0; b < 10; b++) {
    const xs = h.filter((x) => x.share[b] > 0.03).map((x) => x.rent[b]);
    if (xs.length < 24) { line += "      -      "; continue; }
    const d = []; for (let i = 1; i < xs.length; i++) d.push(Math.log(xs[i] / xs[i - 1]));
    const sd = Math.sqrt(d.reduce((a, v) => a + v * v, 0) / d.length) * Math.sqrt(12);
    sds.push(sd); ranges.push(Math.max(...xs) / Math.min(...xs));
    line += ` b${b}:${sd.toFixed(2)}/${Math.min(...xs).toFixed(2)}-${Math.max(...xs).toFixed(2)}`;
  }
  console.log(line);
  console.log(`${"".padEnd(12)} mean annualised sd of band swing ${(sds.reduce((a, v) => a + v, 0) / sds.length).toFixed(3)}, mean max/min ${(ranges.reduce((a, v) => a + v, 0) / ranges.length).toFixed(2)}`);
}
