// JOINING LOTS MAKES NO MONEY AND LOSES NONE BUT THE FILING. Two riverside lots at $15K joined to a site booked at
// $551K, and two at $1.1M to one at $368K: the site read its best lot's demand on another block's drift, fronted more street than its lots had,
// forgot what they were priced at, and was appraised on the day. It now starts from its lots' own price (month/lots.rs
// resolve_only_on); where it goes from there is engine-rs/tests/landkept.rs.
//
//   RS_TYPED=<dir> node test/joined-land.mjs
import { rsEngine } from "./rs-engine.mjs";
import { makeCity } from "../src/citygen/index.mjs";
const E = await rsEngine();
let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const usd = (n) => `$${Math.round(n).toLocaleString()}`;
let joins = 0, chains = 0, worst = 0, land = 0, shape = 0, demand = 0;

for (const [run, city] of [[12007, 7], [4242, 11], [31337, 23]]) {
  const built = makeCity("somewhere", city, { size: "town", density: "village", streets: "natural" });
  const P = built.parcels, bbls = Object.keys(P), adj = built.adjacency;
  E.normalizeParcels(P);
  let g = E.firstListings(E.newGame(run, P, 20_000_000), P, bbls);
  E.loadTown(P, adj);
  const rec = (g, b) => E.resolveRec(P, g, b);
  let firms = new Set();
  const lot = (g, b) => { const r = rec(g, b); return !!r && r.class === "land" && r.lotArea > 0 && !firms.has(b); };
  // (a lot really bought gives the shape of a deed)
  let deed = null;
  for (let m = 0; m < 12 && !deed; m++) {
    if (m) g = E.advanceMonth(g, P, bbls, adj);
    for (const l of g.listings) if (!deed && lot(g, l.bbl)) { const r = E.buyListing(g, P, l.bbl, "cash", 1); if (!r.err) { g = r.s; deed = g.holdings[l.bbl]; } }
  }
  // (not a lot a firm holds, builds on or is buying)
  firms = new Set([...g.rivals.flatMap((r) => r.bbls), ...Object.keys(g.developments), ...(g.cityPlans ?? []).map((x) => x.bbl), ...(g.cityJobs ?? []).map((x) => x.bbl)]);
  // take vacant lots as if bought at their price; three that touch in a row where there are three
  const sets = [];
  const used = new Set();
  for (const a of bbls) {
    if (sets.length >= 6) break;
    const near = (x) => (adj[x] ?? []).filter((b) => b !== a && !used.has(b) && lot(g, b) && !g.listings.some((l) => l.bbl === b));
    if (used.has(a) || !lot(g, a) || g.holdings[a]) continue;
    const b = near(a)[0]; if (!b) continue;
    const c = near(b).find((x) => x !== b);
    const set = [a, b, ...(c ? [c] : [])];
    set.forEach((x) => used.add(x)); sets.push(set);
  }
  for (const b of sets.flat()) {
    const px = Math.round(E.landValue(rec(g, b), g.econ));
    g.holdings[b] = { ...structuredClone(deed), bbl: b, costBasis: px, assessed: px };
  }
  E.touched?.(g);
  const join = (lots) => {
    const was = lots.map((b) => rec(g, b));
    const v0 = was.reduce((t, r) => t + E.landValue(r, g.econ), 0), n0 = E.netWorth(g, P), c0 = g.cash;
    const r = E.assembleLots(g, P, adj, lots);
    if (r.err) { console.log("      ", lots.join(" "), r.err); return null; }
    g = r.s; joins++;
    const root = lots.find((b) => !g.merged[b]), site = rec(g, root);
    worst = Math.max(worst, Math.abs(E.netWorth(g, P) - n0 - (g.cash - c0)));
    const d = was.map((x) => x.demandScore);
    if (Math.abs(E.landValue(site, g.econ) / v0 - 1) > 1e-3) land++;
    if (site.lotFront > [root, ...Object.keys(g.merged).filter((b) => g.merged[b] === root)].reduce((t, b) => t + (P[b].lotFront || Infinity), 0) + 1e-6) shape++;
    if (Math.abs(site.demandScore - Math.max(...d)) > 1e-6) demand++;
    return root;
  };
  const sites = sets.map((s) => ({ s, root: join(s.slice(0, 2)) })).filter((x) => x.root);
  for (let m = 0; m < 4; m++) {
    // the third lot joins a site that is already one, a season later
    if (m === 3) for (const x of sites) if (x.s[2] && (adj[x.s[2]] ?? []).length) { const r = join([x.root, x.s[2]]); if (r) { x.root = r; chains++; } }
    g = E.advanceMonth(g, P, bbls, adj);
  }
}
check(joins >= 12 && chains >= 3, `${joins} joins, ${chains} of them onto a site already joined`);
check(worst < 2, `net worth moves by the cash paid and nothing else (worst ${usd(worst)})`);
check(land === 0, "the ground is worth that day what the lots were");
check(shape === 0, "a site fronts no more street than its lots did");
check(demand === 0, "a site's demand is its best lot's that day");
console.log(bad ? `\njoined-land: ${bad} failed` : "\njoined-land: ok");
process.exit(bad ? 1 : 0);
