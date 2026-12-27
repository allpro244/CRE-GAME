// FIRMS' DEAL INVESTORS COME OUT OF THE TOWN'S POOL (COMPETITORS step 7, PR 7.11).
//   pnpm engine && node test/jv-pool.mjs
//
// A builder's development partners sign at the formation out of the sources
// its band opens (its own network first, then each pool), booked against the
// year's pool once; later cheques call on that commitment and stop there.
// The gate is the player's: nobody invests in an offering that projects a
// loss. Reports how often the pool binds (investorPool.held) and how much of
// the town's money firms' deals take.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels: P0, bbls, adjacency } = loadCity(0, E.normalizeParcels);

let fails = 0;
const ok = (c, m) => { console.log(`  ${c ? "OK  " : "FAIL"}  ${m}`); if (!c) fails++; };
const YEARS = Number(process.env.YEARS ?? 6);
const SEED = Number(process.env.SEED ?? 7111);

const parcels = JSON.parse(JSON.stringify(P0));
let g = E.firstListings(E.newGame(SEED, parcels, 2_500_000), parcels, bbls);
let uncapped = 0, overCalled = 0, overdrawn = 0, formed = 0, withFf = 0, firmStarts = 0;
const seen = new Set();
const years = [];
for (let m = 0; m < YEARS * 12; m++) {
  const jobs0 = new Set((g.cityJobs ?? []).map((j) => `${j.bbl}:${j.startM}`));
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  for (const j of g.cityJobs ?? []) if (j.firmId && !jobs0.has(`${j.bbl}:${j.startM}`)) firmStarts++;
  for (const r of g.rivals ?? []) for (const [b, jv] of Object.entries(r.jvs ?? {})) {
    if (jv.committed === undefined) { uncapped++; continue; }
    if (jv.lp > jv.committed + 1) overCalled++;
    const k = `${r.id}:${b}:${jv.m}`;
    if (!seen.has(k)) { seen.add(k); formed++; if (jv.src?.ff) withFf++; }
  }
  const p = g.investorPool;
  if (p) for (const id of Object.keys(p.cap)) if ((p.used[id] ?? 0) > (p.cap[id] ?? 0) + 1) overdrawn++;
  if (p && (g.month % 12 === 11)) {
    const cap = Object.values(p.cap).reduce((a, x) => a + x, 0);
    years.push({ yr: p.yr, cap, jv: p.jv ?? 0, rivals: p.rivals, held: p.held ?? 0 });
    console.log(`  ... year ${p.yr}: ${formed} deals so far`);
  }
}

console.log(`\nSeed ${SEED}, ${YEARS} years, player idle: ${formed} deals formed (${withFf} with the firm's own network), ${firmStarts} firm starts`);
console.log("  year   pool $M   firms' deals $M  share   all rivals $M  starts held");
for (const y of years) console.log(`  ${String(y.yr).padStart(4)}  ${(y.cap / 1e6).toFixed(1).padStart(8)}  ${(y.jv / 1e6).toFixed(1).padStart(15)}  ${(100 * y.jv / Math.max(1, y.cap)).toFixed(0).padStart(4)}%  ${(y.rivals / 1e6).toFixed(1).padStart(13)}  ${String(y.held).padStart(11)}`);
const heldYrs = years.filter((y) => y.held > 0).length;
console.log(`  the pool held a start in ${heldYrs} of ${years.length} years`);

console.log("\nEvery deal signs out of the pool, and is called no further");
ok(uncapped === 0, `every firm deal formed in a new game carries its commitment (${uncapped} without)`);
ok(formed > 0, `firms formed deals (${formed})`);
ok(overCalled === 0, `no deal's investors paid in more than they signed for (${overCalled} over)`);
ok(overdrawn === 0, `the town's pool is never booked past its year's money (${overdrawn} pool-months over)`);
ok(withFf > 0, `a firm's own network signs its deals (${withFf})`);

console.log("\nThe player's gate, and a spent pool");
{
  const r = (g.rivals ?? []).find((x) => x.failedM === undefined && x.retiredM === undefined && E.sponsorShareOf(g, x) < 1);
  ok(!!r, `a living deal-by-deal sponsor to test (${r?.name})`);
  if (r) {
    const t = structuredClone(g);
    const tr = t.rivals.find((x) => x.id === r.id);
    const loss = E.dealPartners(t, tr, 10e6, -0.02);
    ok(loss.lp === 0 && loss.g === 1 && !loss.short, "an offering that projects a loss raises nothing (the firm writes it all, or waits)");
    // Its own backers sign first and the town's pool after them. That the pool is hardly ever reached is no fault: the firms
    // that sign deal by deal are small builders (about $0.9M, $0.2M of partners against $0.8M their own backers would
    // put in: 572 firm-years, four towns). That small builders go to people they know first is a judgement: no published
    // share was found.
    // A firm whose backers are all signed up goes to the town, if its standing opens the town's investors to it
    // (INVESTOR_TYPES: Emerging at the least; 2 of this street's 24). The first firm found need not have it.
    const p = E.investorPool(t), kept = tr.ffNet;
    const asks = t.rivals.filter((x) => x.failedM === undefined && x.retiredM === undefined && E.sponsorShareOf(t, x) < 1).map((x) => {
      const net = x.ffNet; x.ffNet = { cap: 0 };
      const deal = E.dealPartners(t, x, 1e5, 0.12);
      if (net) x.ffNet = net; else delete x.ffNet;
      // (the town's local investors are the first to open to a firm)
      return { name: x.name, open: JSON.stringify(deal.sources).includes("local"), lp: deal.lp };
    });
    const open = asks.filter((x) => x.open), shut = asks.filter((x) => !x.open);
    ok(open.length > 0 && open.every((x) => x.lp > 0), `with its own backers all signed up, a firm of good standing finds its partners in the town (${open.map((x) => `${x.name}: $${Math.round(x.lp)}`).join("; ")} of a $100,000 deal)`);
    ok(shut.every((x) => x.lp === 0), `and one without it finds none (${shut.length} firms)`);
    tr.ffNet = kept;
    for (const id of Object.keys(p.cap)) p.used[id] = p.cap[id];
    tr.ffNet = { cap: 0 };
    const dry = E.dealPartners(t, tr, 10e6, 0.12);
    ok(dry.lp === 0 && dry.g === 1 && dry.short === true, "with the pool and the firm's network spent, nobody signs and the start is held");
  }
}

console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
