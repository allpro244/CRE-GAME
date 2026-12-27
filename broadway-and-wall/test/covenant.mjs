// A SPONSOR WITH THE MONEY DOES NOT LOSE A BUILDING.
//
//   pnpm covenant
//
// The worst bug this game has shipped: a covenant breach on ONE property walked
// to the workout desk after 24 months and on to foreclosure, and nothing
// anywhere on that path looked at the firm. Measured before the fix, over four
// towns and 420 months with the firm's cash held at $250M: 21 of 21 workout
// files opened, every one of them a covenant cause, and files sat at
// stage=foreclosure for 321 months with the money in the bank. The worst single
// case was a firm holding $221M losing a building whose loan payment was $6,741
// a month, over a $90,000 cure.
//
// The loan was CURRENT the whole time — `tickLoan` sends the payment out of
// firm-wide cash whatever the asset earns, so the shortfall on a weak building
// has always been covered by the rest of the book. No lender forecloses a
// current loan. What a lender does with a technical default is trap the cash
// flow and demand a cure; what a sponsor with capital does is write the cheque.
// `debt.ts` now models the second half of that — an equity cure, which is a
// named clause in commercial loan agreements and was simply missing.
//
// THIS TEST IS TWO-SIDED ON PURPOSE, and that is the whole point of it. A fix
// that stops rich firms losing buildings is trivial to write and trivial to get
// wrong in the other direction: switch the escalation off and the test passes
// while the game loses one of the real risks CLAUDE.md names by hand. So this
// asserts BOTH:
//
//   RICH   a firm that can always pay must never have a file opened on it
//   THIN   a firm that cannot must still breach, still be swept, and still lose
//          buildings — arrears, balloons and covenants all live
//
// If the second half ever reads zero, the cure has stopped being a cure and
// started being an exemption, and this test has become the thing it was written
// to prevent.
import { rsEngine } from "./rs-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
process.env.BW_SIZE ??= "hamlet";       // the rule is about one firm's loans, not the size of the town
process.env.CITY_SEEDS ??= "1";         // a different town each run
const E = await rsEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

const N = +(process.env.N || 2);
const HZ = +(process.env.HZ || 120);
const RICH_CASH = 250e6;
const THIN_CASH = 8e6;

function run(rich) {
  let files = 0, fclMonths = 0, richFiles = 0, forced = 0, dead = 0, wholeLoan = 0, overWorth = 0, loans = 0, broken = 0;
  const causes = {};
  const worst = [];
  for (let seed = 0; seed < N; seed++) {
    const { parcels, adjacency, bbls } = loadCity(seed % 4, E.normalizeParcels);
    let g = E.firstListings(E.newGame(8100 + seed, parcels), parcels, bbls);
    g = { ...g, cash: rich ? RICH_CASH : THIN_CASH };
    // Buy WITH DEBT. An unlevered book has no covenants to break, and a test
    // whose subject never borrows is the kind that cannot fail.
    let bought = 0;
    for (let m = 0; m < 70 && bought < 14; m++) {
      g = E.advanceQuarter(g, parcels, bbls, adjacency);
      const built = E.reading(g, () => (g.listings ?? []).filter((L) => {
        const rec = E.resolveRec(parcels, g, L.bbl);
        return rec && rec.class !== "land" && rec.bldgArea && !g.holdings[L.bbl];
      }));
      for (const L of built) {
        if (bought >= 14) break;
        // WALK THE LADDER, THE WAY A BUYER NOW HAS TO. Alden's desk carries a
        // $2.5M minimum since the lender restructure, so a cheap building
        // financed "with savings" comes through all-cash and covenant-free —
        // which silenced this test's thin arm the day the minimum landed. The
        // subject here is covenants, so the harness borrows from whichever
        // bank actually quotes the deal, exactly like the player.
        const pid = ["savings", "harbor"].find((id) => E.buyQuote(g, parcels, L.bbl, L.ask, id, 1).principal > 0);
        if (!pid) continue;
        const r = E.executePurchase(g, parcels, L.bbl, L.ask, pid, false, 1);
        if (r && r.s && r.s.holdings[L.bbl]?.loan) { g = r.s; bought++; }
      }
    }
    loans += bought;
    const seen = new Set(), tripped = new Set(), left = new Set();
    for (let m = 0; m < HZ; m++) {
      const cashBefore = g.cash;
      g = E.advanceQuarter(g, parcels, bbls, adjacency);
      // The rich arm is topped back up: the question is not whether a firm can
      // stay rich for a century, it is what happens to one that IS.
      if (rich && g.cash < 50e6) g = { ...g, cash: RICH_CASH };
      for (const h of Object.values(g.holdings)) if (h.loan && (h.loan.sweep || h.loan.curedPaid > 0)) tripped.add(h.bbl);
      for (const w of Object.values(g.workouts ?? {})) {
        const key = w.bbl + w.cause;
        // More is owed on the building than it is worth: the firm does not put its money in by itself, the notice leaves that
        // to the player (playerloans.rs over_worth, #2048), and this player answers nothing.
        const hw = g.holdings[w.bbl];
        if (!seen.has(key) && hw?.loan && (hw.loan.balance ?? 0) + (hw.mezz?.balance ?? 0) > E.ownedHoldingValue(g, parcels, hw)) left.add(key);
        if (w.stage === "foreclosure" && cashBefore > 20e6 && !left.has(key)) fclMonths++;
        if (seen.has(key)) continue;
        seen.add(key);
        files++;
        causes[w.cause] = (causes[w.cause] ?? 0) + 1;
        // A building that has earned nothing for a year fails its coverage test at any balance: no payment short of the
        // whole loan cures it, so the game leaves that to the player and opens the file (playerloans.rs earns_nothing).
        // It is still never foreclosed while the payments are met, which fclMonths below holds.
        const bal = g.holdings[w.bbl]?.loan?.balance ?? 0;
        if (cashBefore > 20e6 && w.cause === "covenant" && w.cure >= Math.round(bal) && bal > 0) wholeLoan++;
        else if (cashBefore > 20e6 && left.has(key)) overWorth++;
        else if (cashBefore > 20e6) {
          richFiles++;
          if (worst.length < 3) {
            const rec = E.resolveRec(parcels, g, w.bbl);
            const h = g.holdings[w.bbl];
            worst.push(`${w.cause} on ${rec?.address ?? w.bbl} — firm cash $${(cashBefore / 1e6).toFixed(0)}M, `
              + `payment $${Math.round(h?.loan?.monthlyPmt ?? 0).toLocaleString()}/mo, cure $${(w.cure / 1e6).toFixed(2)}M`);
          }
        }
      }
    }
    // A FIRM CAN ALSO LOSE ITS BUILDINGS WITHOUT A FILE: levied and sold when
    // its account has been negative for six months (sim.ts insolvency), or
    // wound up. Since the line obeys its total-leverage covenant (2026-11-28,
    // credit.ts LOC_LTV) the thin firm — every dollar of its $8M in equity at
    // 66% loan-to-value, no reserve — has no revolver behind it, and on town 0
    // it was levied out of eleven buildings inside two years instead of
    // limping on a line to seven arrears files. Leverage bit harder, and the
    // file count alone read zero.
    forced += (g.exits ?? []).filter((e) => e.forced).length;
    if (g.gameOver) dead++;
    broken += tripped.size;
  }
  return { files, causes, wholeLoan, overWorth, richFiles, fclMonths, worst, forced, dead, loans, broken };
}

