// A COMPETITOR'S DEBT IS ITS LOANS (BANKING.md, handoff to the rivals revamp).
//
// Runs towns with nobody playing and asserts, every month, the identities the
// per-loan rewrite rests on — each of which can fail:
//   - a live firm's `debt` is its mortgages + its line + its construction;
//   - every mortgage sits on a deed its obligor owns, at a real desk;
//   - nothing changed a firm's debt without going through a loan (the ledger's
//     own tick, which books any gap to the firm's line, never has to);
//   - one bad building can default without defaulting the firm's whole book;
//   - balloons come off the rows' own maturities, and loans really renew;
//   - the line is an outstanding balance at a named bank, on the loan book.
import { fixtureEngine } from "./fixture-engine.mjs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity, appWhere } = await import(join(HERE, "city.mjs"));
process.env.BW_SIZE ??= "hamlet";   // the rule is per loan: a small map plays its years fastest

const SEEDS = (process.env.SEEDS ?? "4242,77").split(",").map(Number);
const YEARS = Number(process.env.YEARS ?? 12);
let bad = 0, defaults = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
console.log("\nRIVAL LOANS — a competitor's debt is the sum of real loans\n");

for (const [i, seed] of SEEDS.entries()) {
  const city = loadCity(i, E.normalizeParcels);
  const { parcels, adjacency, bbls } = city;
  let g = E.firstListings(E.newGame(seed, parcels, 6_000_000, undefined, appWhere(city)), parcels, bbls);
  const desks = new Set(g.lenders.map((l) => l.name));
  let worstGap = 0, orphanRows = 0, strangers = 0, renewed = 0, partial = 0, defaultMonths = 0;
  let lineMonths = 0, lineOnBook = 0, rowsSeen = 0;
  const maturity = {};
  let drift = 0, driftAbs = 0;
  for (let m = 0; m < YEARS * 12; m++) {
    const month = E.monthDrift(g, parcels, bbls, adjacency);
    g = month.s; drift += month.n; driftAbs += month.abs;
    if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
    const rows = Object.values(g.cityLoans ?? {});
    rowsSeen += rows.length;
    const book = E.cityLoanBook(g);
    for (const r of g.rivals) {
      if (r.failedM !== undefined) continue;
      const mine = rows.filter((x) => x.obligorId === r.id);
      const jobs = (g.cityJobs ?? []).filter((j) => j.firmId === r.id).reduce((a, j) => a + (j.debt ?? 0), 0);
      const sum = mine.reduce((a, x) => a + x.balance, 0) + (r.lineBal ?? 0) + jobs;
      worstGap = Math.max(worstGap, Math.abs(r.debt - sum));
      for (const x of mine) {
        if (!r.bbls.includes(x.bbl)) orphanRows++;
        if (!x.heldBy && !desks.has(x.lender)) strangers++;
      }
      const dflt = mine.filter((x) => x.status === "workout").length;
      if (dflt > 0) { defaultMonths++; if (dflt < mine.length) partial++; }
      if ((r.lineBal ?? 0) > 0) {
        lineMonths++;
        if (book.some((b) => b.kind === "line" && b.borrower === r.id && b.holder === r.lineBank)) lineOnBook++;
      }
    }
    for (const x of rows) {
      const prev = maturity[x.bbl];
      if (prev && prev.obligor === x.obligorId && x.maturityM > prev.mat && prev.mat <= g.month) renewed++;
      maturity[x.bbl] = { mat: x.maturityM, obligor: x.obligorId };
    }
  }
  console.log(`  seed ${seed}, ${YEARS} years: ${Math.round(rowsSeen / (YEARS * 12))} mortgages a month on the record`);
  check(worstGap <= 2, `every firm's debt is its loans + line + construction (worst gap $${worstGap})`);
  check(drift === 0, `nothing moved a firm's debt outside a loan (${drift} drift corrections, $${Math.round(driftAbs / 1e3)}K)`);
  check(orphanRows === 0, `every mortgage sits on a deed its borrower owns (${orphanRows} that do not)`);
  check(strangers === 0, `every bank-held mortgage names a real desk (${strangers} that do not)`);
  check(renewed > 0, `balloons come due on the rows and renew (${renewed} renewals)`);
  check(defaultMonths === 0 || partial > 0, `a firm can default one loan without all of them (${partial} of ${defaultMonths} firm-months with a default were partial)`);
  defaults += defaultMonths;
  check(lineMonths > 0 && lineOnBook === lineMonths, `a drawn line is on its bank's book (${lineOnBook}/${lineMonths} firm-months)`);
}
check(defaults > 0, `some firm defaulted, so the partial default above was really read (${defaults} firm-months)`);
console.log(bad ? `\n${bad} failed` : "\nall passed");
process.exit(bad ? 1 : 0);
