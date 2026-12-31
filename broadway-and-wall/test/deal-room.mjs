// THE ACQUISITION TEAM'S ROOM (rivals.ts dealRoom, packageRoom; 2026-11-30).
//
// A firm's team closes N deals a year (Rival.team, staffed from teamOf; step
// 6.08) and works a quarter of them at once (dealRoom, DEAL_WORK_M). Two holes let a firm
// past that:
//  - a SIGNED CONTRACT (your building under contract to it,
//    sale.offer.contract) held no place in
//    the team until its deed was stamped, and the closing paths (rivalBuys'
//    named buyer, rivalCanClose) did not ask, so a firm could fill the slot
//    on the tape in between and close one deal over its quarter;
//  - a PORTFOLIO was held to nothing. It is one transaction (one free slot to
//    start) with every building's diligence (room in the year's count for
//    all its deeds), and the team then works its buildings `slots` at a time
//    (notePackage), starting nothing else meanwhile.
// And the count is what the team DID (Rival.deals, noteDeal), not what the
// firm still holds: a sale forgot the deed and gave the place back.
// Read at month 0 on a constructed load; no draw.
//
//   pnpm engine && node test/deal-room.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(pathToFileURL(join(HERE, "city.mjs")).href);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };

const C = loadCity(0, E.normalizeParcels);
const parcels = JSON.parse(JSON.stringify(C.parcels));
const g = E.firstListings(E.newGame(12007, parcels), parcels, C.bbls);
const r = E.livingRivals(g).find((x) => !x.builderProf && x.team && x.team.N >= 5 && !x.stressMs);
if (!r) throw new Error("FAIL  no staffed firm of five deals a year or more on seed 12007");
const N = Math.floor(r.team.N), slots = r.team.slots;
console.log("\nTHE TEAM IS STAFFED TO ITS PLAN (step 6.08)\n");
const plan = E.teamOf(g, r);
check(r.team.acq === plan.acq && r.team.N === plan.N && r.team.slots === plan.slots && r.team.L === plan.L && r.team.sizedM === g.month,
  `opened staffed to its plan: ${r.team.acq} in acquisitions, ${r.team.N} closings a year, ${r.team.slots} at once`);
check(E.livingRivals(g).every((x) => x.builderProf || x.team), "every investing firm opens with a team");
const staffed = { ...r.team };
const mid = { ...g, month: g.month + 5 };
E.ensureTeams(mid);
check(JSON.stringify(r.team) === JSON.stringify(staffed), "mid-year, the team it has is kept (the hiring lag)");
const jan = { ...g, month: g.month + 12 };
E.ensureTeams(jan);
check(r.team.sizedM === g.month + 12, `January staffs it afresh (sized month ${r.team.sizedM})`);
r.team = staffed;
r.cash = 1e9;                       // the test is the team, not the purse
r.deals = [];
console.log(`\nTHE TEAM — ${r.name} (${r.capital}): ${N} deals a year, ${slots} at once\n`);
check(E.dealRoom(g, r) === slots, `an idle team has its quarter's room (${E.dealRoom(g, r)})`);

// A listing the firm could close on today, chosen before its team is loaded.
// Owners list on their own read (step 8, holders decide), so the opening tape
// can be thin: past its listings, a holder's building the firm's mandate has
// a plan for stands in for one, asked at nine-tenths of the firm's own number
// on it (the room is the test, not the tape or the price).
const firmDeeds = new Set(E.livingRivals(g).flatMap((x) => x.bbls));
const deeds = E.reading(g, () => [
  ...g.listings,
  ...C.bbls.filter((b) => !firmDeeds.has(b) && !g.holdings[b] && !g.listings.some((l) => l.bbl === b)).map((bbl) => {
    const rec = E.resolveRec(parcels, g, bbl);
    if (!rec || !(rec.bldgArea > 0)) return { bbl, ask: 0 };
    const v = E.assetValue(rec, g.econ, E.initialCondition(rec));
    const max = E.firmLimit(g, parcels, r, rec, E.dealView(g, rec, bbl, Math.max(1, v)))?.max ?? 0;
    return { bbl, ask: Math.floor(0.9 * max / 1000) * 1000 };
  }),
]);
const pick = [];
E.reading(g, () => {
  for (const li of deeds) {
    const rec = E.resolveRec(parcels, g, li.bbl);
    if (rec && rec.class !== "land" && rec.bldgArea > 0 && li.ask > 0 && E.rivalCanClose(g, parcels, r, rec, li.ask)) pick.push({ li, rec });
    if (pick.length >= 2) break;
  }
});
if (pick.length < 2) throw new Error(`FAIL  need two deeds ${r.name} can close on at month 0 (found ${pick.length})`);
const [A, B] = pick;

