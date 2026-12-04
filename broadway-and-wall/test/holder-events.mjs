// WHAT A HOLDER'S PEOPLE'S DEATHS DO (holderEvents.ts; step 8 PRs 8.08-8.11).
//
// A town run for a few years: every death on the register falls in its month
// and is applied once; a couple's first death steps half the basis up, a last
// death opens an estate on its statutory clock, the estate distributes in
// kind on its date (heirs keep, buy each other out, or sell), a general
// partner's death owes its estate a §73 payout. The deeds the events put on
// the market carry their reasons, and every dated need is paid or carried.
//
//   pnpm engine && node test/holder-events.mjs [months]
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const MONTHS = Number(process.argv[2] ?? 48);

const loaded = loadCity(0, E.normalizeParcels);
const P = loaded.parcels;
let g = E.firstListings(E.newGame(7919, P), P, loaded.bbls);
const reasons = {};
const seenListing = new Set();
let t0 = performance.now();
for (let m = 0; m < MONTHS; m++) {
  g = E.advanceMonth(g, P, loaded.bbls);
  for (const l of g.listings) {
    if (seenListing.has(l.bbl + ":" + l.listedM)) continue;
    seenListing.add(l.bbl + ":" + l.listedM);
    if (["buyout", "windup", "trust", "estate"].includes(l.reason)) reasons[l.reason] = (reasons[l.reason] ?? 0) + 1;
  }
}
const ms = (performance.now() - t0) / MONTHS;
const HL = g.holderLife ?? {};
const ids = Object.keys(HL);
let deaths = 0, stepped = 0, estates = 0, done = 0, gens = 0, reviews = 0, needs = 0, dissolved = 0;
for (const id of ids) {
  const x = HL[id];
  deaths += (x.applied ?? []).filter((a) => a.startsWith("d")).length;
  stepped += Object.keys(x.stepped ?? {}).length;
  if (x.estate) { estates++; if (x.estate.doneM !== undefined) done++; }
  if (x.gen > 0) gens++;
  if (x.reviewM !== undefined) reviews++;
  needs += (x.needs ?? []).length;
  if (x.dissolvedM !== undefined) dissolved++;
}
console.log(`  ${MONTHS} months at ${ms.toFixed(0)} ms/month: ${ids.length} holders with events, ${deaths} deaths applied, ${stepped} deeds stepped up, ${estates} estates (${done} distributed), ${gens} new generations, ${reviews} review events, ${dissolved} partnerships dissolved, ${needs} sums still owed`);
console.log(`  event listings by reason: ${JSON.stringify(reasons)}`);
check(deaths > 0, "deaths on the register are applied");
check(stepped > 0, "a death steps deeds' basis up");
check(estates > 0, "a last death opens an estate");
// every estate's clock is the statute's
let clockBad = 0;
for (const id of ids) {
  const e = HL[id].estate;
  if (!e) continue;
  if (e.lettersM !== e.diedM + 3 || e.taxDueM !== e.diedM + 9 || e.distM !== Math.max(e.lettersM + 7, e.taxDueM)) clockBad++;
  if (e.doneM !== undefined && e.doneM < e.distM) clockBad++;
}
check(clockBad === 0, "estates run letters +3, the §6075 return +9, distribution after SCPA 1802's seven months");
// a stepped basis is what the floor reads
{
  let ok = 0, tried = 0;
  for (const id of ids) for (const bbl of Object.keys(HL[id].stepped ?? {})) {
    const h = E.holderOf(g, P, bbl);
    if (!h || h.id !== id) continue;
    const rec = E.resolveRec(P, g, bbl);
    if (!rec) continue;
    tried++;
    const b = E.holderBasis(g, rec, bbl, h, E.deedValueNow(g, rec, bbl));
    const sale = E.lastSale(g, bbl);
    if (sale && sale.m > HL[id].stepped[bbl].m) { ok++; continue; }
    if (b.B === HL[id].stepped[bbl].B) ok++;
    if (tried > 200) break;
  }
  check(tried === 0 || ok === tried, `holderBasis reads the stepped basis (${ok}/${tried})`);
}
// the dice no longer exit families and estates
check(!Object.keys(g.holderExit ?? {}).some((id) => { const h = E.register(g, P).find((x) => x.id === id); return h && (h.kind === "local" || h.kind === "estate") && g.holderExit[id] > 0; }),
  "no family or estate exits by the dice");
console.log(bad ? `\nFAIL — ${bad}` : "\nPASS");
process.exit(bad ? 1 : 0);
