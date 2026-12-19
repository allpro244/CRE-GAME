// AUTO-LEASE ONLY SPACE UNDER A SIZE (owner, 2026-12-11: "an autoleasing
// mechanic that says it will auto lease any space under x sqft").
//
// AutoCaps.maxSf: the team signs only letters for less than that many square
// feet; a letter for that much or more is referred to the owner (it stays on
// the desk, `referred`), as a major lease always is. Checked on real letters
// in several towns:
//
//   1. each letter tried with the limit at its own size (referred, nothing
//      signed) and just above it (the team deals with it as it would with no
//      limit: never referred unless it is a major lease);
//   2. a year on auto with a 5,000 sf limit: no lease of 5,000 sf or more is
//      signed by the team, and some smaller ones are (so the run can fail).
//
//   node test/autolease-size-limit.mjs
import {creditEngine} from "./credit-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await creditEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const ok = (c, msg) => { console.log(`  ${c ? "OK  " : "FAIL"} ${msg}`); if (!c) bad++; };
const fresh = (before, after, bbl) => {
  const was = new Set((before.holdings[bbl]?.tenants ?? []).map((t) => `${t.name}|${t.startM}|${t.sf}`));
  return (after.holdings[bbl]?.tenants ?? []).filter((t) => !was.has(`${t.name}|${t.startM}|${t.sf}`));
};

let letters = 0, atRef = 0, atSigned = 0, aboveRef = 0, aboveMajor = 0, yearSmall = 0, yearBig = 0, yearRef = 0;
const LIMIT = 5_000;
for (const run of [0, 1, 2]) {
  const { parcels, bbls, adjacency, seed } = loadCity(run, E.normalizeParcels);
  let g = E.newGame(seed, parcels);
  g = E.firstListings(g, parcels, bbls);
  g.cash = 5e8; E.touched(g);
  const held = [];
  for (const l of [...g.listings]) {
    const r = E.resolveRec(parcels, g, l.bbl);
    if (!r || !["office", "retail", "industrial"].includes(r.class) || held.length >= 8) continue;
    const b = E.buyListing(g, parcels, l.bbl, "cash", 1);
    if (!b.err && b.s.holdings[l.bbl]) { g = b.s; held.push(l.bbl); }
  }
  for (const bbl of held) { const h = g.holdings[bbl]; h.tenants = []; if (h.occ !== undefined) h.occ = 0; }
  if(!held.length) throw Error("no leases to test for "+seed);
  E.touched(g);

  // 1. each letter, limit at its size and just above it
  for (let m = 0; m < 12; m++) {
    if (g.gameOver) g = { ...g, gameOver: null, cash: 5e8 };
    g = E.advanceQuarter(g, parcels, bbls, adjacency);
    for (const loi of (g.lois ?? []).filter((l) => held.includes(l.bbl) && l.kind === "new")) {
      const rec = E.resolveRec(parcels, g, loi.bbl);
      for (const at of [true, false]) {
        let t = structuredClone(g);
        t.lois = t.lois.filter((l) => l.id === loi.id);
        t = E.setAutoCaps(t, parcels, { maxSf: at ? loi.sf : loi.sf + 1 });
        const before = t;
        t = E.setAutoLease(t, parcels, loi.bbl, true);
        const ref = !!t.lois.find((l) => l.id === loi.id)?.referred;
        const got = fresh(before, t, loi.bbl).length;
        if (at) { atRef += ref ? 1 : 0; atSigned += got; }
        else if (ref) { if (E.qaRead("majorLease",rec.bbl,loi)) aboveMajor++; else aboveRef++; }
      }
      letters++;
    }
    for (const l of [...(g.lois ?? [])]) if (held.includes(l.bbl)) { const r = E.respondLOI(g, parcels, l.id, "decline"); if (r?.s && !r.err) g = r.s; }
  }

  // 2. a year on auto, limit 5,000 sf
  g = E.setAutoCaps(g, parcels, { maxSf: LIMIT });
  for (const bbl of held) g = E.setAutoLease(g, parcels, bbl, true);
  for (let m = 0; m < 12; m++) {
    if (g.gameOver) g = { ...g, gameOver: null, cash: 5e8 };
    const before = g;
    g = E.advanceQuarter(g, parcels, bbls, adjacency);
    for (const bbl of held) for (const t of fresh(before, g, bbl)) { if (t.sf >= LIMIT) { yearBig++; console.log(`    signed over the limit: ${t.name} ${t.sf} sf`); } else yearSmall++; }
    yearRef += (g.lois ?? []).filter((l) => held.includes(l.bbl) && l.referred && l.sf >= LIMIT).length;
    // the owner declines what was referred, so the next letters come
    for (const l of [...(g.lois ?? [])]) if (held.includes(l.bbl) && l.referred) { const r = E.respondLOI(g, parcels, l.id, "decline"); if (r?.s && !r.err) g = r.s; }
  }
  process.stderr.write(`town ${run} done\n`);
}
ok(letters > 0, `letters tried: ${letters}`);
ok(atRef === letters && atSigned === 0, `with the limit at the letter's size, every one is referred to you (${atRef} of ${letters}) and none signed (${atSigned})`);
ok(aboveRef === 0, `with the limit just above it, none is referred for size (${aboveRef}; ${aboveMajor} major leases referred as always)`);
ok(yearSmall > 0 && yearBig === 0, `a year on auto under ${LIMIT.toLocaleString()} sf: ${yearSmall} smaller leases signed, ${yearBig} at or over the limit; ${yearRef} referred to you`);
console.log(bad ? `autolease-size-limit: ${bad} FAILED` : "autolease-size-limit: OK");
process.exit(bad ? 1 : 0);
