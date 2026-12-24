// RS_TYPED=<typed build> node test/loan-basis.mjs
// The loan desk's two figures the quote does not carry, against the engine: the DSCR a loan must show today (the buying
// quote carries its own, reqDscr), and the value a new loan is sized on (the engine writes it on the loan, origValue).
import assert from "node:assert/strict";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { rsEngine } from "./rs-engine.mjs";
import { loadCity, appWhere } from "./city.mjs";

const E = await rsEngine();
globalThis.__standards = (g) => E.underwritingStandards(g);
const root = fileURLToPath(new URL("../src/", import.meta.url));
const { outputFiles } = await build({ stdin: { contents: `export * from "@/ui/panels/loanBasis"; export { PRODUCTS } from "@/shared/debt";`, resolveDir: root, loader: "ts" },
  bundle: true, platform: "node", format: "esm", write: false, alias: { "@": root },
  plugins: [{ name: "engine", setup(b) {
    b.onResolve({ filter: /iface\/gen\/debt$/ }, (a) => ({ path: a.path, namespace: "engine" }));
    b.onLoad({ filter: /.*/, namespace: "engine" }, () => ({ contents: "export const underwritingStandards = (g) => globalThis.__standards(g);" }));
  } }] });
const { lentOn, minDscrToday, PRODUCTS } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));

const city = loadCity(), { parcels } = city;
const g = E.firstListings(E.newGame(4242, parcels, 500e6, undefined, appWhere(city)), parcels, Object.keys(parcels));
let tests = 0, loans = 0, under = 0;
for (const li of g.listings.filter((l) => parcels[l.bbl].class !== "land").slice(0, 14)) {
  const { s, err } = E.executePurchase(g, parcels, li.bbl, li.ask, "cash", false, 1);
  if (err) continue;
  const h = s.holdings[li.bbl], { quotes, value } = E.refiQuotes(s, parcels, li.bbl);
  for (const q of quotes.filter((x) => x.available && x.maxProceeds > 0)) {
    const p = PRODUCTS.find((x) => x.id === q.id);
    const buy = E.buyQuote(g, parcels, li.bbl, li.ask, q.id, 1);
    if (p.minDSCR === q.minDSCR && buy.reqDscr > 0) { assert.ok(Math.abs(minDscrToday(s, q, h) - buy.reqDscr) < 1e-9, `${li.bbl} ${q.id}: ${minDscrToday(s, q, h)} ${buy.reqDscr} ${h.condition}`); tests++; }
    const less = lentOn(s, h, q, value) < value - 1;
    if (less ? under >= 5 : loans - under >= 5) continue;
    const r = E.refinance(s, parcels, li.bbl, q.id, 1), loan = r.s?.holdings[li.bbl]?.loan;
    if (r.err || !loan) continue;
    assert.ok(Math.abs(loan.origValue - lentOn(s, h, q, value)) < 1, `${li.bbl} ${q.id}: ${loan.origValue} against ${lentOn(s, h, q, value)}`);
    loans++;
    if (loan.origValue < value - 1) under++;
  }
}
assert.ok(tests > 10 && loans > 5 && under > 0, JSON.stringify({ tests, loans, under }));
console.log("The loan desk's minimum DSCR and value are the engine's", { tests, loans, under });
