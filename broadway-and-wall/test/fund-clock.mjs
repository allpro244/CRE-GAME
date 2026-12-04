// THE FUND'S CLOCK (competitor rebuild step 6.05; defects D1, D2, D3).
//
// A closed-end firm's horizon is its current fund's term, worked out from the
// fund's vintage and its kind of money (firmMind.ts horizonOf): never the
// month its LPs ended the investment period (fundEndM), and put right every
// month for a mind that was founded before a successor fund closed. Each deed
// keeps the fund that bought it (deedFundM): the opening book carries its
// backdated vintage (its oldest loan), a successor's close pins the old
// fund's vintage on everything the firm then holds, and a deed that leaves
// takes its pin with it. The card's fund dates are one per fund, and between
// them they count every deed.
//
// It plays a town, forces a successor fund to close for a few closed-end
// firms, and checks those rules after every month. No draw of its own.
//
//   pnpm engine && node test/fund-clock.mjs        (SEED=7919 MONTHS=18)
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(pathToFileURL(join(HERE, ".engine.mjs")).href);
const { loadCity } = await import(pathToFileURL(join(HERE, "city.mjs")).href);

const SEED = Number(process.env.SEED ?? 7919);
const MONTHS = Number(process.env.MONTHS ?? 18);
process.env.BW_SIZE ??= "town";

let bad = 0;
const check = (ok, msg) => { if (!ok) { console.log(`  FAIL  ${msg}`); bad++; } return ok; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const closedEnd = (g, r) => !!E.capitalRow(E.mindOf(g, r).capital).life;

const C = loadCity(0, E.normalizeParcels), P = C.parcels;
let g = E.firstListings(E.newGame(SEED, P), P, C.bbls);

// THE OPENING BOOK: a closed-end fund's deeds carry its oldest loan's month.
{
  let funds = 0, pinned = 0;
  for (const r of E.livingRivals(g)) {
    if (!closedEnd(g, r)) { check(!r.deedFundM, `${r.name}: evergreen money pins no fund`); continue; }
    funds++;
    const rows = E.rowsOf(g, r);
    if (!rows.length) { check(!r.deedFundM, `${r.name}: no loans, no backdated vintage`); continue; }
    const first = Math.min(...rows.map((x) => x.originM));
    for (const b of r.bbls) pinned += check(r.deedFundM?.[b] === first, `${r.name} ${b}: opening deed pinned at ${r.deedFundM?.[b]}, its oldest loan ${first}`) ? 1 : 0;
    check(first <= 0, `${r.name}: the opening fund closed before the town opened (${first})`);
  }
  console.log(`  opening: ${funds} closed-end firms, ${pinned} deeds pinned at their fund's oldest loan`);
}

let closes = 0, reads = 0, dates = 0;
function everyMonth(g) {
  for (const r of E.livingRivals(g)) {
    const who = `month ${g.month} ${r.name}`;
    const m = r.mind;
    if (!m) continue;   // founded later in the month than ensureMinds runs; next month's tick founds it
    const h = E.horizonOf(g, r, m.capital);
    check(same(m.horizon, h), `${who}: the mind's clock ${JSON.stringify(m.horizon)} is its current fund's ${JSON.stringify(h)}`);
    // the investment period's end (an LP vote) never moves the term's end
    check(same(E.horizonOf(g, { ...r, fundEndM: g.month - 1 }, m.capital), h), `${who}: fundEndM does not move the horizon`);
    for (const b of Object.keys(r.deedFundM ?? {})) check(r.bbls.includes(b), `${who}: a pin on ${b}, which it no longer holds`);
    if (m.horizon.kind !== "closed_end") continue;
    reads++;
    check(m.horizon.vintageM === (r.fundM ?? r.bornM ?? m.foundedM), `${who}: vintage ${m.horizon.vintageM}`);
    const p = E.positionOf(g, P, r);
    const ends = p.deadlines.filter((d) => d.kind === "fund_end");
    dates += ends.length;
    check(ends.reduce((a, d) => a + d.n, 0) === r.bbls.length, `${who}: fund dates count ${ends.reduce((a, d) => a + d.n, 0)} of ${r.bbls.length} deeds`);
    const want = new Set(r.bbls.map((b) => E.deedEndM(g, r, b) + E.FUND_EXTENSION_M));
    check(same([...want].sort((a, b) => a - b), ends.map((d) => d.hardM).sort((a, b) => a - b)), `${who}: one date per fund (${[...want]} / ${ends.map((d) => d.hardM)})`);
  }
}

for (let i = 0; i < MONTHS; i++) {
  g = E.advanceQuarter(g, P, C.bbls, C.adjacency);
  // A third of the way in, a successor fund closes for a few closed-end
  // firms with buildings (rivals.ts startFundClock, the clock half of
  // closeSponsorFund; whether its LPs close is the raise's business).
  if (i === Math.floor(MONTHS / 3)) {
    for (const r of E.livingRivals(g).filter((x) => x.mind && closedEnd(g, x) && x.bbls.length).slice(0, 4)) {
      const before = Object.fromEntries(r.bbls.map((b) => [b, E.deedVintageM(g, r, b)]));
      const was = r.mind.horizon;
      E.startFundClock(g, r);
      closes++;
      for (const [b, v] of Object.entries(before)) check(E.deedVintageM(g, r, b) === v, `${r.name} ${b}: kept its old fund's vintage ${v} (${E.deedVintageM(g, r, b)}) through the successor's close`);
      const h = r.mind.horizon;
      check(r.fundM === g.month && h.vintageM === g.month && h.endM - h.vintageM === was.endM - was.vintageM && h.endM > was.endM,
        `${r.name}: the mind's clock moved to the new fund (vintage ${was.vintageM} -> ${h.vintageM}, end ${was.endM} -> ${h.endM})`);
    }
  }
  everyMonth(g);
}
console.log(`  ${MONTHS} months: ${reads} closed-end firm-months read, ${dates} fund dates; ${closes} successor clocks started`);
check(closes > 0, `a successor fund's clock started`);
if (bad) { console.log(`FAIL ${bad}`); process.exit(1); }
console.log("PASS");
