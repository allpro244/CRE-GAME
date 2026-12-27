// A MAJOR TENANT GOING DARK TAKES THE SCREEN (playtest 2026-12-07): a tenant
// paying a tenth of all the rent you collect raises a "tenant" alert; a
// small one stays a news line (engine-rs/tests/small_fixes.rs).
//
//   pnpm engine && node test/tenant-dark-alert.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const { parcels, bbls } = loadCity(0, E.normalizeParcels);
let g = E.firstListings(E.newGame(44101, parcels, 5_000_000), parcels, bbls);
for (const li of g.listings ?? []) {
  if (!(li.ask > 0 && li.ask < g.cash * 0.9)) continue;
  const r = E.buyListing(g, parcels, li.bbl, "cash");
  if (r.err || !Object.keys(r.s.holdings).length) continue;
  if ((Object.values(r.s.holdings)[0].tenants ?? []).length >= 2) { g = r.s; break; }
}
const h = Object.values(g.holdings)[0];
check(!!h && h.tenants.length >= 2, "own a building with two or more tenants");
if (!h) process.exit(1);
// make the largest tenant insolvent and old enough to fail
const big = [...h.tenants].sort((a, b) => b.sf * b.rentPsf - a.sf * a.rentPsf)[0];
big.startM = g.month - 24;
// (cut loose from the town's books, which would write a sound firm's cash over it)
delete big.fid;
big.fin = { ...(big.fin ?? {}), own: undefined, cash: -1e12 };
g = { ...g, alerts: [] };
g = structuredClone(g);
E.tickLeasing(g, parcels);
const al = (g.alerts ?? []).find((a) => a.kind === "tenant");
check(!!al && al.bbl === h.bbl && al.title.includes(big.name), `the biggest tenant going dark raised a card: ${al?.title ?? "none"}`);
check(!!al?.detail, `with what it costs: ${al?.detail ?? ""}`);
console.log(bad ? `\n${bad} FAILED\n` : "\nall OK\n");
process.exit(bad ? 1 : 0);
