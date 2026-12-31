// A bank sells the loans it holds, and calls one defaulted only when its borrower has stopped paying. A bank under
// pressure used to pick any stretched firm: with no loan there it made one up, on a building that owed another bank or
// nobody, and the buyer took the building with it. In the saves of long games, 30 of the 31 on offer were not in default.
//
//   node test/real-defaults.mjs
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

/** Every bank under pressure, the loans in `behind` months late, and what is offered as defaulted over many draws. */
function offered(behind) {
  const out = [];
  for (let k = 0; k < 60; k++) {
    const g = JSON.parse(text, reviver);
    g.noteOffers = []; g.month += k;
    g.streams = { ...g.streams, econ: (g.streams.econ + k * 7919) >>> 0 };
    for (const l of g.lenders) l.delinquent = 0.05;
    for (const r of g.rivals) if (r.failedM == null) r.stressMs = 4;   // stretched, every one of them
    for (const x of Object.values(g.cityLoans)) { x.arrearsMs = 0; x.status = "current"; }
    for (const b of behind) Object.assign(g.cityLoans[b], { arrearsMs: 4, status: "workout" });
    E.touched(g); E.checkpoint(g);
    const r = E.rs.state_step_held("bringPaperToMarket");
    assert.ok(!String(r).startsWith("error"), r);
    const a = JSON.parse(E.heldText(), reviver);
    for (const o of a.noteOffers) if (o.perf === "nonperforming") out.push({ o, x: a.cityLoans[o.bbl] });
  }
  return out;
}
const none = offered([]);
check(!none.length, `with every loan paid up, no loan is sold as defaulted (${none.length} were)`);
const g0 = JSON.parse(text, reviver);
const late = Object.values(g0.cityLoans).filter((x) => x.balance > 1e6 && !g0.holdings[x.bbl] && parcels[x.bbl]?.class !== "land" && g0.rivals.some((r) => r.id === x.obligorId && r.bbls.includes(x.bbl))).slice(0, 3);
assert.ok(late.length, "a firm's loan to fall behind on");
const some = offered(late.map((x) => x.bbl));
assert.ok(some.length, "a bank with a defaulted loan sells it");
const real = ({ o, x }) => x && x.arrearsMs >= 3 && x.lender === o.lender && x.balance === o.face && x.obligorId === o.obligorId;
check(some.every(real), `with ${late.length} loans behind, only those are sold as defaulted, by the bank that made them, for what is owed (${some.filter(real).length} of ${some.length})`);

/** One month step on a copy of the town. */
function step(name, change) {
  const g = JSON.parse(text, reviver);
  change(g); E.touched(g); E.checkpoint(g);
  const r = E.rs.state_step_held(name);
  assert.ok(!String(r).startsWith("error"), r);
  return JSON.parse(E.heldText(), reviver);
}
const offer = (x, g) => ({ id: `T${x.bbl}`, bbl: x.bbl, address: x.bbl, lender: x.lender, obligorId: x.obligorId, obligor: x.obligorId, face: x.balance, ratePct: x.ratePct,
  maturityM: x.maturityM, perf: "nonperforming", askPct: 1.02, cure: 0.5, offeredM: g.month, expiresM: g.month + 6, why: "" });

// a bank whose one default is already on offer leaves the month to the next bank with one to sell
const rank = (x) => g0.lenders.findIndex((l) => l.name === x.lender);
const firmLoans = Object.values(g0.cityLoans).filter((x) => x.balance > 1e6 && rank(x) >= 0 && !g0.holdings[x.bbl] && parcels[x.bbl]?.class !== "land" && g0.rivals.some((r) => r.id === x.obligorId && r.bbls.includes(x.bbl)));
const pair = firmLoans.flatMap((a) => firmLoans.filter((b) => rank(b) > rank(a)).map((b) => [a, b]))[0];
assert.ok(pair, "two banks with a firm's loan each");
let next = 0;
for (let k = 0; k < 20; k++) {
  const a = step("bringPaperToMarket", (g) => {
    g.month += k; g.streams = { ...g.streams, econ: (g.streams.econ + k * 7919) >>> 0 };
    for (const l of g.lenders) l.delinquent = pair.some((x) => x.lender === l.name) ? 0.05 : 0;
    for (const x of pair) Object.assign(g.cityLoans[x.bbl], { arrearsMs: 4, status: "workout" });
    g.noteOffers = [offer(pair[0], g)];
  });
  if (a.noteOffers.some((o) => o.bbl === pair[1].bbl)) next++;
}
check(next > 0, `a default already on offer does not stop the next bank selling its own (${next} of 20 months)`);

// the bank's foreclosure goes with the loan it sold
const x0 = pair[0], notice = (g) => {
  Object.assign(g.cityLoans[x0.bbl], { arrearsMs: 4, pastDue: Math.round(x0.balance * 0.02), status: "workout" });
  const r = g.rivals.find((q) => q.id === x0.obligorId); r.cash = 0; r.stressMs = 4;
  g.bankFcls = [{ bbl: x0.bbl, lender: x0.lender, firmId: r.id, firm: r.name, debt: x0.balance, noticedM: g.month, saleM: g.month + 5 }];
};
const files = (a) => (a.bankFcls ?? []).filter((f) => f.bbl === x0.bbl).length;
const kept = files(step("tickAuction", notice)), sold = files(step("tickAuction", (g) => { notice(g); g.cityLoans[x0.bbl].heldBy = g.rivals.find((r) => r.id !== x0.obligorId).id; }));
check(kept === 1 && sold === 0, `a bank that sold a loan drops its own foreclosure on it (${kept} kept while it holds the loan, ${sold} after it sold it)`);

// an offer comes down when the borrower catches up
const up = (late) => step("tickNotes", (g) => { g.cityLoans[x0.bbl].arrearsMs = late; g.noteOffers = [offer(x0, g)]; g.rivalNotes = []; });
const stays = up(4), gone = up(0), on = (a) => a.noteOffers.some((o) => o.id === `T${x0.bbl}`) || (a.rivalNotes ?? []).some((n) => n.bbl === x0.bbl);
check(on(stays) && !on(gone), "a loan offered as defaulted comes off the market when its borrower catches up");
console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);
