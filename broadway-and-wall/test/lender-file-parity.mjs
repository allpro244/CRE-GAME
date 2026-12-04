// ONE RECORD, ONE PRICE, WHOEVER THE BORROWER (competitor rebuild steps
// 9.08a and 9.08b).
//
//   pnpm engine && node test/lender-file-parity.mjs   (MONTHS to override; about a minute)
//
//   1. The same credit record is the same price for the player and for a firm
//      (debt.ts recordSpread / creditDiscount / relDiscountAt; rivals.ts
//      spreadAdj), on every sheet, and it is the expected-loss law:
//      (PD_b − PD̄)·LGD̂/T̄ with PD_b = (d + 2·PD̄)/(n + 2).
//   2. The same events move the two desk files the same way (bumpLenderRel and
//      bumpRivalRel share debt.ts bumpFile) — the file still earns advance and
//      a desk's patience.
//   3. A firm's coupon carries its record: the desk writes a clean record
//      inside the sheet and a defaulted one over it (rivalDebt.ts pickDesk),
//      and the month's service charges each row at its own coupon.
//   4. Played forward, the town's book counts loans, defaults and resolved
//      losses, and spreadAdj is each firm's record priced on it.
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels: P0, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const SEED = Number(process.env.SEED ?? 12007);
const MONTHS = Number(process.env.MONTHS ?? 24);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
console.log(`\nLENDER RECORD PARITY — seed ${SEED}\n`);

const parcels = structuredClone(P0);
let g = E.firstListings(E.newGame(SEED, parcels), parcels, bbls);
const r0 = g.rivals.find((r) => r.failedM === undefined);
// a book: 400 loans closed at 7-year terms, 28 defaulted, 10 resolved owing $50M and losing $15M
const BOOK = { loans: 400, termM: 400 * 84, defaults: 28, resolved: 10, ead: 50e6, loss: 15e6 };

// 1. Same record, same price, and the law.
{
  const gb = { ...g, creditBook: BOOK };
  const pdBar = 28 / 400, T = 7;
  const avg = 5e6, lgd = (15e6 + 2 * E.LGD_PRIOR * avg) / (50e6 + 2 * avg);
  check(Math.abs(E.bookLgd(gb) - lgd) < 1e-12, `book LGD ${(E.bookLgd(gb) * 100).toFixed(1)}% (realised 30% shrunk to ${E.LGD_PRIOR * 100}% by two pseudo-defaults)`);
  let n = 0, miss = 0, law = 0;
  for (const loans of [0, 1, 2, 5, 12, 40]) {
    for (const defaults of [0, 1, 2, 3]) {
      if (defaults > loans) continue;
      const rec = { loans, defaults };
      const player = E.creditDiscount({ ...gb, creditRec: rec });
      const firm = -E.spreadAdj(gb, { ...r0, creditRec: rec });
      const want = loans > 0 ? -100 * ((defaults + 2 * pdBar) / (loans + 2) - pdBar) * lgd / T : 0;
      n++;
      if (player !== firm) miss++;
      if (Math.abs(player - want) > 1e-3) law++;
    }
  }
  check(miss === 0, `${n} records: player and firm prices identical (${miss} differ)`);
  check(law === 0, `${n} records: the price is (PD_b − PD̄)·LGD̂/T̄ (${law} off)`);
  let m = 0, pm = 0;
  for (const prod of E.PRODUCTS) {
    for (const rec of [undefined, { loans: 6, defaults: 0 }, { loans: 3, defaults: 1 }]) {
      m++;
      if (E.relDiscount({ ...gb, creditRec: rec }, prod) !== E.relDiscountAt(gb, prod, rec)) pm++;
    }
  }
  check(pm === 0, `sheets: ${m} sheet x record pairs, relDiscount equals relDiscountAt (${pm} differ)`);
  const clean = E.creditDiscount({ ...gb, creditRec: { loans: 1000, defaults: 0 } });
  const cap = 100 * pdBar * lgd / T;
  check(clean > 0 && clean < cap, `a long clean record earns up to the book's loss rate: ${(clean * 100).toFixed(1)}bp of ${(cap * 100).toFixed(1)}bp`);
  const one = E.creditDiscount({ ...gb, creditRec: { loans: 3, defaults: 1 } });
  check(one < 0, `one default in three loans prices over the sheet: +${(-one * 100).toFixed(0)}bp`);
  check(E.spreadAdj(gb, { ...r0, creditRec: undefined }) === 0 && E.creditDiscount({ ...gb, creditRec: undefined }) === 0, "a stranger pays the sheet");
}

