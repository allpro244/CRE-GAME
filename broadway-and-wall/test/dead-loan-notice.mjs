// A bank's foreclosure notice ends with the loan it enforces. When a firm failed and its loans were written off, the
// bank's notice stayed on file with its sale date in the past, and a firm that had already paid its loan off was still
// charged to reinstate it.
//
//   node test/dead-loan-notice.mjs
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
E.checkpoint(s); s = JSON.parse(E.heldText(), reviver);
// three firms, each with a mortgaged building on a bank's notice
const byFirm = new Map(Object.values(s.cityLoans).filter((x) => x.balance > 0 && !s.holdings[x.bbl] && s.rivals.some((r) => r.id === x.obligorId && r.bbls.includes(x.bbl))).map((x) => [x.obligorId, x]));
const [gone, paid, late] = [...byFirm.values()];
assert.ok(gone && paid && late, "three firms with mortgages");
s.bankFcls = [gone, paid, late].map((x) => ({ bbl: x.bbl, lender: x.lender, firmId: x.obligorId, firm: "", debt: x.balance, noticedM: 0, saleM: 6 }));
const firm = (g, x) => g.rivals.find((r) => r.id === x.obligorId);
Object.assign(firm(s, gone), { failedM: s.month - 1, endReason: "failed" }); delete s.cityLoans[gone.bbl];
firm(s, paid).cash = 50e6; delete s.cityLoans[paid.bbl];
Object.assign(firm(s, late), { cash: 0, stressMs: 5 }); Object.assign(s.cityLoans[late.bbl], { arrearsMs: 5, pastDue: Math.round(late.balance * 0.03) });
E.touched(s); E.checkpoint(s);
const r = E.rs.state_step_held("tickAuction");
assert.ok(!String(r).startsWith("error"), r);
const g = JSON.parse(E.heldText(), reviver);
const on = (x) => (g.bankFcls ?? []).some((f) => f.bbl === x.bbl);
check(!on(gone), "the notice on a failed firm goes when its loan was written off");
check(!on(paid), "the notice on a firm that paid its loan off goes");
check(firm(g, paid).cash === 50e6, `and it is not charged to reinstate it (${Math.round(50e6 - firm(g, paid).cash).toLocaleString("en-US")} charged)`);
check(on(late), "the notice on a firm still behind stands");
console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);
