// A STREET BUILDING'S GRADE AGES (value.ts unrecordedCondIdx, 2026-12-10).
//
// A street deed no work is on record for was graded by its vintage for ever
// (2000 on good, 1965-99 standard, older worn), while the index every price
// read for it (the age curve under the vintage's notch) aged. Now the index
// opens at the centre of the vintage's grade and falls as the age curve falls.
// Checks: the opening reads as before (the vintage's grade); thirty years on
// the index has fallen by the curve's fall and the grade is its reading; a
// building put up new is "good" and not for ever; the street, gradeOf, the
// seller's conveyance and the appraiser all read one index.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls } = loadCity(0, E.normalizeParcels);
let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const vintage = (r) => (r.yearBuilt >= 2000 ? "good" : r.yearBuilt >= 1965 ? "standard" : "worn");

const g = E.firstListings(E.newGame(12007, parcels), parcels, bbls);
const street = E.reading(g, () => bbls.map((b) => E.resolveRec(parcels, g, b)).filter((r) => r && r.class !== "land" && r.bldgArea > 0 && !E.ownerOf(g, r.bbl) && !g.deedCond?.[r.bbl]));
check(street.length > 100, `${street.length} street buildings with no work on record at the opening`);
const q0 = E.reading(g, () => street.map((r) => ({ q: E.streetCondIdxAt(g, r), grade: E.streetCondition(g, r) })));
const moved0 = street.filter((r, i) => q0[i].grade !== vintage(r) || E.condGrade(q0[i].q) !== vintage(r)).length;
check(moved0 === 0, `at the opening every one reads its vintage's grade, and its index is in that grade (${street.length - moved0} of ${street.length})`);

// thirty years on, the same records, unchanged otherwise
const later = { ...g, month: 360 };
let moved = 0, curve = 0, exact = 0, one = 0, conv = 0;
E.reading(later, () => { for (const [i, r0] of street.entries()) {
  const r = E.resolveRec(parcels, later, r0.bbl);
  const q = E.streetCondIdxAt(later, r);
  if (E.streetCondition(later, r) !== vintage(r)) moved++;
  // the index has fallen by the age curve's fall since the opening (or rests on a bound below it)
  const fall = E.initialCondIdx(r, 360) - E.initialCondIdx(r, 0);
  if (q <= q0[i].q + fall + 1e-12 && E.streetCondition(later, r) === E.condGrade(q)) curve++;
  if (Math.abs(q - (q0[i].q + fall)) < 1e-12) exact++;
  if (E.initialCondition(r) === E.streetCondition(later, r) && E.gradeOf(later, r) === E.streetCondition(later, r)) one++;
  // (a deed with a disclosure conveys what it disclosed: a listing's memorandum, an owner's paper)
  if (E.disclosureFor(later, r.bbl)?.condIdx !== undefined) { conv++; continue; }
  if (Math.abs(E.conveyedCondIdx(later, r) - q) < 1e-12) conv++;
} });
check(moved > 0, `thirty years on, ${moved} of ${street.length} have left their vintage's grade`);
check(curve === street.length, `each has fallen by the age curve's fall, and its grade is that index's (${curve} of ${street.length})`);
check(exact > street.length * 0.9, `and for most no bound is touched (${exact} of ${street.length})`);
check(one === street.length, `the record, the street and gradeOf give one grade (${one} of ${street.length})`);
check(conv === street.length, `and the seller conveys that index to a buyer (${conv} of ${street.length})`);

// a building put up in the town's first year: new, then not new
const fresh = { ...street[0], yearBuilt: 2000, buildSpec: 0.5 };
const at = (m) => E.condGrade(E.unrecordedCondIdx(fresh, m));
check(at(0) === "good", `put up in 2000 it opens "good" (${E.unrecordedCondIdx(fresh, 0).toFixed(3)})`);
check(at(12 * 70) !== "good", `and is not "good" at 70 years (${at(12 * 70)}, ${E.unrecordedCondIdx(fresh, 12 * 70).toFixed(3)})`);
// the appraiser prices a street building at the same index
let appr = 0;
E.reading(later, () => { for (const r0 of street.slice(0, 60)) {
  const r = E.resolveRec(parcels, later, r0.bbl);
  if (Math.abs(E.condIdxForGrade(later, r, E.gradeOf(later, r)) - E.streetCondIdxAt(later, r)) < 1e-12) appr++;
} });
check(appr === 60, `the appraiser's index for the street grade is the street's (${appr} of 60)`);

console.log(bad ? `\n${bad} FAILED\n` : "\nPASS — a street building's grade ages, and everyone reads the same one\n");
process.exit(bad ? 1 : 0);
