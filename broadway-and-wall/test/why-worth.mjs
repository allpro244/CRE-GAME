// WHY NET WORTH MOVED ADDS UP (engine-rs/src/month/nwwhy.rs), over years of a player who buys, borrows, lets, builds, sells
// and raises a fund (conserve's bot):
//   every month's causes and buildings add up to its change to the dollar, and with no fund nothing is left without a name;
//   the years, and the career the page asks for, end on the net worth the top bar prints;
//   a building's causes over the whole time it was owned are what its sale's own record says it made. One the fund bought
//   whole has none: it is in the fund's line, as the fund's place in net worth is.
//
//   node test/why-worth.mjs            SEEDS=12007 HZ=150 for less
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const SEEDS = (process.env.SEEDS ?? "550991,12007,22,4242,3,41").split(",").map(Number), HZ = Number(process.env.HZ ?? 150), START = 6e6;
const { harnessEngine } = await import("./rs-engine.mjs");
const E = await harnessEngine();
if (SEEDS.length > 1) {
  const run = (seed) => new Promise((r) => {
    let out = "";
    const c = spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, SEEDS: String(seed) } });
    c.stdout.on("data", (b) => { out += b; });
    c.stderr.on("data", (b) => { out += b; });
    c.on("close", (code) => { console.log(out.trim()); r(code); });
  });
  process.exit((await Promise.all(SEEDS.map(run))).every((c) => c === 0) ? 0 : 1);
}
const { makeConserveBot } = await import("./conserve-bot.mjs");
const { loadCity } = await import("./city.mjs");
const { parcels: P, adjacency: A, bbls: B } = loadCity(0, E.normalizeParcels);
const seed = SEEDS[0], bad = [];
const check = (ok, what) => { if (!ok) bad.push(what); };
const sum = (v) => v.reduce((a, b) => a + b, 0);
let g = E.firstListings(E.newGame(seed, P, START), P, B), rows = 0;
const funds = new Set();   // the deeds the fund bought whole
const bot = makeConserveBot(E, { seed, START });
for (let m = 0; m < HZ && !g.gameOver; m++) {
  g = E.advanceMonth(g, P, B, A);
  const r = g.nwMonths?.at(-1);
  check(r && r.to === g.month && r.nw1 === g.nwHistory.at(-1), `month ${g.month}: no row, or not the month's net worth`);
  const parts = sum(r.firm) + sum(Object.values(r.deeds).map((v) => sum(v.slice(0, 7))));
  check(parts === r.nw1 - r.nw0, `month ${g.month}: parts ${parts}, change ${r.nw1 - r.nw0}`);
  if (!g.fund) check(r.firm[10] === 0, `month ${g.month}: $${r.firm[10]} with no name`);
  rows++;
  g = bot.step(g, P, m);
  for (const h of Object.values(g.holdings)) if (h.fundOwned) funds.add(h.bbl);
}
const all = E.nwMove(g, P, 0, g.month), nw = E.netWorth(g, P);
check(all && all.from === 0 && Math.abs(all.nw1 - nw) <= 1, `the career ends on ${all?.nw1}, net worth is ${nw}`);
check(all && sum(all.by) === all.nw1 - all.nw0, "the career does not add up");
let deals = 0;
for (const e of g.exits) {
  if (!e.equityIn || g.holdings[e.bbl] || g.exits.filter((x) => x.bbl === e.bbl).length > 1) continue;
  const d = all.deeds.find((x) => x.bbl === e.bbl), made = e.equityOut - e.equityIn;
  if (funds.has(e.bbl)) { check(!d, `${e.address}: the fund's, with a line of its own as well`); continue; }
  deals++;
  check(Math.abs((d?.sum ?? 0) - made) < 50, `${e.address}: causes ${d?.sum}, its sale's record ${Math.round(made)}`);
}
console.log(`${bad.length ? "FAIL" : "PASS"}  seed ${seed}: ${rows} months, ${deals} deals sold, net worth $${(nw / 1e6).toFixed(2)}M${bad.slice(0, 6).map((b) => `\n      ${b}`).join("")}`);
process.exit(bad.length ? 1 : 0);
