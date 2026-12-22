// AUTO-LEASE NEVER SIGNS UNDER MARKET RENT, WHEN TOLD (owner, 2026-12-11: "make
// sure your team doesn't sign leases under market rent, not net effective
// rent, but market rent").
//
// AutoCaps.mkt is a floor on the FACE rent: with it on, the team signs no
// letter whose rent is under the space's market rent (leasing.ts
// autoMarketFloor, the "market" the letter shows), however well it nets
// after free rent and fit-out. A letter under it is countered once at market
// and passed if the tenant will not come up. Checked on real letters, in
// several towns:
//
//   1. a letter under market with no free rent or fit-out: with the floor off
//      the team signs it under market at least once (so the test can fail);
//      with the floor on, nothing is ever signed under market;
//   2. over the next year of letters with the floor on, every lease the team
//      signs is at or over market rent.
//
//   pnpm engine && node test/autolease-market-floor.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
process.env.BW_SIZE ??= "hamlet";   // the smallest town: the floor is the same rule in every size

let bad = 0;
const ok = (c, msg) => { console.log(`  ${c ? "OK  " : "FAIL"} ${msg}`); if (!c) bad++; };
const signedNew = (before, after, bbl) => {
  const was = new Set((before.holdings[bbl]?.tenants ?? []).map((t) => `${t.name}|${t.startM}|${t.sf}`));
  return (after.holdings[bbl]?.tenants ?? []).filter((t) => !was.has(`${t.name}|${t.startM}|${t.sf}`));
};

let offUnder = 0, onUnder = 0, onSigned = 0, letters = 0, yearSigned = 0, yearUnder = 0;
for (const run of [0, 1, 2]) {
  const { parcels, bbls, adjacency, seed } = loadCity(run, E.normalizeParcels);
  let g = E.newGame(seed, parcels);
  g = E.firstListings(g, parcels, bbls);
  g.cash = 5e8;
  const held = [];
  for (const l of [...g.listings]) {
    const r = E.resolveRec(parcels, g, l.bbl);
    if (!r || !["office", "retail", "industrial"].includes(r.class) || held.length >= 8) continue;
    const b = E.buyListing(g, parcels, l.bbl, "cash", 1);
    if (!b.err) { g = b.s; held.push(l.bbl); }
  }
  for (const bbl of held) { const h = g.holdings[bbl]; h.tenants = []; if (h.occ !== undefined) h.occ = 0; }

  // 1. letters as they arrive, auto off; each tried both ways at 95% of market, no package
  for (let m = 0; m < 12; m++) {
    if (g.gameOver) g = { ...g, gameOver: null, cash: 5e8 };
    g = E.advanceQuarter(g, parcels, bbls, adjacency);
    for (const loi of (g.lois ?? []).filter((l) => held.includes(l.bbl) && l.kind === "new")) {
      const rec = E.resolveRec(parcels, g, loi.bbl);
      const mkt = E.autoMarketFloor(rec, g, g.holdings[loi.bbl], loi);
      for (const floor of [false, true]) {
        let t = structuredClone(g);
        // just this letter on the desk
        t.lois = t.lois.filter((l) => l.id === loi.id);
        Object.assign(t.lois[0], { rentPsf: +(mkt * 0.95).toFixed(2), freeM: 0, tiPsf: 0 });
        t = E.setAutoCaps(t, parcels, floor ? { mkt: true } : {});
        const before = t;
        t = E.setAutoLease(t, parcels, loi.bbl, true);
        const got = signedNew(before, t, loi.bbl);
        const under = got.filter((x) => x.rentPsf + 0.005 < mkt);
        if (floor) { onUnder += under.length; onSigned += got.length; } else offUnder += under.length;
      }
      letters++;
    }
    for (const l of [...(g.lois ?? [])]) if (held.includes(l.bbl)) { const r = E.respondLOI(g, parcels, l.id, "decline"); if (r?.s && !r.err) g = r.s; }
  }

  // 2. a year with the floor on and every building on auto
  g = E.setAutoCaps(g, parcels, { mkt: true });
  for (const bbl of held) g = E.setAutoLease(g, parcels, bbl, true);
  for (let m = 0; m < 12; m++) {
    if (g.gameOver) g = { ...g, gameOver: null, cash: 5e8 };
    const before = g;
    const marks = Object.fromEntries(held.map((bbl) => [bbl, null]));
    g = E.advanceQuarter(g, parcels, bbls, adjacency);
    for (const bbl of held) {
      const rec = E.resolveRec(parcels, g, bbl);
      for (const t of signedNew(before, g, bbl)) {
        if (t.startM < g.month - 1) continue;
        yearSigned++;
        // market as the month's desk read it: the month before or after, whichever is lower
        const mk = Math.min(E.autoMarketFloor(rec, before, before.holdings[bbl], t), E.autoMarketFloor(rec, g, g.holdings[bbl], t));
        if (t.rentPsf + 0.01 < mk) { yearUnder++; console.log(`    under: ${rec.address} ${t.name} $${t.rentPsf} vs market $${mk.toFixed(2)}`); }
      }
      void marks;
    }
  }
  process.stderr.write(`town ${run} done\n`);
}
ok(letters > 0, `letters tried both ways: ${letters}`);
ok(offUnder > 0, `with the floor off the team signs under market (${offUnder} of ${letters})`);
ok(onUnder === 0, `with the floor on it signs none under market (${onUnder}; ${onSigned} signed at or over market after a counter)`);
ok(yearSigned > 0 && yearUnder === 0, `a year on auto with the floor: ${yearSigned} leases signed, ${yearUnder} under market`);
console.log(bad ? `autolease-market-floor: ${bad} FAILED` : "autolease-market-floor: OK");
process.exit(bad ? 1 : 0);
