// THE CLOSING GATES READ THE MANDATE'S PLAN, AND THE FRAME PICK IS AN ARGMAX (step 6.15).
//
//   pnpm engine && node test/closing-gates.mjs
//
//  1. misreadPp and deployPressure are gone;
//  2. hasPlanAt is "its best plan's value reaches the price" (plans.ts firmLimit);
//  3. rivalCanClose refuses a price over the firm's own number;
//  4. with nobody named, rivalBuys sells only a frame, and draws nothing.
import { fixtureEngine } from "./fixture-engine.mjs";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const ok = (c, msg) => { console.log(`  ${c ? "OK  " : "FAIL"}  ${msg}`); if (!c) bad++; };

const SRC = join(HERE, "../engine-rs/src");
const engine = readdirSync(SRC, { recursive: true }).filter((f) => f.endsWith(".rs")).map((f) => readFileSync(join(SRC, f), "utf8")).join("\n");
ok(/fn has_plan_at\b/.test(engine) && !/fn (misread_pp|deploy_pressure)\b/.test(engine), "misreadPp and deployPressure are gone");

const g = E.firstListings(E.newGame(4242, parcels), parcels, bbls);
const recs = E.reading(g, () => bbls.map((b) => E.resolveRec(parcels, g, b)).filter((r) => r && r.class !== "land" && r.bldgArea > 5000 && !E.ownerOf(g, r.bbl)));
let tried = 0, agree = 0, over = 0, refused = 0;
E.reading(g, () => {
for (const r of E.livingRivals(g).filter((x) => !x.builderProf)) {
  for (const rec of recs.slice(0, 40)) {
    const li = g.listings.find((l) => l.bbl === rec.bbl);
    const view = E.dealView(g, rec, rec.bbl, 1_000_000, li?.cond, li?.condIdx);
    const max = E.firmLimit(g, parcels, r, rec, view)?.max ?? 0;
    if (!(max > 0)) continue;
    const viewAt = (px) => E.firmLimit(g, parcels, r, rec, E.dealView(g, rec, rec.bbl, px, li?.cond, li?.condIdx))?.max ?? 0;
    const lo = Math.round(viewAt(max * 0.5) * 0.5), hi = Math.round(viewAt(max * 2) * 2);
    tried++;
    if (E.hasPlanAt(g, parcels, r, rec, lo) === (viewAt(lo) >= lo) && E.hasPlanAt(g, parcels, r, rec, hi) === (viewAt(hi) >= hi)) agree++;
    if (!E.hasPlanAt(g, parcels, r, rec, hi)) { over++; if (!E.rivalCanClose(g, parcels, r, rec, hi)) refused++; }
    if (tried >= 60) break;
  }
  if (tried >= 60) break;
}
});
ok(tried > 0 && agree === tried, `hasPlanAt is the plan's value against the price (${agree} of ${tried})`);
ok(over > 0 && refused === over, `rivalCanClose refuses a price over the firm's number (${refused} of ${over})`);

{
  const s = structuredClone(g);
  const rec = recs.find((r) => !(s.cityJobs ?? []).some((j) => j.bbl === r.bbl));
  const before = JSON.stringify(s.streams ?? s.rng ?? null);
  ok(E.rivalBuys(s, parcels, rec, 1_000_000) === null, "with nobody named, a building that is not a frame is not sold");
  ok(JSON.stringify(s.streams ?? s.rng ?? null) === before, "and nothing was drawn");
}

console.log(bad ? `\n${bad} failed` : "\nall passed");
process.exit(bad ? 1 : 0);
