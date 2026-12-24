// RS_TYPED=<typed build> node test/seeker-fit.mjs
// Two figures the buying page works out before you own a building, against the engine's own once you do: how many of the
// tenants looking fit its empty space (leaseOutlook), and what its worn parts cost to replace now (partSchedule).
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { fileURLToPath } from "node:url";
import { rsEngine } from "./rs-engine.mjs";
import { loadCity, appWhere } from "./city.mjs";

const root = fileURLToPath(new URL("../src/", import.meta.url));
const { outputFiles } = buildSync({ stdin: { contents: `export { seekersFit } from "@/ui/panels/seekerFit";`, resolveDir: root, loader: "ts" },
  bundle: true, platform: "node", format: "esm", write: false, alias: { "@": root } });
const { seekersFit } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));

const E = await rsEngine();
const city = loadCity(), { parcels } = city;
const where = appWhere(city);
let spaces = 0, partly = 0, worn = 0;
for (const seed of [4242, 12007]) {
  const g = E.firstListings(E.newGame(seed, parcels, 500e6, undefined, where), parcels, Object.keys(parcels));
  const homes = [];
  for (const li of g.listings.slice(0, 40)) {
    const rec = E.resolveRec(parcels, g, li.bbl);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0) || li.ask > g.cash * 0.9) continue;
    const ip = E.inPlace(rec, g, li.bbl, li.ask);
    if (!ip.h) continue;
    const uses = ["office", "retail", "industrial"].map((u) => ({ u, vacant: E.useVacantSf(rec, ip.h, u, g.month) })).filter((x) => x.vacant >= 1);
    homes.push({ li, uses, due: E.partSchedule(g, rec, ip.h, 0, 0).reduce((a, r) => a + r.cost, 0) });
  }
  // a purchase is the slow part: the smallest and the largest empty spaces, and two worn buildings that are full
  const empty = homes.filter((x) => x.uses.length).sort((a, b) => a.uses[0].vacant - b.uses[0].vacant);
  const pick = [...new Set([...empty.slice(0, 6), ...empty.slice(-6), ...homes.filter((x) => !x.uses.length && x.due > 0).slice(0, 2)])];
  for (const { li, uses, due } of pick) {
    const { s, err } = E.executePurchase(g, parcels, li.bbl, li.ask, "cash", false, 1);
    if (err) continue;
    const owned = E.resolveRec(parcels, s, li.bbl);
    assert.equal(E.partSchedule(s, owned, s.holdings[li.bbl], 0, 0).reduce((a, r) => a + r.cost, 0), due, `${li.bbl}: replacements due`);
    if (due > 0) worn++;
    for (const { u, vacant } of uses) {
      const o = E.leaseOutlook(s, parcels, li.bbl, u);
      if (!o) continue;
      const fit = seekersFit(g, li.bbl, u, vacant);
      assert.equal(fit, o.fit, `${li.bbl} ${u} ${vacant} sf`);
      spaces++;
      if (fit < o.looking) partly++;
    }
  }
}
assert.ok(spaces >= 8 && partly > 0 && worn > 0, JSON.stringify({ spaces, partly, worn }));
console.log("Buying page fit and replacements match the building's own page", { spaces, partly, worn });
