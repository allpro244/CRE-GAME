// A/B TWO ENGINE BUNDLES ON THE SAME GAMES: a hash of the state after every month, so a refactor that must not move a
// number (a memo moved onto the state, say) can be shown not to. Build each bundle (pnpm engine) and copy it aside.
//   node tools/state-ab.mjs <bundle.mjs> <seed> <months> [--sales] [--drop k1,k2]
// --sales: the player buys built deeds every third month and lists them with a standing instruction (accept at or
// over half the cost), so its broker takes firms' offers mid-month (actions.ts applySaleInstructions, adoptState).
// --drop: top-level state keys left out of the hash (keys the change adds). Prints the hashes, then the sales count.
const argv = process.argv.slice(2);
const [bundle, seed, months] = [argv[0], Number(argv[1]), Number(argv[2])];
const sales = argv.includes("--sales");
const di = argv.indexOf("--drop");
const drop = new Set(di >= 0 ? argv[di + 1].split(",") : []);
const E = await import(new URL(bundle, `file://${process.cwd()}/`).href);
const { loadCity, appWhere } = await import("../test/city.mjs");
const crypto = await import("node:crypto");
const city = loadCity(0, E.normalizeParcels);
const { parcels, bbls, adjacency } = city;
let g = E.firstListings(E.newGame(seed, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls);
const out = [];
let accepted = 0;
for (let m = 0; m < months; m++) {
  if (sales && m % 3 === 0) {
    const lis = g.listings.filter((l) => { const r = E.resolveRec(parcels, g, l.bbl); return r && r.class !== "land" && r.bldgArea > 0 && l.ask < g.cash * 0.15; }).slice(0, 2);
    for (const l of lis) { const pr = E.executePurchase(g, parcels, l.bbl, l.ask, "cash", false, 1); if (!pr.err) g = pr.s; }
    for (const b of Object.keys(g.holdings)) {
      const h = g.holdings[b];
      if (h.sale) continue;
      const r = E.listForSale(g, parcels, b, Math.round(h.costBasis * 0.95), "quiet", { acceptAtOrAbove: Math.round(h.costBasis * 0.5) });
      if (!r.err) g = r.s;
    }
  }
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  accepted += g.news.filter((x) => x.q === g.month && /accepted .* on your standing instruction/.test(x.text)).length;
  const rest = Object.fromEntries(Object.entries(g).filter(([k]) => !drop.has(k)));
  out.push(crypto.createHash("sha1").update(JSON.stringify(rest)).digest("hex").slice(0, 10));
}
console.log(out.join(" "));
if (sales) console.log(`accepted on the standing instruction: ${accepted}`);