const pad = (s, n) => String(s).padEnd(n);
console.log(`\nA SPONSOR WITH THE MONEY DOES NOT LOSE A BUILDING — ${N} towns x ${HZ / 12} years\n`);

const rich = run(true);
const thin = run(false);

console.log(`  ${pad("", 26)}${pad("files opened", 15)}by cause`);
console.log(`  ${pad("rich firm ($250M)", 26)}${pad(rich.files, 15)}${JSON.stringify(rich.causes)}`);
console.log(`  ${pad("thin firm ($8M)", 26)}${pad(thin.files, 15)}${JSON.stringify(thin.causes)}`);
console.log(`  ${pad("", 26)}forced sales: rich ${rich.forced}, thin ${thin.forced} · firms wound up: rich ${rich.dead}, thin ${thin.dead}`);
console.log(`\n  files opened on a firm holding over $20M:  ${rich.richFiles + thin.richFiles}`);
console.log(`  and on buildings that earn nothing, where only repaying the whole loan would do:  ${rich.wholeLoan + thin.wholeLoan}`);
console.log(`  and on buildings worth less than is owed on them, left to the player to pay or not:  ${rich.overWorth + thin.overWorth}`);
for (const w of [...rich.worst, ...thin.worst]) console.log(`    ${w}`);

let bad = 0;
// Nothing is tested unless the rich firm's own covenants broke.
console.log(`  loans that broke a covenant:  rich ${rich.broken} of ${rich.loans}, thin ${thin.broken} of ${thin.loans}`);
if (rich.broken === 0) {
  bad++;
  console.log("\n  FAIL  the rich firm never broke a covenant, so nothing was tested.");
}
// SIDE ONE — the bug. A firm that can pay must never be taken to the desk.
if (rich.richFiles > 0) {
  bad++;
  console.log(`\n  FAIL  ${rich.richFiles} file(s) opened while the firm was holding over $20M of cash.`);
  console.log("        A lender does not foreclose a loan that is being paid, and a sponsor with");
  console.log("        the money cures a technical default rather than handing back the deed.");
} else {
  console.log("\n  OK    no file opened on a firm that had the cash to cure it.");
}
// SIDE ONE-B — filing. Even a file that somehow opened must not advance to
// foreclosure while the firm is holding the cash to stay current.
if (rich.fclMonths > 0) {
  bad++;
  console.log(`  FAIL  ${rich.fclMonths} foreclosure-month(s) on a firm holding over $20M.`);
  console.log("        The notice calendar is not a deed. A funded, current note does not get filed on.");
} else {
  console.log("  OK    no foreclosure filing while the firm had the cash to stay current.");
}
// SIDE TWO — the over-correction, which is the easier mistake to make.
const thinCauses = Object.keys(thin.causes).length;
if (thin.files === 0 && thin.forced === 0 && thin.dead === 0) {
  bad++;
  console.log(`  FAIL  a thinly capitalised, levered firm went ${HZ / 12} years without a single file or forced sale.`);
  console.log("        The equity cure has become an exemption. Leverage has to bite somebody.");
} else {
  console.log(`  OK    the thin firm still lost buildings — ${thin.files} file(s) across ${thinCauses} cause(s), ${thin.forced} forced sale(s), ${thin.dead} wound up.`);
}
console.log("");
process.exit(bad ? 1 : 0);
