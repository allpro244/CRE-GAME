// A loan one firm buys from a bank stays a loan: its buyer is paid what the borrower pays, repaid when the building is
// sold or refinanced, and takes the building only from a borrower who has stopped paying. It foreclosed on its date
// whatever the borrower had done since, and lost the loan the month after when it had bought a paying one.
//
//   node test/bought-loans.mjs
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
const text = E.heldText(), base = JSON.parse(text, reviver);
const owner = (g, bbl) => g.rivals.find((r) => r.bbls.includes(bbl)), firm = (g, id) => g.rivals.find((r) => r.id === id);
const loans = Object.values(base.cityLoans).filter((x) => { const o = owner(base, x.bbl); return o && o.failedM == null && !base.holdings[x.bbl] && x.balance > 0 && x.originM < base.month - 17 && x.maturityM > base.month + 2 && x.klass !== "land"; });
assert.ok(loans.length >= 10, `mortgaged buildings to test (${loans.length})`);

// the day a firm's foreclosure is due, on a borrower who has done `what` since the loan was bought
const due = (what) => {
  let n = 0, kept = 0, paid = 0;
  for (const x of loans) {
    const g = JSON.parse(text, reviver), from = owner(g, x.bbl), to = g.rivals.find((r) => r !== from && r.failedM == null), row = g.cityLoans[x.bbl];
    g.rivalNotes = [{ bbl: x.bbl, firmId: to.id, firm: to.name, takeM: g.month, face: row.balance }];
    if (what === "paying") Object.assign(row, { arrearsMs: 0, status: "current" });
    if (what === "refinanced") Object.assign(row, { arrearsMs: 0, status: "current", originM: g.month - 1, maturityM: g.month + 59 });
    if (what === "behind") Object.assign(row, { arrearsMs: 4, status: "workout" });
    const cash = to.cash;
    E.touched(g); E.checkpoint(g);
    const r = E.rs.state_step_held("takeRivalNotes");
    assert.ok(!String(r).startsWith("error"), r);
    const a = JSON.parse(E.heldText(), reviver), got = firm(a, to.id).cash - cash;
    n++;
    if (owner(a, x.bbl)?.id === from.id) kept++;
    if (what === "refinanced" ? Math.abs(got - x.balance) <= 1 && !a.rivalNotes?.length : got > 0 && got < x.balance / 20) paid++;
  }
  return { n, kept, paid };
};
const paying = due("paying"), refi = due("refinanced"), behind = due("behind");
check(paying.kept === paying.n, `a borrower who pays keeps its building (${paying.kept} of ${paying.n})`);
check(paying.paid === paying.n, `its payment goes to the firm that owns the loan (${paying.paid} of ${paying.n})`);
check(refi.kept === refi.n, `a borrower who refinanced keeps its building (${refi.kept} of ${refi.n})`);
check(refi.paid === refi.n, `the firm that owned the loan is repaid (${refi.paid} of ${refi.n})`);
check(behind.kept === 0, `a borrower four months behind loses its building (${behind.n - behind.kept} of ${behind.n})`);

// the offer sheet: loans for sale whose borrowers have since repaid or caught up, and a paying loan somebody buys
const offer = (g, x, perf, over) => ({ id: `T${x.bbl}`, bbl: x.bbl, address: parcels[x.bbl].address, lender: x.lender, obligorId: x.obligorId, obligor: owner(g, x.bbl).name, face: x.balance, ratePct: x.ratePct, maturityM: x.maturityM, perf, askPct: 0.8, cure: 0.5, offeredM: g.month, expiresM: g.month + 9, why: "test", ...over });
{
  const g = JSON.parse(text, reviver), pick = loans.filter((x) => !(x.arrearsMs > 0)).slice(0, 4);
  g.noteOffers = pick.map((x) => offer(g, x, "nonperforming"));
  const a = E.advanceMonth(E.touched(g) ?? g, parcels, bbls, adjacency);
  const up = pick.filter((x) => a.noteOffers.some((o) => o.id === `T${x.bbl}`) || (a.rivalNotes ?? []).some((n) => n.bbl === x.bbl)).length;
  check(!up, `a bank stops selling as defaulted a loan its borrower is paying (${up} of ${pick.length} still sold)`);
}
{
  let bought = 0, lost = 0;
  for (const x of loans.filter((x) => !(x.arrearsMs > 0)).sort((a, b) => a.balance - b.balance).slice(0, 40)) {
    if (bought >= 3) break;
    const g = JSON.parse(text, reviver);
    for (const r of g.rivals) if (r.failedM == null) r.cash = Math.max(r.cash, x.balance * 2);
    g.noteOffers = [offer(g, x, "performing", { askPct: 0.6, expiresM: g.month + 1 })];
    let a = E.advanceMonth(E.touched(g) ?? g, parcels, bbls, adjacency);
    const h = a.cityLoans[x.bbl]?.heldBy;
    if (!h) continue;
    bought++;
    a = E.advanceMonth(a, parcels, bbls, adjacency);
    if (a.cityLoans[x.bbl]?.originM === x.originM && a.cityLoans[x.bbl].heldBy !== h) lost++;
  }
  assert.ok(bought, "a firm buys a paying loan");
  check(!lost, `a firm that buys a paying loan still owns it a month later (${lost} of ${bought} lost it)`);
}
console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);
