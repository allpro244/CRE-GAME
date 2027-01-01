// A FIRM'S LAND CONTRACT RUNS THREE MONTHS, AS YOURS DOES (engine-rs/src/month/landclose.rs).
//
//   node test/land-contract.mjs [months]
//
// A firm that signs for a building site pays the owner a deposit and buys the site within three months or walks from it
// (the deposit stays with the owner). It breaks ground the month it buys. No lot stays promised to a firm that has not bought it for longer than that: not one of several it is putting
// together, not one signed before the game opened, not one in a save from when a contract ran until the ground broke.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
const MONTHS = Number(process.argv[2] ?? 48), WINDOW = 3;
let fails = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) fails++; };
const id = (p) => `${p.bbl}:${p.firmId}:${p.decidedM}`;
/** The lots a plan has promised and its firm has not bought. */
const promised = (g) => {
  const owner = new Map(g.rivals.flatMap((r) => r.bbls.map((b) => [b, r.id])));
  return (g.cityPlans ?? []).flatMap((p) => [p.bbl, ...(p.assemble ?? [])].filter((b) => owner.get(b) !== p.firmId).map((bbl) => ({ bbl, p, age: g.month - p.decidedM })));
};
const signed = new Map(), bought = new Set();
let starts = 0, dropped = 0, built = 0, depBad = 0, unpaid = 0, longest = 0, months = 0, towns = 0, sample = null;
// one town after another until each thing asked about has happened: which firms build, and where, moves with every change to them
for (const seed of [12007, 4242, 88117, 777]) {
  if (bought.size && built && starts && sample) break;
  towns++;
  const key = (p) => `${seed}:${id(p)}`;
  let g = E.firstListings(E.newGame(seed, parcels), parcels, bbls), lastM = -Infinity;
  for (let m = 0; m <= MONTHS; m++, months++) {
    const open = promised(g), waiting = new Set(open.map((x) => id(x.p)));
    for (const x of open) longest = Math.max(longest, x.age);
    for (const p of g.cityPlans ?? []) {
      const k = key(p), c = p.contract;
      if (!signed.has(k)) {
        signed.set(k, p);
        if (p.decidedM > 0 && c && !(c.deposit > 0)) depBad++;
        if (c && waiting.has(id(p)) && c.price > c.limit + 1) depBad++;
      }
      // bought and not started yet: the whole price paid, nobody left to pay, the neighbours part of the lot
      if (!waiting.has(id(p))) { bought.add(k); if (!c || c.deposit !== c.price || c.holder || p.assemble) unpaid++; }
    }
    if (!sample && g.month > 6 && open.some((x) => x.p.contract?.holder && x.age === 1)) sample = structuredClone(g);
    if (m === MONTHS) break;
    // the sites each firm was waiting to buy (a lot its owner or lender has put up for sale can come to the firm another way)
    const due = (g.cityPlans ?? []).filter((p) => waiting.has(id(p)) && p.contract && !g.listings.some((l) => l.bbl === p.bbl));
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
    for (const p of due) {
      const r = g.rivals.find((x) => x.id === p.firmId && x.bbls.includes(p.bbl));
      if (!r) continue;
      // bought this month, and as a rule started the same month: it stands in the firm's books at the price signed, and where
      // neighbors were joined to it, at theirs too and what the lawyers charged
      const joined = (p.contract.lots ?? []).filter((l) => g.merged?.[l.bbl]), price = joined.reduce((a, l) => a + l.price, p.contract.price), cost = r.costOf?.[p.bbl];
      bought.add(key(p));
      if (!(joined.length || p.assemble?.some((k) => g.merged?.[k]) ? cost >= price : Math.abs(cost - price) <= 1)) unpaid++;
      if ((g.cityJobs ?? []).some((j) => j.bbl === p.bbl && j.firmId === p.firmId)) built++;
    }
    let top = lastM;
    for (const o of g.econ.planOutcomes ?? []) if (o.m > lastM) { o.started ? starts++ : dropped++; top = Math.max(top, o.m); }
    lastM = top;
  }
}
console.log(`      ${months} months in ${towns} town${towns > 1 ? "s" : ""}: ${signed.size} sites signed, ${bought.size} bought, ${starts} built on, ${dropped} given up; the longest contract ran ${longest} months`);
ok(signed.size > 0 && bought.size > 0, "firms sign for sites and buy them");
ok(longest < WINDOW, `no lot is under contract to a firm for more than ${WINDOW} months`);
ok(depBad === 0, "every contract signed in the game carries a deposit, at a price within its limit");
ok(unpaid === 0, "a site bought is paid for in full");
ok(starts > 0 && built > 0, `sites bought are built on (${built} the month they were bought)`);

// a save from before: the contract is ten months old and the firm still does not own the site
ok(!!sample, "a site is under contract");
if (sample) {
  const at = sample.cityPlans.findIndex((p) => p.contract?.holder && sample.month - p.decidedM === 1 && !sample.rivals.some((r) => r.bbls.includes(p.bbl)));
  const p = sample.cityPlans[at] = { ...sample.cityPlans[at], decidedM: sample.month - 10, breakM: sample.month + 9 };
  const n = E.advanceMonth(sample, parcels, bbls, adjacency);
  const left = promised(n).filter((x) => x.bbl === p.bbl && x.age > WINDOW);
  const mine = n.rivals.find((r) => r.id === p.firmId)?.bbls.includes(p.bbl), kept = (n.cityPlans ?? []).some((x) => id(x) === id(p));
  const built = (n.cityJobs ?? []).some((j) => j.bbl === p.bbl && j.firmId === p.firmId);
  ok(!left.length && !kept && (mine || !built), `an old save's long contract ends the next month (${built ? "bought and built on" : mine ? "bought" : "given up"})`);
}
process.exit(fails ? 1 : 0);