console.log("\nA SIGNED CONTRACT HOLDS ITS PLACE FROM THE SIGNATURE\n");
// A firm's standing offer on a listing holds no place (step 5 PR12b): the
// seller answers it only at the month's review, whose settle keeps only the
// accepts the firm's places and equity carry (firmDeals.ts settle).
(g.negs ??= {})[E.negId(A.li.bbl, { k: "firm", id: r.id })] = {
  id: E.negId(A.li.bbl, { k: "firm", id: r.id }), bbl: A.li.bbl, via: "listing", buyer: { k: "firm", id: r.id }, seller: { k: "holder", id: "owner" },
  openedM: g.month, t0: g.month, T: g.month + 6, clock: "listing", A0: A.li.ask, offers: [{ m: g.month, by: "buyer", price: A.li.ask }], state: "open",
};
check(E.dealRoom(g, r) === slots, `a standing offer on a listing takes no place (room ${E.dealRoom(g, r)})`);
delete g.negs;
const contract = { bbl: "__contract", boughtM: 0, costBasis: 1, loan: null, condition: "standard", tenants: [], cfHistory: [], occ: 0, programsDone: {}, sale: { ask: 1, listedM: 0, offer: { price: 1, expiresM: 2, firmId: r.id, contract: true } } };
g.holdings.__contract = contract;
check(E.dealRoom(g, r) === slots - 1, `your building under contract to it takes a place (room ${slots} -> ${E.dealRoom(g, r)})`);
check(E.dealRoom(g, r, "__contract") === slots, "...but not against its own closing");

console.log("\nA FULL TEAM CLOSES NOTHING MORE, ON ANY PATH\n");
for (let i = 0; i < slots - 1; i++) E.noteDeal(r, `__deed${i}`, g.month);
check(E.dealRoom(g, r, B.li.bbl) === 0, `a quarter's deals in hand, with the signed contract (room ${E.dealRoom(g, r, B.li.bbl)})`);
check(!E.rivalCanClose(g, parcels, r, B.rec, B.li.ask), "rivalCanClose: no free place in its team, no close");
const before = JSON.stringify(r.bbls);
check(E.rivalBuys(g, parcels, B.rec, B.li.ask, r) === null && JSON.stringify(r.bbls) === before, "rivalBuys with the firm named (a bid taken, a call, a signed final) refuses it too");
check(E.dealRoom(g, r, "__contract") === 1, "the signed deal itself still closes: its place was held for it");
delete g.holdings.__contract;

