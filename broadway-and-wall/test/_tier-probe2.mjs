import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls } = loadCity(0, E.normalizeParcels);
let g = E.firstListings(E.newGame(12007, parcels, 5e9), parcels, bbls);
for (let m = 0; m < 120; m++) { g = E.advanceMonth(g, parcels, bbls, {}); if (g.gameOver) g = { ...g, gameOver: null, cash: 5e9 }; }
console.log("capFit [loc, cond, spec]:", JSON.stringify(g.econ.capFit));
const specs = {}; let nb = 0;
for (const b in g.built ?? {}) { const r = g.built[b]; if (!r?.bldgArea) continue; nb++; const k = String(r.buildSpec ?? "undef"); specs[k] = (specs[k] ?? 0) + 1; }
console.log("built records", nb, "by spec", JSON.stringify(specs));
const tape = (g.capTape ?? []); const ts = {}; for (const p of tape) { const k = (p.x?.[2] ?? "?").toFixed?.(2) ?? "?"; ts[k] = (ts[k] ?? 0) + 1; }
console.log("cap tape prints by spec feature", JSON.stringify(ts), "n", tape.length);
for (const k of ["office","multifamily","retail","industrial"]) { const bk = g.econ.bands?.[k]; if (bk) console.log(k, "band vac", bk.stock.map((s,i)=> s>0 ? (1-bk.occ[i]/s).toFixed(2) : "-").join(" "), "| rent", bk.rent.map(x=>x.toFixed(2)).join(" ")); }
