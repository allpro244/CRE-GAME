// ONE LENDER FILE, WHOEVER THE BORROWER (competitor rebuild step 9.08a).
//
//   pnpm engine && node test/lender-file-parity.mjs   (MONTHS to override; about a minute)
//
//   1. The same file at the same desk is the same discount for the player and
//      for a firm (debt.ts relCurve / relCurveAt, REL_MAX), on every sheet.
//   2. The same events move the two files the same way (bumpLenderRel and
//      bumpRivalRel share debt.ts bumpFile).
//   3. A firm's coupon carries its file: the desk a firm with a strong file
//      gets writes it that much inside the sheet (rivalDebt.ts pickDesk), and
//      the month's service charges each row at its own coupon, with no quirk
//      on top (monthlyService).
//   4. Played forward, firms build files (closes, performing years) inside
//      0-100 and spreadAdj reads the curve at the best of them.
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
console.log(`\nLENDER FILE PARITY — seed ${SEED}\n`);

const parcels = structuredClone(P0);
let g = E.firstListings(E.newGame(SEED, parcels), parcels, bbls);
const r0 = g.rivals.find((r) => r.failedM === undefined);

// 1. Same file, same discount.
{
  let n = 0, miss = 0;
  for (const l of g.lenders) {
    for (const f of [0, 10, 20, 35, 50, 65, 80, 100]) {
      const p = { ...g, lenderRel: { [l.name]: f } };
      const r = { ...r0, lenderRel: { [l.name]: f } };
      const player = E.relCurve(p, l.name);
      const firm = E.relCurveAt(g, l.name, E.rivalRelOf(r, l.name));
      const adj = E.spreadAdj(g, r);
      n++;
      if (player !== firm || adj !== (player > 0 ? -player : 0)) miss++;
    }
  }
  check(miss === 0, `curve: ${n} desk x file pairs, player and firm discounts identical (${miss} differ)`);
  let m = 0, pm = 0;
  for (const prod of E.PRODUCTS) {
    for (const f of [20, 60, 100]) {
      const p = { ...g, lenderRel: { [prod.lender]: f } };
      m++;
      if (E.relDiscount(p, prod) !== E.relDiscountAt(g, prod, f)) pm++;
    }
  }
  check(pm === 0, `sheets: ${m} sheet x file pairs, relDiscount equals relDiscountAt (${pm} differ)`);
  check(E.spreadAdj(g, { ...r0, lenderRel: undefined }) === 0, "a firm no desk knows reads no file");
}

// 2. Same events, same file.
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

// 3. The coupon carries the file.
{
  const rec = bbls.map((b) => E.resolveRec(parcels, g, b)).find((x) => x && x.class === "office" && x.bldgArea > 50_000);
  const value = 20_000_000, noi = 1_400_000, amt = 10_000_000;
  const plain = E.pickDesk(g, r0.id, amt, value, noi, { klass: rec?.class ?? "office" });
  const strong = E.pickDesk(g, r0.id, amt, value, noi, { klass: rec?.class ?? "office", file: { [plain.lender]: 100 } });
  const off = E.relDiscountAt(g, E.productById(plain.product), 100, plain.lender);
  check(strong.ratePct <= plain.ratePct + 1e-9, `strong file: ${strong.lender} at ${strong.ratePct.toFixed(4)}% against ${plain.lender} at ${plain.ratePct.toFixed(4)}% with no file`);
  if (strong.lender === plain.lender) {
    check(Math.abs(plain.ratePct - strong.ratePct - off) < 1e-9, `same desk: inside the sheet by the file's discount, ${(off * 100).toFixed(1)}bp`);
  }
  // service at the rows' own coupons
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
  for (let m = 0; m < MONTHS; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
  const files = g.rivals.filter((r) => r.lenderRel && Object.keys(r.lenderRel).length);
  const vals = files.flatMap((r) => Object.values(r.lenderRel));
  const inside = vals.every((v) => v >= 0 && v <= 100);
  const built = vals.filter((v) => v > 20).length;
  const below = vals.filter((v) => v < 20).length;
  check(files.length > 0 && inside, `${files.length} of ${g.rivals.length} firms carry a file after ${MONTHS} months, ${vals.length} desk files, all inside 0-100`);
  check(built > 0, `${built} desk files above a stranger's 20, ${below} below it`);
  let ok = true, best = 0;
  for (const r of files) {
    const want = Math.max(0, ...Object.entries(r.lenderRel).map(([k, v]) => E.relCurveAt(g, k, v)));
    const got = -E.spreadAdj(g, r);
    if (Math.abs(got - want) > 1e-12) ok = false;
    best = Math.max(best, got);
  }
  check(ok, `spreadAdj is the curve at each firm's best desk (largest discount ${(best * 100).toFixed(1)}bp)`);
  const trips = Object.values(g.cityLoans ?? {}).filter((x) => x.covTrip).length;
  console.log(`  ..    ${trips} street loans with a tripped covenant on the file`);
}

console.log(bad ? `\n${bad} FAILED\n` : "\nall passed\n");
process.exit(bad ? 1 : 0);
