// A NATIONAL DESK'S PARENT FUNDS THE LOANS IT CAN WIN (month/lenders.rs parent_of).
//
//   node test/parent-capital.mjs
//
// The money-centre bank and the conduit lend into the town out of national
// balance sheets. A slice measured on its own paid its capital down with a
// running-off book until it had no room for one loan, and never lent again.
// Each check below can fail:
//   - a loan a national desk quoted under the winner and lost only for room is
//     a call on its parent; a local bank shut out the same way is not;
//   - a loan it quoted OVER the winner is no call (it would not have won);
//   - the next month the parent puts in the capital that carries the loan at
//     the desk's target ratio, on the money audit against the parent, and the
//     desk then has room for it;
//   - with no more calls the capital goes back (the dividend), not kept;
//   - its one-borrower limit is the parent's, not its slice's.
import { fixtureEngine } from "./fixture-engine.mjs";
import { observe } from "./journal.mjs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const M = (x) => `$${(x / 1e6).toFixed(2)}M`;

let g = E.firstListings(E.newGame(1001, parcels), parcels, bbls);
for (let m = 0; m < 6; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);

const NAT = "Bowline National Bank", LOCAL = "First Harbor Bank";
const desk = (s, n) => s.lenders.find((l) => l.name === n);
check(E.parentOf(NAT) === "x:parent" && E.parentOf("Meridian Street Capital") === "x:bondMarket", "the money-centre bank and the conduit have a parent");
check(E.parentOf(LOCAL) === undefined, "a local bank does not");
{
  // three quarters of the law's 15% of the whole bank's capital, of which its property lending here is 27% (tables.rs)
  const own = 0.75 * 0.15 * desk(g, LOCAL).capital / 0.27, half = { ...desk(g, NAT), capital: desk(g, NAT).capital / 2 };
  check(Math.abs(E.nameLimit(g, desk(g, LOCAL)) / own - 1) < 1e-6, `a local bank's one-borrower limit follows its own capital (${M(own)})`);
  check(E.nameLimit(g, half) === E.nameLimit(g, desk(g, NAT)) && E.nameLimit(g, half) > 0, "a national bank's is its biggest loan, whatever its capital here");
  check(E.nameLimit(g, desk(g, "Meridian Street Capital")) === Infinity, "the conduit sells its loans on and has none");
}

// Starve the national desk of room: its capital a tenth of what its book needs.
const amount = 15e6;
const nat = desk(g, NAT);
nat.capital = Math.round(E.targetCapital(NAT) * Math.max(0, nat.book) * 0.1);
const room0 = E.deskRoom(g, nat, "probe-borrower");
check(room0 < amount, `starved, it has no room for a ${M(amount)} loan (${M(room0)})`);

E.noteShutOut(g, { lender: LOCAL, ratePct: 6.5 }, [{ lender: NAT, ratePct: 7.0, principal: amount, room: room0 }], amount);
check(!(desk(g, NAT).parentCall > 0), "quoting over the winner is no call on the parent");
E.noteShutOut(g, { lender: NAT, ratePct: 6.5 }, [{ lender: LOCAL, ratePct: 6.0, principal: amount, room: 0 }], amount);
check(!(desk(g, LOCAL).parentCall > 0), "a local bank shut out for room calls on no parent");
E.noteShutOut(g, { lender: LOCAL, ratePct: 6.5 }, [{ lender: NAT, ratePct: 6.0, principal: amount, room: room0 }], amount);
const call = desk(g, NAT).parentCall ?? 0;
check(call > 0 && Math.abs(call - (amount - Math.max(0, room0))) < 2, `under the winner and short of room: a call for the shortfall (${M(call)})`);

const cap0 = nat.capital;
const month = observe(E, "month", () => E.advanceMonth(g, parcels, bbls, adjacency));
g = month.value;
const legs = month.legs.filter((x) => x.a === `bank:${NAT}` && x.cat === "call");
const n1 = desk(g, NAT);
check(legs.length === 1 && legs[0].cp === "x:parent" && legs[0].d > 0, `the parent's capital is on the money audit (${legs.map((x) => `${x.cp} ${M(x.d)}`).join(", ") || "no leg"})`);
check((n1.parentYr ?? 0) > 0 && n1.capital > cap0, `the parent put in ${M(n1.parentYr ?? 0)} (capital ${M(cap0)} -> ${M(n1.capital)})`);
const room1 = E.deskRoom(g, n1, "probe-borrower");
// (the month is over: what it has signed for others since it had the money is no longer there to lend)
const lent = n1.wrote ?? 0;
check(room1 + lent >= amount * 0.95, `...and the desk had room for the loan (${M(room1)}, after ${M(lent)} lent since)`);
check(!(n1.parentCall > 0), "the call is answered and cleared");

// No more calls: what the desk does not lend goes back.
const capF = n1.capital;
const held = (d) => Math.max(d.book * E.targetCapital(NAT), E.capitalFloor(NAT, "bank", g.econ.priceLevel ?? 1)) * 1.15;
const spare = capF - held(n1);
let paidOut = 0;
for (let m = 0, was = n1.divYr ?? 0; m < 18; m++) {
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  // (the year's figure starts again in January, with December's payout in the year that closed)
  const d = desk(g, NAT), yr = d.divYr ?? 0;
  paidOut += yr >= was ? yr - was : yr; was = yr;
}
const n2 = desk(g, NAT);
const buffer = held(n2);
check(n2.capital < capF || n2.capital <= buffer * 1.05 || (spare > 0 && paidOut >= spare), `unused, the capital goes back: ${M(paidOut)} paid out of ${M(spare)} spare (capital ${M(capF)} -> ${M(n2.capital)}, buffer ${M(buffer)})`);

// A loss past the slice's capital is the parent's: an insurer's town desk
// wiped out by a charge-off is brought back to target, not closed.
{
  const LIFE = "Pelican Life Insurance";
  const p0 = desk(g, LIFE);
  check(E.parentOf(LIFE) === "x:generalAccount", "an insurer's parent is its general account");
  p0.capital = -Math.round(0.02 * p0.book);
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  const p1 = desk(g, LIFE);
  check(p1.failedM === undefined && p1.capital >= E.targetCapital(LIFE) * p1.book * 0.999,
    `a slice that lost more than its capital is refilled to target, not closed (capital ${M(p1.capital)} on ${M(p1.book)})`);
}
// A local bank keeps its share of a new bank's minimum capital, in today's money.
check(Math.abs(E.capitalFloor(LOCAL, "bank", 1) - 20e6 * 0.27) < 1 && E.capitalFloor(NAT, "bank", 1) === 0,
  `a local bank's floor is $20M x 27% = ${M(E.capitalFloor(LOCAL, "bank", 1))}; a national desk has none`);

console.log(bad ? `\n  ${bad} failed` : "\n  all passed");
process.exit(bad ? 1 : 0);
