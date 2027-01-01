// ONE ANSWER PER NUMBER ON THE MONEY PAGES (src/ui/deedMarks.ts, src/ui/lenderQuote.ts), on the saved games in
// engine-rs/regress, asked of the real engine: your debt and assets on the Competitors table are the balance sheet's,
// a building shared with your fund is split the same way everywhere, a building's rent on the lists is its own page's,
// and a lender is quoted by its cheapest open loan.
//
//   node test/money-pages.mjs
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { typedDir } from "./rs-engine.mjs";

const bundle = await build({
  stdin: { contents: `export * from "@/ui/deedMarks"; export * from "@/ui/lenderQuote"; export { install, ifaceState } from "@/iface/runtime";
    export { buildBalanceSheet } from "@/iface/gen/books"; export { readMemo } from "@/ui/panels/PropertyOverview"; export { resolveRec } from "@/iface/gen/value";
    export { PRODUCTS } from "@/shared/debt"; export { onIncome, sheetTerms, windowOpen } from "@/iface/gen/debt";`, resolveDir: ".", loader: "ts" },
  alias: { "@": "./src" }, platform: "node", format: "esm", bundle: true, write: false, loader: { ".css": "empty" },
  define: { "import.meta.env": "{}" }, logLevel: "error",
  // the page's workers and the old map's drawing mean nothing here
  plugins: [{ name: "workers", setup(b) {
    b.onResolve({ filter: /\?worker/ }, () => ({ path: "worker", namespace: "none" }));
    b.onLoad({ filter: /.*/, namespace: "none" }, () => ({ contents: "export default class {}" }));
    b.onResolve({ filter: /^maplibre-gl/ }, () => ({ path: "map", namespace: "nomap" }));
    b.onLoad({ filter: /.*/, namespace: "nomap" }, () => ({ contents: "module.exports = {}" }));
  } }],
  banner: { js: `globalThis.window ??= globalThis; globalThis.location ??= { search: "", href: "http://x/" }; globalThis.addEventListener ??= () => {};
    globalThis.document ??= { addEventListener() {}, removeEventListener() {} };
    globalThis.localStorage ??= { getItem: () => null, setItem() {} }; globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });` },
});
const dir = mkdtempSync(join(tmpdir(), "bw-money-")), file = join(dir, "page.mjs");
writeFileSync(file, bundle.outputFiles[0].contents);
const R = await import(pathToFileURL(file).href);
rmSync(dir, { recursive: true, force: true });
const E = createRequire(import.meta.url)(join(typedDir(), "engine_rs.js"));
const load = (name) => gunzipSync(readFileSync("engine-rs/regress/" + name)).toString();
const parcels = JSON.parse(load("town0.parcels-6a0d2a4c.json.gz")), adjacency = JSON.parse(load("town0.adjacency.json.gz"));
R.install(E, { parcels: () => parcels, adjacency: () => adjacency, cuts: () => 0 });
const near = (a, b, what, by = 3) => assert.ok(Math.abs(a - b) <= by, `${what}: ${Math.round(a)} against ${Math.round(b)}`);
const games = Object.fromEntries(readdirSync("engine-rs/regress").filter((f) => f.endsWith(".state.json.gz")).map((f) => [f.slice(-18, -14), JSON.parse(load(f))]));

