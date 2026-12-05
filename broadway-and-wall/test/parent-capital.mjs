// A NATIONAL DESK'S PARENT FUNDS THE LOANS IT CAN WIN (lenders.ts parentOf).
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
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const HERE = dirname(fileURLToPath(import.meta.url));
await import(join(HERE, "fresh.mjs"));
const E = await import(process.env.ENGINE ?? join(HERE, ".engine.mjs"));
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
check(E.nameLimit(desk(g, NAT)) === Infinity && Number.isFinite(E.nameLimit(desk(g, LOCAL))), "a national desk's one-borrower limit is its parent's, a local bank's its own capital's");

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

E.moneyProbe.on = true; E.moneyProbe.legs.length = 0;
const cap0 = nat.capital;
g = E.advanceMonth(g, parcels, bbls, adjacency);
const legs = E.moneyProbe.legs.filter((x) => x.a === `bank:${NAT}` && x.cat === "parent");
E.moneyProbe.on = false; E.moneyProbe.legs.length = 0;
const n1 = desk(g, NAT);
check(legs.length === 1 && legs[0].cp === "x:parent" && legs[0].d > 0, `the parent's capital is on the money audit (${legs.map((x) => `${x.cp} ${M(x.d)}`).join(", ") || "no leg"})`);
check((n1.parentYr ?? 0) > 0 && n1.capital > cap0, `the parent put in ${M(n1.parentYr ?? 0)} (capital ${M(cap0)} -> ${M(n1.capital)})`);
const room1 = E.deskRoom(g, n1, "probe-borrower");
check(room1 >= amount * 0.95, `...and the desk now has room for the loan (${M(room1)})`);
check(!(n1.parentCall > 0), "the call is answered and cleared");

// No more calls: what the desk does not lend goes back.
const capF = n1.capital;
for (let m = 0; m < 18; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
const n2 = desk(g, NAT);
const buffer = Math.max(n2.book, 20e6 * (g.econ.priceLevel ?? 1)) * E.targetCapital(NAT) * 1.15;
check(n2.capital < capF || n2.capital <= buffer * 1.05, `unused, the capital goes back: ${M(capF)} -> ${M(n2.capital)} (buffer ${M(buffer)})`);

console.log(bad ? `\n  ${bad} failed` : "\n  all passed");
process.exit(bad ? 1 : 0);
