// A building auctioned on a bought-out loan is paid for, and its old listing comes down. The winner's mortgage was
// counted in its bid but never made, so a builder with $2.7M paid $8.9M and ended the month $6.2M overdrawn; and the old
// owner's listing stayed up, selling a building it no longer had. The winner is a firm or a private owner near the building.
//
//   node test/steps-sale.mjs
import assert from "node:assert/strict";
import { harnessEngine, reviver } from "./rs-engine.mjs";
import { loadCity } from "./city.mjs";

Object.assign(process.env, { BW_SIZE: "hamlet", BW_SEED: "20261216", CITY_SEEDS: "", BW_STREETS: "natural", BW_DENSITY: "" });
const E = await harnessEngine();
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
E.loadTown(parcels, adjacency);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };

let s = E.firstListings(E.newGame(777, parcels), parcels, bbls);
for (let m = 0; m < 2; m++) s = E.advanceMonth(s, parcels, bbls, adjacency);
E.checkpoint(s);
const text = E.heldText();
// each mortgaged building of a firm in turn: its loan bought by another firm, for sale by its owner, the auction due
let sold = 0, owners = 0, credit = 0, broke = [], listed = [], unpaid = [];
for (const x of Object.values(JSON.parse(text, reviver).cityLoans)) {
  const g = JSON.parse(text, reviver), from = g.rivals.find((r) => r.bbls.includes(x.bbl));
  if (!from || g.holdings[x.bbl] || !(x.balance > 0)) continue;
  const to = g.rivals.find((r) => r !== from && r.failedM == null);
  const face = Math.round(x.balance * 0.6);   // a loan paid well down, so the auction draws bids
  g.rivalNotes = [{ bbl: x.bbl, firmId: to.id, firm: to.name, takeM: g.month, face }];
  g.listings = g.listings.filter((l) => l.bbl !== x.bbl).concat({ bbl: x.bbl, ask: x.balance * 2, listedM: g.month, expiresM: g.month + 9, reason: "voluntary", sellerId: from.id });
  const cash = new Map(g.rivals.map((r) => [r.id, r.cash]));
  E.touched(g); E.checkpoint(g);
  const r = E.rs.state_step_held("takeRivalNotes");
  assert.ok(!String(r).startsWith("error"), r);
  const a = JSON.parse(E.heldText(), reviver), now = a.rivals.find((q) => q.bbls.includes(x.bbl));
  const owner = a.streetDeedHolder?.[x.bbl], paid = a.streetDeedValue?.[x.bbl];
  assert.ok(now ? now.id !== from.id : owner, "the deed moves");
  if (a.listings.some((l) => l.bbl === x.bbl)) listed.push(x.bbl);
  if (now?.id === to.id) { credit++; continue; }
  sold++;
  if (!now) {
    owners++;
    const had = g.holderSaved[owner].usd, left = a.holderSaved[owner].usd;
    if (!(left >= 0 && had - left > paid && paid > face)) broke.push(`${owner} had $${Math.round(had)}, paid $${paid} on $${face} owed and has $${Math.round(left)}`);
  } else if (now.cash < 0 && cash.get(now.id) >= 0) broke.push(`${now.name} had $${Math.round(cash.get(now.id)).toLocaleString("en-US")}, now minus $${Math.round(-now.cash).toLocaleString("en-US")}`);
  if (!(a.rivals.find((q) => q.id === to.id).cash >= cash.get(to.id) + face - 1)) unpaid.push(x.bbl);
}
assert.ok(sold >= 3, `the auctions draw buyers (${sold} sold, ${credit} to the note's own bid)`);
check(!listed.length, `the old owner's listing comes down (${listed.length} of ${sold + credit} left up)`);
check(!broke.length, `every winner can pay (${owners} of ${sold} a private owner; ${broke.length} overdrawn${broke.length ? `; ${broke[0]}` : ""})`);
check(!unpaid.length, "the loan's owner is repaid in full");
console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);