/** What every page says of one game, checked against the others. */
function check(name, s) {
  R.ifaceState(s);
  const b = R.buildBalanceSheet(s, parcels), own = R.ownSheet(s, parcels, b), others = R.othersDebt(s, parcels);
  const deeds = Object.values(s.holdings).map((h) => ({ h, d: R.deedSheet(s, parcels, h.bbl), rec: R.resolveRec(parcels, s, h.bbl) }));
  const all = deeds.reduce((a, x) => a + x.d.debt, 0) + s.loc.balance;
  // Competitors' row is the Debt page's "your part" and Books' net worth
  near(own.debt, all - others.fund - others.partner, `${name}: your debt, off Books and off the loans`);
  const bills = (s.leasingPayables ?? []).reduce((a, x) => a + x.amount, 0);
  near(own.assets + b.cash - own.debt - b.deposits - bills, b.equity, `${name}: your assets and cash less your debt are your net worth`);
  near(b.equity, b.nwEngine, `${name}: the balance sheet's net worth`);
  // a building's rent on Leasing, Portfolio and Markets is the rent on its own page
  let rents = 0;
  for (const { h, rec } of deeds) {
    if (!(rec?.bldgArea > 0) || rec.class === "land" || h.groundLeased || s.developments[h.bbl]) continue;
    const memo = R.readMemo(s, parcels, rec, h.bbl), roll = R.rollRead(s, rec, h);
    if (memo.inPlaceRent === null) { assert.equal(roll.leasedSf, 0, `${name}: nothing leased`); continue; }
    near(roll.psf, memo.inPlaceRent, `${name} ${rec.address}: rent in place`, 0.011);
    near(roll.mktPsf, memo.marketOnLet, `${name} ${rec.address}: market rent`, 0.011);
    rents++;
  }
  return { others, deeds, own, rents };
}

/** What a lender asks, its terms on each loan it has open, on one kind of building: the page's, else an apartment lender's is apartments and any other's an office. */
const asks = (s, l, use) => R.PRODUCTS.filter((p) => p.lender === l.name && !p.mezz && R.windowOpen(s, p) && R.onIncome(p) && (!use || !p.classes || p.classes.includes(use)))
  .map((p) => R.sheetTerms(s, p, use ?? p.classes?.[0] ?? "office", "standard"));

let rents = 0, jobs = 0, quotes = 0, choices = 0;
for (const [name, s] of Object.entries(games)) {
  const r = check(name, s);
  rents += r.rents;
  assert.deepEqual(r.others, { fund: 0, partner: 0 }, `${name}: no fund, so every loan is yours`);
  for (const { h, d } of r.deeds) if (s.developments[h.bbl]) { jobs++; assert.ok(d.cost > h.costBasis, `${name}: the money in a job is in its cost`); }
  for (const l of s.lenders) {
    if (!R.lenderQuote(s, l)) continue;
    quotes++;
    for (const use of [undefined, "office", "retail", "multifamily", "industrial"]) {
      const q = R.lenderQuote(s, l, use), terms = asks(s, l, use), on = use ?? "any building";
      if (!q || q.land) { assert.deepEqual(terms, [], `${name}: ${l.name} has a loan open on ${on}, so it is quoted by one`); if (!q) continue; }
      assert.ok(q.rate > 0 && q.ltv > 0 && q.ltv < 1 && q.words, `${name}: ${l.name}'s loan on ${on}`);
      if (q.land) continue;
      // cheapest all in: with its points, a rate cap, your guarantee and the principal it has you pay
      const least = Math.min(...terms.map((t) => t.allInPct));
      assert.equal(q.allIn, least, `${name}: ${l.name} is quoted by its cheapest loan on ${on}`);
      assert.ok(terms.some((t) => t.allInPct === least && t.ratePct === q.rate), `${name}: ${l.name}'s rate on ${on} is that loan's`);
      if (Math.max(...terms.map((t) => t.allInPct)) > least) choices++;
    }
  }
}
assert.ok(rents >= 3 && jobs >= 1 && quotes >= 20 && choices >= 20, `rents ${rents}, jobs ${jobs}, lenders ${quotes}, with a dearer loan too ${choices}`);

// a live fund that owns one building whole and half of another: its part is out of your debt and in its own
const s = structuredClone(games.m012), [whole, half] = Object.values(s.holdings).filter((h) => h.loan);
const old = games.m060.fund;
s.fund = { ...old, settled: undefined, cash: 100_000 };
delete s.fund.settled;
whole.fundOwned = true; half.fundShare = 0.5;
const f = check("with a fund", s);
near(f.others.fund, whole.loan.balance + half.loan.balance / 2, "the fund's part of the debt");
console.log(`money-pages: ok, ${Object.keys(games).length} games and one with a fund, ${rents} rents, ${quotes} lenders`);