// 2. Same events, same desk file.
{
  const events = [2, 0.6, 0.6, -3, 0.1, 0.1, -6, 4, -12, -10, -20, 6, 2, 2, 2, 50, 50, -200];
  const p = { lenderRel: {} };
  const r = {};
  const L = g.lenders[0].name;
  let same = true;
  for (const a of events) {
    E.bumpLenderRel(p, L, a);
    E.bumpRivalRel(r, L, a);
    if (p.lenderRel[L] !== r.lenderRel[L]) same = false;
  }
  check(same && r.lenderRel[L] >= 0 && r.lenderRel[L] <= 100, `bumps: ${events.length} events leave the two files equal (${r.lenderRel[L]})`);
}

// 3. The coupon carries the record.
{
  const gb = { ...g, creditBook: BOOK };
  const value = 20_000_000, noi = 1_400_000, amt = 10_000_000;
  const plain = E.pickDesk(gb, r0.id, amt, value, noi, { klass: "office" });
  const strong = E.pickDesk(gb, r0.id, amt, value, noi, { klass: "office", credit: { loans: 30, defaults: 0 } });
  const weak = E.pickDesk(gb, r0.id, amt, value, noi, { klass: "office", credit: { loans: 3, defaults: 1 } });
  check(strong.ratePct <= plain.ratePct + 1e-9, `clean record: ${strong.lender} at ${strong.ratePct.toFixed(2)}% against ${plain.lender} at ${plain.ratePct.toFixed(2)}% for a stranger`);
  check(weak.ratePct >= plain.ratePct - 1e-9, `defaulted record: ${weak.lender} at ${weak.ratePct.toFixed(2)}%`);
  let worst = 0, firms = 0;
  for (const r of g.rivals) {
    const rows = E.rowsOf(g, r);
    if (!rows.length) continue;
    firms++;
    const want = rows.reduce((a, x) => a + (x.balance * x.ratePct) / 100 / 12, 0)
      + ((r.lineBal ?? 0) > 0 ? (r.lineBal * E.lineRatePct(g, r)) / 100 / 12 : 0);
    const got = E.monthlyService(g, r, 0, false).interest;
    worst = Math.max(worst, Math.abs(got - want));
  }
  check(firms > 0 && worst < 1e-6, `service: ${firms} firms charged at their rows' own coupons (worst gap $${worst.toFixed(6)})`);
}

// 4. Played forward.
{
  const b0 = { ...(g.creditBook ?? {}) };
  for (let m = 0; m < MONTHS; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
  const b = g.creditBook ?? {};
  check(b.loans > (b0.loans ?? 0), `the book: ${b0.loans ?? 0} loans at the opening, ${b.loans} after ${MONTHS} months; ${b.defaults} defaulted, ${b.resolved} resolved (LGD ${(E.bookLgd(g) * 100).toFixed(1)}%, term ${(b.termM / Math.max(1, b.loans) / 12).toFixed(1)}y)`);
  const recs = g.rivals.filter((r) => r.creditRec);
  let ok = true;
  const adj = [];
  for (const r of recs) {
    const want = E.recordSpread(g, r.creditRec);
    if (E.spreadAdj(g, r) !== want) ok = false;
    if (!(r.creditRec.defaults <= r.creditRec.loans)) ok = false;
    adj.push(want);
  }
  adj.sort((a, z) => a - z);
  const q = (p) => adj.length ? (adj[Math.floor(p * (adj.length - 1))] * 100).toFixed(1) : "-";
  check(recs.length > 0 && ok, `${recs.length} of ${g.rivals.length} firms carry a record; spreadAdj is each priced on the book (bp p10/p50/p90 ${q(0.1)}/${q(0.5)}/${q(0.9)})`);
  const files = g.rivals.filter((r) => r.lenderRel && Object.keys(r.lenderRel).length);
  const vals = files.flatMap((r) => Object.values(r.lenderRel));
  check(files.length > 0 && vals.every((v) => v >= 0 && v <= 100), `${files.length} firms carry desk files, ${vals.length} files, all inside 0-100`);
}

console.log(bad ? `\n${bad} FAILED\n` : "\nall passed\n");
process.exit(bad ? 1 : 0);