console.log("\nA PORTFOLIO: ONE TRANSACTION, EVERY BUILDING'S DILIGENCE\n");
r.deals = [];
check(E.packageRoom(g, r, N + 1), `one deal in the year's count, however many buildings: ${N + 1} in a team of ${N} a year`);
r.deals = Array.from({ length: N }, (_, i) => ({ m: g.month - 6, to: g.month - 3, bbl: `__done${i}` }));
check(!E.packageRoom(g, r, 2), `none once its ${N} deals of the year are done`);
r.deals = [];
for (let i = 0; i < slots; i++) E.noteDeal(r, `__deed${i}`, g.month);
check(!E.packageRoom(g, r, 2), "no free slot to start it, no package");
r.deals = [];
const k = slots * 2 + 1;
const book = Array.from({ length: k }, (_, i) => `__pkg${i}`);
for (const b of book) E.noteDeal(r, b, g.month);
E.notePackage(g, r, book, g.month);
const done = g.month + 3 * Math.ceil(k / slots);
check(r.deals.every((d) => d.to === done), `${k} buildings, ${slots} at a time over three months each: in hand to month ${done}`);
const at = (m) => E.dealRoom({ ...g, month: m }, r);
check(at(g.month + 3) === 0 && at(done - 1) === 0, `the team starts nothing else meanwhile (room ${at(g.month + 3)} at +3, ${at(done - 1)} at month ${done - 1})`);
check(at(done) === Math.min(N - k, slots), `then the year's count is what is left (room ${at(done)} = min(${N} - ${k}, ${slots}))`);

console.log("\nA DEAL DONE STAYS DONE: SELLING THE DEED DOES NOT GIVE THE PLACE BACK\n");
r.deals = []; r.heldSince = {};
E.noteDeal(r, "__flip", g.month); r.heldSince.__flip = g.month;
const held = E.dealRoom(g, r);
delete r.heldSince.__flip;                     // sold (forgetDeed): the hold clock goes, the work does not
check(E.dealRoom(g, r) === held && held === slots - 1, `bought and sold in the month: room ${held} before the sale, ${E.dealRoom(g, r)} after`);
check(E.dealRoom({ ...g, month: g.month + 3 }, r) === slots && E.dealRoom({ ...g, month: g.month + 11 }, r) === Math.min(N - 1, slots), "the quarter frees it after three months; the year's count keeps it for twelve");

console.log("\nA FIRM'S FIRST DEAL IS ONE DEAL\n");
// Every path stamps heldSince before it logs the deal; a firm with no log yet
// starts its log from heldSince (an older save), and the deed it just took
// must not go in twice.
delete r.deals; r.heldSince = {};
const idle = E.dealRoom(g, r);
r.heldSince.__first = g.month;
E.noteDeal(r, "__first", g.month);
check(r.deals.length === 1 && E.dealRoom(g, r) === idle - 1, `one deed, one place (log ${r.deals.length}, room ${idle} -> ${E.dealRoom(g, r)})`);

console.log("\nA DEED THAT COMES WITH A COMPANY IS NOT THE TEAM'S DEAL\n");
// A merger, a take-private or a family's split moves the deeds with the firm
// (transferDeed, deal false): one corporate transaction, not a building's
// diligence and closing.
// Two years on, so a carried clock and a fresh stamp differ.
g.month += 24;
delete r.deals; r.heldSince = {};
const before2 = E.dealRoom(g, r);
const donor = E.livingRivals(g).find((x) => x !== r && x.bbls.length >= slots + 1);
if (!donor) throw new Error("FAIL  no firm with a book to absorb on seed 12007");
const clocks = Object.fromEntries(donor.bbls.map((b) => [b, donor.heldSince?.[b] ?? donor.bornM]));
for (const b of [...donor.bbls]) E.transferDeed(g, b, r, 0, false);
// ...and it keeps its hold clock: the entity moved, not the building (a
// tacked holding period, rivals.ts transferDeed).
const kept = Object.entries(clocks).filter(([b, m]) => r.heldSince?.[b] === m).length;
check(kept === Object.keys(clocks).length && Object.values(clocks).some((m) => m !== g.month),
  `the absorbed deeds keep their hold clocks (${kept} of ${Object.keys(clocks).length}; since ${[...new Set(Object.values(clocks))].join(", ")}, now ${g.month})`);
check(E.dealRoom(g, r) === before2 && (r.deals ?? []).length === 0, `${donor.name}'s ${donor.bbls.length === 0 ? "whole " : ""}book absorbed: room ${before2} -> ${E.dealRoom(g, r)}`);

console.log(bad ? `\n${bad} FAILED` : "\ndeal-room: OK");
process.exit(bad ? 1 : 0);
